// The background music end to end, against wrangler dev with ADMIN_PASSWORD=test-pass on a fresh
// database (after `npm run build`): the panel's switch and volume, a phone (off until the player
// turns it on from ⚙️, then the file is fetched and plays), the TV (on by itself after the first
// tap), the owner turning it off for everyone (in a room too), and the music stopping when the
// page is hidden and carrying on when it is shown again.
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { sleep, URL_BASE } from './probes/wsclient.mjs';

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ' — ' + JSON.stringify(detail).slice(0, 300) : ''}`); };
const { token } = await (await fetch(`${URL_BASE}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'test-pass' }) })).json();
const admin = (path, method = 'GET', body) => fetch(`${URL_BASE}/api/admin${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, ...(body ? { body: JSON.stringify(body) } : {}) }).then((r) => r.json());
const config = async () => (await (await fetch(`${URL_BASE}/api/rpc/app:config`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json()).config;
const until = async (what, fn, ms = 15_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await sleep(200); }
  console.log(`  (waited ${ms / 1000}s for ${what})`);
  return false;
};

// The file: there, an mp3, cached for a week.
const file = await fetch(`${URL_BASE}/music/background.mp3`);
const bytes = (await file.arrayBuffer()).byteLength;
check('the music file is served (about 1.7 MB)', file.ok && bytes > 1_000_000 && bytes < 2_500_000, { status: file.status, bytes });
check('it is not downloaded by the offline cache for everyone', !/music/.test(await (await fetch(`${URL_BASE}/sw.js`)).text()));

let c = await config();
check('the music starts allowed, at 40%', c.look?.music === true && c.look?.musicVolume === 40, c.look);

const browser = await chromium.launch();
const errors = [];
const page = async (opts = {}) => {
  const p = await (await browser.newContext({ ...devices['iPhone 13'], locale: 'ar', ...opts })).newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.musicRequests = 0;
  p.on('request', (r) => { if (r.url().includes('/music/')) p.musicRequests++; });
  await p.addInitScript(() => localStorage.setItem('alsundooq:tour-seen', '1'));
  return p;
};
const playing = (loc) => loc.getAttribute('data-playing').then((v) => v === 'true').catch(() => false);

// --- The panel ---
const panel = await page();
await panel.goto(`${URL_BASE}/admin`);
await panel.getByLabel('كلمة المرور').fill('test-pass');
await panel.getByRole('button', { name: /دخول/ }).click();
await panel.getByRole('tab', { name: '🎨 المظهر والموسيقى والروبوت' }).click();
const musicSwitch = panel.getByRole('switch', { name: /الموسيقى في اللعبة/ });
check('the panel: «الموسيقى في اللعبة» is on', await musicSwitch.isChecked());
check('the panel: a preview to listen to', (await panel.getByTestId('music-preview').getAttribute('src')) === '/music/background.mp3');
const slider = panel.getByTestId('music-volume');
await slider.focus();
await slider.press('ArrowUp'); // 45
await slider.press('ArrowUp'); // 50
await panel.getByText('✅ مستوى الموسيقى: 50٪').waitFor();
c = await config();
check('the panel: the volume is saved and sent to devices', c.look?.musicVolume === 50, c.look);
check('the panel itself plays nothing', panel.musicRequests === 0);
check('a volume outside 5–100 is refused', !(await admin('/settings', 'PUT', { musicVolume: 0 })).ok);

// --- A phone: off at first, on from ⚙️ ---
const phone = await page();
await phone.goto(`${URL_BASE}/`);
await phone.getByTestId('settings-btn').click();
const phoneBtn = phone.getByTestId('music-btn');
await phoneBtn.waitFor();
check('a phone: the music is off at first', (await phoneBtn.innerText()).includes('الموسيقى متوقفة') && !(await playing(phoneBtn)));
await sleep(500);
check('a phone: the file is not downloaded while the music is off', phone.musicRequests === 0);
await phoneBtn.click();
await until('the phone music playing', () => playing(phoneBtn));
check('a phone: turned on from ⚙️, it plays', await playing(phoneBtn) && (await phoneBtn.innerText()).includes('الموسيقى تعمل'));
check('a phone: the file was downloaded once', phone.musicRequests === 1, phone.musicRequests);
// Hidden (another app, a locked screen): it stops; shown again, it carries on.
const setVisible = (p, state) => p.evaluate((s) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s });
  document.dispatchEvent(new Event('visibilitychange'));
}, state);
await setVisible(phone, 'hidden');
await until('stopped when hidden', async () => !(await playing(phoneBtn)));
check('a phone: it stops when the page is hidden', !(await playing(phoneBtn)));
await setVisible(phone, 'visible');
await until('playing again', () => playing(phoneBtn));
check('a phone: it carries on when shown again (no new download)', await playing(phoneBtn) && phone.musicRequests === 1);
// The choice is kept on the phone.
await phone.reload();
await phone.locator('body').click({ position: { x: 5, y: 300 } }); // a first tap, as a person would
await phone.getByTestId('settings-btn').click();
await until('playing after reload', () => playing(phone.getByTestId('music-btn')));
check('a phone: the choice stays after a reload', await playing(phone.getByTestId('music-btn')));
await phone.getByTestId('music-btn').click();
check('a phone: turned off again from ⚙️', (await phone.getByTestId('music-btn').innerText()).includes('الموسيقى متوقفة'));

// --- A room and its TV: the TV plays by itself after the first tap ---
const host = await page();
await host.goto(`${URL_BASE}/`);
await host.getByLabel('اسمك').fill('مضيف');
await host.getByRole('button', { name: 'إنشاء غرفة جديدة' }).click();
await host.getByText('غرفة الانتظار').waitFor();
const code = (await host.getByTestId('room-code').textContent()).trim();
const tv = await page({ ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } });
await tv.goto(`${URL_BASE}/tv?room=${code}`);
await tv.locator('main.tv:not(.tv-start)').waitFor();
const tvBtn = tv.getByTestId('tv-music');
await tvBtn.waitFor();
check('the TV: the music is on by itself', (await tvBtn.getAttribute('aria-pressed')) === 'true');
await tv.mouse.click(640, 400); // the first tap (browsers allow sound only after one)
await until('the TV music playing', () => playing(tvBtn));
check('the TV: it plays after the first tap', await playing(tvBtn));
await tvBtn.click();
await until('TV stopped', async () => !(await playing(tvBtn)));
check('the TV: 🎵 turns it off for this screen', !(await playing(tvBtn)) && (await tvBtn.getAttribute('aria-pressed')) === 'false');
await tvBtn.click();
await until('TV playing again', () => playing(tvBtn));

// --- The owner turns it off for everyone: the TV in the room stops with the next room update ---
await musicSwitch.click();
await panel.getByText('✅ أُطفئت الموسيقى عند الجميع').waitFor();
c = await config();
check('the owner turns it off: sent to devices', c.look?.music === false, c.look);
await sleep(3500); // rooms keep the settings for 3 seconds (src/worker/stores.ts)
const guest = await page();
await guest.goto(`${URL_BASE}/?room=${code}`);
await guest.getByLabel('اسمك').fill('ضيف');
await guest.getByRole('button', { name: 'دخول' }).click(); // a player joins: the room tells everyone
await until('the TV button gone', async () => (await tvBtn.count()) === 0);
check('the owner turns it off: the TV stops and its 🎵 goes', (await tvBtn.count()) === 0);
await guest.getByTestId('settings-btn').click();
check('the owner turns it off: no music item in ⚙️', (await guest.getByTestId('music-btn').count()) === 0);
const fresh = await page();
await fresh.goto(`${URL_BASE}/`);
await fresh.getByTestId('settings-btn').click();
check('the owner turns it off: a new visitor has no music item either', (await fresh.getByTestId('music-btn').count()) === 0);

// Back on, as it was.
await musicSwitch.click();
await panel.getByText('✅ الموسيقى متاحة 🎵').waitFor();
check('the owner turns it back on', (await config()).look?.music === true);

check('no page errors', errors.length === 0, errors);
await browser.close();
console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
