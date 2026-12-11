// Content stored in parts and loaded per section, against a local D1 that holds content saved by an
// older app version (the single-row `content` table). Run by:
//   rm -rf <dir>; npx wrangler d1 migrations apply DB --local --persist-to <dir>
//   npx tsx tests/helpers/seed-old-content.ts > seed.sql
//   npx wrangler d1 execute DB --local --persist-to <dir> --file seed.sql
//   npx wrangler dev --local --port 8787 --persist-to <dir> --var ADMIN_PASSWORD:test-pass --var ROOMS_PER_IP:10000
//   PERSIST_DIR=<dir> node tests/e2e-content-parts.mjs
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { Client, sleep, URL_BASE } from './probes/wsclient.mjs';

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ' — ' + JSON.stringify(detail).slice(0, 300) : ''}`); };
const sql = (q) => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--persist-to', process.env.PERSIST_DIR, '--json', '--command', q], { encoding: 'utf8', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } }))[0].results;
const get = async (path) => { const r = await fetch(URL_BASE + path); return { body: await r.json(), cache: r.headers.get('cache-control'), version: r.headers.get('x-content-version') }; };

// --- 1. The old table moved into parts on first use, with the owner's edits and its version ---
const g = await get('/api/content/general');
check('the old content moved over with its version (phones do not reload for nothing)', g.body.version === 7, g.body.version);
check('the owner\'s added thing and archived thing came along', g.body.items.find((i) => i.id === 'own_dallah2')?.name === 'دلة نحاس' && g.body.items.find((i) => i.id === 'spoon')?.disabled === true);
check('the everyday section has no footballers', g.body.items.length > 300 && !g.body.items.some((i) => i.section === 'football'));
const f = await get('/api/content/football');
check('the football section has the owner\'s edit, and only footballers', f.body.items.find((i) => i.id === 'fb_messi')?.aliases.includes('ليونيل المالك') && f.body.items.every((i) => i.section === 'football'));
const parts = sql('SELECT part, COUNT(*) AS chunks, MAX(version) AS v FROM content_parts GROUP BY part ORDER BY part');
check('one row per part', JSON.stringify(parts.map((p) => p.part)) === JSON.stringify(['items:artists', 'items:brands', 'items:cars', 'items:cities', 'items:football', 'items:general', 'legacy', 'meta', 'questions']), parts);
const old = sql('SELECT version, updated_at, length(json) AS n FROM content WHERE id = 1')[0];
check('the old table is kept as it was', old.version === 7 && old.updated_at === 1700000000000 && old.n > 300000, old);

// --- 2. Cached for good only at the exact version ---
check('?v= of the current version: cached for good', (await get('/api/content/general?v=7')).cache.includes('immutable'));
check('no ?v=: not cached', g.cache === 'no-store');
check('an old ?v=: not cached', (await get('/api/content/general?v=6')).cache === 'no-store');
const made = await fetch(URL_BASE + '/api/content/no_such_section?v=7');
check('a section that does not exist: 404, not cached', made.status === 404 && made.headers.get('cache-control') === 'no-store');

// --- 3. The admin panel: same content; saving writes only the changed part ---
const { token } = await (await fetch(`${URL_BASE}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'test-pass' }) })).json();
const auth = { Authorization: `Bearer ${token}` };
// No power cards: the round starts as soon as both have hidden.
await fetch(`${URL_BASE}/api/admin/settings`, { method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ cardsEnabled: false }) });
const admin = await (await fetch(`${URL_BASE}/api/admin/content`, { headers: auth })).json();
check('the panel reads the whole content as before', admin.content.version === 7 && admin.content.items.some((i) => i.id === 'own_dallah2') && admin.content.items.some((i) => i.id === 'fb_messi'));
const pack = admin.content;
pack.items.find((i) => i.id === 'own_dallah2').aliases.push('دلة جدتي');
const put = await (await fetch(`${URL_BASE}/api/admin/content`, { method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ content: pack }) })).json();
check('saving from the panel works', put.ok && put.version === 8, put);
const after = Object.fromEntries(sql('SELECT part, MAX(version) AS v FROM content_parts GROUP BY part').map((r) => [r.part, r.v]));
check('only the everyday things were written', after['items:general'] === 8 && after['items:football'] === 7 && after.questions === 7 && after.meta === 7, after);
await sleep(5500); // each instance checks for new content every 5 s
check('the football section kept its version (phones keep their copy)', (await get('/api/content/football')).body.version === 7 && (await get('/api/content/football?v=7')).cache.includes('immutable'));
check('the everyday section moved on', (await get('/api/content/general')).body.version === 8);

