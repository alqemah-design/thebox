// Updates center against wrangler dev, with a local stand-in for the GitHub API.
// Start wrangler with: --var ADMIN_PASSWORD:test-pass --var ALLOW_TEST_HOOKS:1 --var UPDATE_API_BASE:http://localhost:3399
// Needs DIST_VERSION_FILE (dist/version.json) and RESTART_CMD (restart wrangler keeping its state),
// to play "Cloudflare finished building the new version".
const http = require('node:http');
const fs = require('node:fs');
const { execSync } = require('node:child_process');
const { chromium, devices } = require('playwright');

const URL = process.env.E2E_URL ?? 'http://localhost:8787';
const SHOTS = process.env.E2E_SHOTS;
const step = (m) => console.log('✓', m);
const errors = [];

const versionFile = process.env.DIST_VERSION_FILE;
const deployed = JSON.parse(fs.readFileSync(versionFile, 'utf8'));
const OLD = deployed.commit;
const NEW = 'b'.repeat(40);
const refs = {};
const commit = (sha, message) => ({ sha, html_url: `https://github.com/o/r/commit/${sha}`, commit: { message, committer: { date: '2026-11-27T12:00:00Z' } } });

// ---- Stand-in GitHub API ----
const gh = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const send = (code, data) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    const path = req.url.replace(/^\/repos\/alqemah-design\/thebox/, '');
    if (req.method === 'GET' && path === '/commits/main') return send(200, commit(NEW, 'Merge pull request #12 from a/b\n\nمركز التحديثات في لوحة التحكم'));
    if (req.method === 'GET' && path.startsWith('/compare/')) {
      return send(200, {
        ahead_by: 2,
        html_url: 'https://github.com/alqemah-design/thebox/compare',
        commits: [commit('c'.repeat(40), 'Merge pull request #11 from a/c\n\nأسئلة جديدة عن الحيوانات'), commit(NEW, 'Merge pull request #12 from a/b\n\nمركز التحديثات في لوحة التحكم')],
      });
    }
    const ref = path.match(/^\/git\/refs?\/heads\/(.+)$/);
    if (ref && req.method === 'GET') return refs[ref[1]] ? send(200, { object: { sha: refs[ref[1]] } }) : send(404, {});
    if (ref && req.method === 'PATCH') {
      if (!refs[ref[1]]) return send(422, { message: 'Reference does not exist' });
      refs[ref[1]] = JSON.parse(body).sha;
      return send(200, {});
    }
    if (path === '/git/refs' && req.method === 'POST') {
      const b = JSON.parse(body);
      refs[b.ref.replace('refs/heads/', '')] = b.sha;
      return send(201, {});
    }
    send(404, { message: 'Not Found' });
  });
});

(async () => {
  await new Promise((r) => gh.listen(3399, r));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => d.accept());
  const shot = async (name) => { if (SHOTS) { await p.waitForTimeout(400); await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); } };
  const noOverflow = async (where) => {
    const w = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (w > 1) throw new Error(`${where}: page is ${w}px wider than the screen`);
  };
  const openUpdates = async () => {
    await p.goto(`${URL}/admin`);
    // The panel is loaded on demand: wait for the login form or the tabs.
    await p.getByPlaceholder('كلمة المرور').or(p.getByRole('tab', { name: 'التحديثات' })).first().waitFor();
    if (await p.getByPlaceholder('كلمة المرور').isVisible().catch(() => false)) {
      await p.getByPlaceholder('كلمة المرور').fill('test-pass');
      await p.getByRole('button', { name: 'دخول' }).click();
    }
    await p.getByRole('tab', { name: 'التحديثات' }).click();
    await p.getByTestId('current-version').waitFor();
  };

  // ---- What is waiting ----
  await openUpdates();
  await p.getByText('تحديث متاح: 2 تغييرات').waitFor();
  await p.getByTestId('changes').getByText('مركز التحديثات في لوحة التحكم').waitFor();
  await p.getByText('لتفعيل التحديث بضغطة').waitFor(); // no method configured yet
  await noOverflow('updates');
  await shot('60-updates-available');
  step('shows the deployed version, that an update is waiting, and what changed');

  // ---- Set up the GitHub method ----
  await p.getByRole('button', { name: /تحكم كامل/ }).click();
  await p.getByLabel('رمز GitHub').fill('github_pat_test_123456');
  await p.getByRole('button', { name: 'حفظ طريقة التحديث' }).click();
  await p.getByText('حُفظت طريقة التحديث').waitFor();
  await p.getByRole('button', { name: /إنشاء فرع النشر/ }).click();
  await p.getByText('أُنشئ الفرع release').waitFor();
  if (refs.release !== OLD) throw new Error('release branch not created on the deployed commit');
  await shot('61-updates-method');
  step('GitHub method: token saved (masked), release branch created on the running version');

  // ---- Update now ----
  await p.getByTestId('update-now').click();
  await p.getByTestId('update-progress').waitFor();
  if (refs.release !== NEW) throw new Error('release branch not moved to the newest commit');
  await noOverflow('progress');
  await shot('62-updates-progress');
  step('update now: release branch moved, live progress shown');

  // ---- "Cloudflare finished building": a new version answers ----
  fs.writeFileSync(versionFile, JSON.stringify({ version: 'bbbbbbb-202611290300', commit: NEW, builtAt: new Date().toISOString() }) + '\n');
  execSync(process.env.RESTART_CMD, { stdio: 'inherit', shell: '/bin/bash' });
  await openUpdates();
  await p.getByTestId('current-version').getByText('bbbbbbb-202611290300').waitFor();
  const history = p.getByTestId('update-history');
  await history.getByText('✅ تم').waitFor();
  const cfg = await (await p.request.post(`${URL}/api/rpc/app:config`, { data: {} })).json();
  if (cfg.forceUpdateVersion !== 'bbbbbbb-202611290300') throw new Error('devices were not asked to refresh');
  await shot('63-updates-done');
  step('new version detected: update marked done, players\' devices asked to refresh');

  // ---- Roll back ----
  await history.getByRole('button', { name: /رجوع لما قبله/ }).first().click();
  await p.getByTestId('update-progress').waitFor();
  if (refs.release !== OLD) throw new Error('rollback did not move the release branch back');
  step('roll back: release branch moved back to the previous version');

  // ---- Schedule for tonight (after the rollback "finishes") ----
  fs.writeFileSync(versionFile, JSON.stringify({ ...deployed, version: `${OLD.slice(0, 7)}-202611290310` }) + '\n');
  execSync(process.env.RESTART_CMD, { stdio: 'inherit', shell: '/bin/bash' });
  await openUpdates();
  await p.getByRole('button', { name: /حدّث الليلة/ }).click();
  await p.getByTestId('update-scheduled').waitFor();
  await shot('64-updates-scheduled');
  await p.getByRole('button', { name: 'إلغاء الجدولة' }).click();
  await p.getByText('أُلغي التحديث المجدول').waitFor();
  step('schedule tonight, then cancel');

  // Restore the real version file for later suites.
  fs.writeFileSync(versionFile, JSON.stringify(deployed) + '\n');
  await browser.close();
  gh.close();
  if (errors.length) throw new Error('page errors: ' + errors.join(' | '));
  console.log('E2E updates passed');
})().catch((e) => {
  try { fs.writeFileSync(versionFile, JSON.stringify(deployed) + '\n'); } catch { /* ignore */ }
  console.error('✗', e.message);
  process.exit(1);
});