// --- 4. Phones: no content in the first download, then only the room's section ---
const html = await (await fetch(URL_BASE + '/')).text();
const scripts = [...html.matchAll(/src="(\/assets\/[^"]+\.js)"/g)].map((m) => m[1]);
const firstJs = (await Promise.all(scripts.map(async (s) => (await fetch(URL_BASE + s)).text()))).join('');
check('the game\'s first download has no content in it', scripts.length > 0 && !firstJs.includes('خاشوقة') && !firstJs.includes('ليونيل'), scripts);

const browser = await chromium.launch();
const errors = [];
const phone = async () => {
  const page = await (await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' })).newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.loaded = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/content')) page.loaded.push(u.pathname + u.search); });
  return page;
};
const A = new Client();
let sa = null;
A.on('state:update', (x) => (sa = x));
const { code } = await A.call('room:create', { name: 'أحمد', avatar: 'box01' });
const page = await phone();
await page.goto(`${URL_BASE}/?room=${code}`);
await page.getByLabel('اسمك').fill('بدر');
await page.getByRole('button', { name: 'دخول' }).click();
await page.getByText('غرفة الانتظار').waitFor();
await sleep(800);
check('the phone loaded the avatars, then the room\'s section at its version', page.loaded[0] === '/api/content/meta' && page.loaded.includes('/api/content/general?v=8') && !page.loaded.some((u) => u.includes('football')), page.loaded);

// A phone whose first download of the section fails (network drop) tries again by itself.
const flaky = await phone();
let dropped = 0;
await flaky.route('**/api/content/general*', (r) => (dropped++ === 0 ? r.abort('failed') : r.continue()));
await flaky.goto(`${URL_BASE}/?room=${code}`);
await flaky.getByLabel('اسمك').fill('سلمى');
await flaky.getByRole('button', { name: 'دخول' }).click();
await flaky.getByText('غرفة الانتظار').waitFor();
await sleep(4000);
check('a failed section download is tried again', dropped >= 2 && flaky.loaded.filter((u) => u.startsWith('/api/content/general')).length >= 2, flaky.loaded);
await flaky.getByRole('button', { name: /خروج|مغادرة/ }).first().click().catch(() => {});
await flaky.context().close();
await sleep(500);

const tv = await phone();
await tv.goto(`${URL_BASE}/tv?room=${code}`);
await A.call('room:section', { section: 'football' });
await sleep(1200);
check('the host picks football: the phone loads football', page.loaded.includes('/api/content/football?v=7'), page.loaded);
check('the TV loads the room\'s section too', tv.loaded.includes('/api/content/football?v=7'), tv.loaded);
await A.call('room:section', { section: 'general' });
await A.call('game:start');
await page.getByText('خبّئ شيئاً في صندوقك').waitFor();
await page.getByLabel('مثلاً: ملعقة، سيارة، قطة…').fill('دلة جدتي');
await page.getByText('وجدناه').waitFor();
check('the owner\'s own thing (and the alias saved in the panel) is found while hiding', (await page.locator('.picker .choice.big').innerText()).includes('دلة نحاس'));
await page.getByRole('button', { name: 'تصفح كل الأصناف' }).click();
await page.getByRole('heading', { name: 'أشياء المالك' }).waitFor();
check('«browse all» lists the loaded section', (await page.locator('.picker .choice', { hasText: 'دلة نحاس' }).count()) >= 1 && !(await page.locator('.picker .choice', { hasText: 'ميسي' }).count()));
await page.locator('.picker .choice', { hasText: 'دلة نحاس' }).first().click();
await A.call('item:hide', { itemId: 'cat' });
await page.getByText('الدور 1').waitFor();
await tv.getByText('الدور 1').first().waitFor();
check('the round plays on the phone and the TV', true);

// --- 5. Deleted from the panel mid-round: the round keeps working ---
const now = (await (await fetch(`${URL_BASE}/api/admin/content`, { headers: auth })).json()).content;
now.items = now.items.filter((i) => i.id !== 'own_dallah2');
await fetch(`${URL_BASE}/api/admin/content`, { method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ content: now }) });
await sleep(5500);
const q = await A.call('question:confirm', { questionId: 'q_metal', typed: '' });
await sleep(500);
const bId = sa.players.find((p) => p.name === 'بدر').id;
check('a question about a thing deleted mid-round is still answered from it', q.ok && sa.asked[0]?.answers[bId] === 'yes', { q, asked: sa.asked[0] });

check('no page errors', errors.length === 0, errors);
await browser.close();
console.log(failures ? `${failures} failed` : 'E2E content parts passed');
process.exit(failures ? 1 : 0);
