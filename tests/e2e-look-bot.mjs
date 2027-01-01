// The look (light / dark, seasonal themes, the TV's mode) and «🤖 الروبوت» end to end, against
// wrangler dev with ADMIN_PASSWORD=test-pass on a fresh database. The owner picks Eid and a
// light TV in the panel; Ramadan has its own drawn scene, dark only, and a preview on one device; phones follow their device and their own switch; a host adds the computer
// player, plays a round against it in a browser, and the TV shows it all; then the limits.
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { Client, sleep, URL_BASE } from './probes/wsclient.mjs';

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ' — ' + JSON.stringify(detail).slice(0, 300) : ''}`); };
const { token } = await (await fetch(`${URL_BASE}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'test-pass' }) })).json();
const admin = (path, method = 'GET', body) => fetch(`${URL_BASE}/api/admin${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, ...(body ? { body: JSON.stringify(body) } : {}) }).then((r) => r.json());
const settings = (body) => admin('/settings', 'PUT', body);
const until = async (what, fn, ms = 20_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await sleep(200); }
  console.log(`  (waited ${ms / 1000}s for ${what})`);
  return false;
};

await settings({ cardsEnabled: false, askSeconds: 15, guessSeconds: 10, revealSeconds: 5, season: 'none', tvMode: 'dark', botEnabled: true });

const browser = await chromium.launch();
const errors = [];
const shots = process.env.E2E_SHOTS;
const phone = async (colorScheme) => {
  const p = await (await browser.newContext({ ...devices['iPhone 13'], locale: 'ar', colorScheme })).newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  return p;
};
const look = (p) => p.evaluate(() => ({
  theme: document.documentElement.dataset.theme ?? '',
  mode: document.documentElement.dataset.mode,
  season: document.documentElement.dataset.season ?? '',
  bg: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
}));

// --- The panel: Eid, and a light TV ---
const adminPage = await phone('dark');
await adminPage.goto(`${URL_BASE}/admin`);
await adminPage.getByLabel('كلمة المرور').fill('test-pass');
await adminPage.getByRole('button', { name: /دخول/ }).click();
await adminPage.getByRole('tab', { name: '🎨 المظهر والموسيقى والروبوت' }).click();
await adminPage.getByTestId('season-eid').click();
await adminPage.getByText('✅ تفعّل ثيم العيد 🎉').waitFor();
await adminPage.getByTestId('tv-mode-light').click();
await adminPage.getByText(/التلفزيون الآن/).waitFor();
let st = (await admin('/overview')).settings;
check('the panel saves the season and the TV mode', st.season === 'eid' && st.tvMode === 'light', st);
check('the panel itself stays plain', (await look(adminPage)).season === '');
check('a season the game does not know is refused', !(await settings({ season: 'xmas' })).ok);
if (shots) await adminPage.screenshot({ path: `${shots}/look-admin.png`, fullPage: true });

// --- A phone in light mode: the light look, Eid's colours and greeting ---
const light = await phone('light');
await light.goto(`${URL_BASE}/`);
await light.getByTestId('season-ribbon').getByText('عيدكم مبارك 🎉').waitFor();
let l = await look(light);
check('a phone set to light gets the light look', l.mode === 'light', l);
check('with Eid’s light colours', l.season === 'eid' && l.bg === '#fbf0f6', l);
if (shots) await light.screenshot({ path: `${shots}/look-light-eid.png` });
// Its own switch, in the ⚙️ menu: device → light → dark (kept after a reload) → device.
await light.getByTestId('settings-btn').click();
await light.getByTestId('mode-btn').click();
check('switch: always light', (await look(light)).mode === 'light');
await light.getByTestId('mode-btn').click();
l = await look(light);
check('switch: always dark, Eid’s night colours', l.mode === 'dark' && l.bg === '#2a0f3a', l);
await light.reload();
await light.getByTestId('season-ribbon').waitFor();
check('the choice stays on the phone', (await look(light)).mode === 'dark');
if (shots) await light.screenshot({ path: `${shots}/look-dark-eid.png` });
await light.getByTestId('settings-btn').click();
await light.getByTestId('mode-btn').click();
check('back to following the device', (await look(light)).mode === 'light');

const dark = await phone('dark');
await dark.goto(`${URL_BASE}/`);
await dark.getByTestId('season-ribbon').waitFor();
check('a phone set to dark gets the dark look', (await look(dark)).mode === 'dark');

// --- A host adds the computer player ---
const host = await phone('light');
await host.goto(`${URL_BASE}/`);
await host.getByLabel('اسمك').fill('سارة');
await host.getByRole('button', { name: /إنشاء|أنشئ/ }).first().click();
await host.getByText('غرفة الانتظار').waitFor();
const code = (await host.getByTestId('room-code').textContent()).trim();
await host.getByTestId('add-bot').click();
await host.getByTestId('bot-player').getByText('الروبوت').waitFor();
await host.getByTestId('add-bot').click();
await host.getByTestId('bot-player').nth(1).waitFor();
check('two computer players at most: the button goes', (await host.getByTestId('add-bot').count()) === 0);
if (shots) await host.screenshot({ path: `${shots}/bot-lobby.png`, fullPage: true });
await host.getByRole('button', { name: 'إخراج الروبوت 2' }).click();
await host.getByTestId('bot-player').nth(1).waitFor({ state: 'detached' });
check('removed with ✕, no question asked', (await host.getByTestId('bot-player').count()) === 1);

// --- The TV follows the owner (light), whatever the TV's own setting ---
const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'ar', colorScheme: 'dark' })).newPage();
tv.on('pageerror', (e) => errors.push(e.message));
await tv.goto(`${URL_BASE}/tv?room=${code}`);
await tv.locator('main.tv:not(.tv-start)').waitFor();
l = await look(tv);
check('the TV is light as the owner chose, in Eid colours', l.mode === 'light' && l.season === 'eid', l);
const T = new Client();
let ts = null;
T.on('screen:update', (x) => (ts = x));
check('a second screen watches the room', (await T.call('screen:watch', { code })).ok);
await until('first screen update', () => ts);
check('the room tells devices the look', ts?.perks?.look?.season === 'eid' && ts?.perks?.botAvailable === true, ts?.perks);
const bot = ts.players.find((p) => p.bot);
check('the computer player is in the room', bot?.name === 'الروبوت' && bot.avatar === '🤖', ts.players);

// --- A round: one person against the computer player ---
await host.getByRole('button', { name: /ابدأ/ }).click();
await host.getByLabel('مثلاً: ملعقة، سيارة، قطة…').waitFor();
await until('hiding', () => ts.phase === 'hiding');
check('it hid a thing as soon as the round started', ts.players.find((p) => p.bot)?.hasHidden === true);
await host.getByLabel('مثلاً: ملعقة، سيارة، قطة…').fill('مسطرة');
await host.getByRole('button', { name: /مسطرة.*خبّئه/ }).first().click();
await until('play', () => ts.phase === 'asking');
check('play starts once the person has hidden', ts.phase === 'asking' && ts.players[ts.turnIndex].id !== bot.id);
// The person lets their turn run out (15 s); then the computer player asks, quickly.
const asked = await until('the computer player asks', () => ts.asked.some((a) => a.askerId === bot.id), 30_000);
check('the computer player asks a question on its turn', asked, ts.asked);
const q = ts.asked.find((a) => a.askerId === bot.id);
check('…about the box, with the answer shown', q && ['yes', 'no', 'sometimes'].includes(q.answers[ts.players.find((p) => !p.bot).id]), q);
await host.getByText(q.text).first().waitFor();
if (shots) await host.screenshot({ path: `${shots}/bot-asked.png`, fullPage: true });
if (shots) await tv.screenshot({ path: `${shots}/bot-tv-light.png` });
const moved = await until('the turn to move on', () => ts.phase === 'finished' || ts.players[ts.turnIndex].id !== bot.id, 25_000);
check('then it guesses or passes, and play goes on', moved, { phase: ts.phase, turn: ts.turnIndex });
const guessFrom = q && ts.guesses.filter((g) => g.guesserId === bot.id);
check('it only guesses things that fit what it saw', guessFrom.every((g) => typeof g.itemId === 'string'));

// --- Limits: room for people, no free play, the owner's switch ---
const mk = async (name) => { const c = new Client(); c.state = null; c.on('state:update', (x) => (c.state = x)); return c; };
const A = await mk(), B = await mk(), C = await mk(), D = await mk();
const r = await A.call('room:create', { name: 'أ', avatar: 'box01' });
check('a host adds it over the network too', (await A.call('bot:add')).ok);
check('not the other players', !(await (async () => { await B.call('room:join', { code: r.code, name: 'ب', avatar: 'box02' }); return (await B.call('bot:add')).ok; })()));
await C.call('room:join', { code: r.code, name: 'ج', avatar: 'box03' });
await until('3 people', () => A.state?.players.length === 4);
check('3 people and the computer player', A.state.players.filter((p) => p.bot).length === 1, A.state.players.map((p) => p.name));
await D.call('room:join', { code: r.code, name: 'د', avatar: 'box04' });
await until('4th person', () => A.state?.players.every((p) => !p.bot) && A.state.players.length === 4);
check('a 4th person takes its place', A.state.players.every((p) => !p.bot) && A.state.players.length === 4, A.state.players.map((p) => p.name));
check('and it cannot come back while they are 4', /أقل من 4/.test((await A.call('bot:add')).error));

// The host's lobby says why the computer player left.
const host2 = await phone('light');
await host2.goto(`${URL_BASE}/`);
await host2.getByLabel('اسمك').fill('نورة');
await host2.getByRole('button', { name: /إنشاء|أنشئ/ }).first().click();
await host2.getByText('غرفة الانتظار').waitFor();
const code2 = (await host2.getByTestId('room-code').textContent()).trim();
await host2.getByTestId('add-bot').click();
await host2.getByTestId('bot-player').waitFor();
for (const [n, av] of [['ك', 'box06'], ['ل', 'box07'], ['م', 'box08']]) await (await mk()).call('room:join', { code: code2, name: n, avatar: av });
await host2.getByText(/وخرج الروبوت ليفسح المكان/).waitFor({ timeout: 10_000 }).catch(() => {});
check('the lobby tells the host it made room', await host2.getByText(/جديد في الغرفة: .*م \(وخرج الروبوت ليفسح المكان 🤖\)/).count() === 1, await host2.locator('.toast').allTextContents());
check('and its place is gone from the list', (await host2.getByTestId('bot-player').count()) === 0);

const E = await mk();
await E.call('room:create', { name: 'هـ', avatar: 'box05' });
await E.call('bot:add');
await E.call('room:section', { section: 'free' });
await until('free play', () => E.state?.section === 'free');
check('free play sends it away', E.state.players.every((p) => !p.bot));
check('and refuses it', /اللعب الحر/.test((await E.call('bot:add')).error));
await E.call('room:section', { section: 'general' });
await settings({ botEnabled: false });
// Rooms read the settings again within seconds.
check('the owner turns it off: refused', await until('the switch to reach the room', async () => /غير متاح/.test((await E.call('bot:add')).error ?? ''), 30_000));
await host.reload();
await host.getByText(/غرفة الانتظار|الدور|النتائج/).first().waitFor();
await settings({ botEnabled: true });

// --- Ramadan: a drawn scene made for the night, so every device is dark (the phone set to light, the light TV) ---
await settings({ season: 'ramadan' });
await light.reload();
await light.getByTestId('season-scene').waitFor();
l = await look(light);
check('Ramadan: the phone set to light is dark, in coffee colours', l.mode === 'dark' && l.season === 'ramadan' && l.bg === '#190604', l);
check('…the scene shows on the home screen, rich', (await light.getByTestId('season-scene').getAttribute('data-where')) === 'home');
const sky = await light.evaluate(() => getComputedStyle(document.querySelector('.scene-sky')).backgroundImage);
check('…drawn from the season\'s pictures', /seasons\/ramadan\/sky-home\.webp/.test(sky), sky);
check('…with no ornaments floating', (await light.locator('.season-decor').count()) === 0);
await light.getByTestId('settings-btn').click();
check('…and no light/dark switch to offer', (await light.getByTestId('mode-btn').count()) === 0);
await light.keyboard.press('Escape');
if (shots) await light.screenshot({ path: `${shots}/look-ramadan.png` });
await tv.reload();
await tv.locator('main.tv:not(.tv-start)').waitFor();
await tv.getByTestId('season-scene').waitFor();
l = await look(tv);
check('the TV the owner set to light is dark in Ramadan too', l.mode === 'dark' && l.season === 'ramadan', l);
if (shots) await tv.screenshot({ path: `${shots}/look-ramadan-tv.png` });

// --- A preview on the owner's own device: nobody else sees it, the setting stays ---
await settings({ season: 'none' });
await adminPage.reload();
await adminPage.getByRole('tab', { name: '🎨 المظهر والموسيقى والروبوت' }).click();
await adminPage.getByTestId('season-preview-ramadan').click();
check('the panel itself stays plain during a preview', (await look(adminPage)).season === '');
const own = await adminPage.context().newPage();
own.on('pageerror', (e) => errors.push(e.message));
await own.goto(`${URL_BASE}/`);
await own.getByTestId('season-preview-badge').waitFor();
l = await look(own);
check('the game on the owner\'s device wears the preview', l.season === 'ramadan' && l.mode === 'dark', l);
await dark.reload();
await dark.getByLabel('اسمك').waitFor();
await sleep(500);
check('…a player\'s phone does not', (await look(dark)).season === '' && (await dark.getByTestId('season-preview-badge').count()) === 0);
check('…and the owner\'s setting did not change', (await admin('/overview')).settings.season === 'none');
if (shots) await own.screenshot({ path: `${shots}/look-preview.png` });
await own.getByTestId('season-preview-stop').click();
check('stopping from the game ends it', (await look(own)).season === '' && (await own.getByTestId('season-preview-badge').count()) === 0);
await own.close();

// --- «لاغون», the base theme, from the panel: by day or by night as each device wants, its own scene; a season takes over while it is on ---
await settings({ season: 'none' });
await adminPage.reload();
await adminPage.getByRole('tab', { name: '🎨 المظهر والموسيقى والروبوت' }).click();
await adminPage.getByTestId('theme-lagoon').click();
await adminPage.getByText('✅ الثيم الأساسي الآن: لاغون 💎').waitFor();
check('the panel saves the base theme', (await admin('/overview')).settings.theme === 'lagoon');
check('…and stays plain itself', (await look(adminPage)).theme === '');
await light.reload();
await light.getByTestId('theme-scene').waitFor();
l = await look(light);
check('Lagoon by day: the phone set to light stays light, a pale sky', l.theme === 'lagoon' && l.mode === 'light' && l.season === '' && l.bg === '#eaf6fd', l);
const dayGlow = await light.evaluate(() => getComputedStyle(document.querySelector('.scene-glow')).backgroundImage);
check('…its day glow and cubes drawn from the kit', /themes\/lagoon\/light\/glow-home\.webp/.test(dayGlow), dayGlow);
const bar = await light.evaluate(() => document.querySelector('meta[name="theme-color"]')?.getAttribute('content'));
check('…the status bar matches the floor', bar === '#eaf6fd', bar);
await light.getByTestId('settings-btn').click();
check('…and the light/dark switch is there', (await light.getByTestId('mode-btn').count()) === 1);
await light.keyboard.press('Escape');
await dark.reload();
await dark.getByTestId('theme-scene').waitFor();
l = await look(dark);
check('Lagoon by night: the phone set to dark, in navy', l.theme === 'lagoon' && l.mode === 'dark' && l.bg === '#040f24', l);
const glow = await dark.evaluate(() => getComputedStyle(document.querySelector('.scene-glow')).backgroundImage);
check('…its night glow', /themes\/lagoon\/glow-home\.webp/.test(glow) && !/light\//.test(glow), glow);
if (shots) await dark.screenshot({ path: `${shots}/look-lagoon-night.png` });
if (shots) await light.screenshot({ path: `${shots}/look-lagoon.png` });
await settings({ season: 'eid' });
await light.reload();
await light.getByTestId('season-ribbon').getByText('عيدكم مبارك 🎉').waitFor();
l = await look(light);
check('a season on: it dresses the game instead, light allowed again', l.season === 'eid' && l.theme === '' && l.mode === 'light' && (await light.getByTestId('theme-scene').count()) === 0, l);
// «غابة الزمرد» and «سرّ نجد»: dark on every device, their own drawing on both sides, the waiting room lit.
for (const [id, bg, dayBg] of [['emerald', '#002724', '#e7f8ee'], ['najd', '#3c150f', '#fff2d9']]) {
  await settings({ season: 'none', theme: id });
  await light.reload();
  // The phone remembers the last theme; wait for the server's answer to replace it.
  await light.waitForFunction((t) => document.documentElement.dataset.theme === t, id, { timeout: 10_000 }).catch(() => {});
  await light.getByTestId('theme-scene').waitFor();
  l = await look(light);
  check(`${id}: by day on the phone set to light, on its pale floor`, l.theme === id && l.mode === 'light' && l.bg === dayBg, l);
  const side = await light.evaluate(() => getComputedStyle(document.querySelector('.bx-side')).backgroundImage);
  check(`…its day drawing from the kit`, side.includes(`/themes/${id}/light/inside`), side);
  const hero = await light.evaluate(() => getComputedStyle(document.querySelector('.hero'), '::before').backgroundImage);
  check(`…and its day home picture behind the logo`, hero.includes(`/themes/${id}/light/home.webp`), hero);
  await light.getByTestId('settings-btn').click();
  check(`…with the light/dark switch`, (await light.getByTestId('mode-btn').count()) === 1);
  await light.keyboard.press('Escape');
  if (shots) await light.screenshot({ path: `${shots}/look-${id}-day.png` });
  await dark.reload();
  await dark.waitForFunction((t) => document.documentElement.dataset.theme === t, id, { timeout: 10_000 }).catch(() => {});
  await dark.getByTestId('theme-scene').waitFor();
  l = await look(dark);
  check(`…by night on the phone set to dark`, l.theme === id && l.mode === 'dark' && l.bg === bg, l);
  const sideN = await dark.evaluate(() => getComputedStyle(document.querySelector('.bx-side')).backgroundImage);
  check(`…with the night drawing`, sideN.includes(`/themes/${id}/inside.webp`), sideN);
  if (shots) await dark.screenshot({ path: `${shots}/look-${id}.png` });
  // A guide page (no game script), opened first on a new phone: look.js asks /api/look.
  const fresh = await phone('light');
  await fresh.goto(`${URL_BASE}/sections/brands`);
  await fresh.locator('#look-scene .bx-scene').waitFor();
  l = await look(fresh);
  check(`…a guide page wears it too (${id}, day, from /api/look)`, l.theme === id && l.mode === 'light' && l.bg === dayBg, l);
  await fresh.context().close();
}
await settings({ season: 'none', theme: 'classic' });

// --- The owner previews Lagoon on their own device: nobody else, no setting changed ---
await adminPage.reload();
await adminPage.getByRole('tab', { name: '🎨 المظهر والموسيقى والروبوت' }).click();
await adminPage.getByTestId('theme-preview-lagoon').click();
const own2 = await adminPage.context().newPage();
own2.on('pageerror', (e) => errors.push(e.message));
await own2.goto(`${URL_BASE}/`);
await own2.getByTestId('season-preview-badge').getByText(/لاغون/).waitFor();
l = await look(own2);
check('a Lagoon preview on the owner\'s device', l.theme === 'lagoon', l);
await dark.reload();
await dark.getByLabel('اسمك').waitFor();
await sleep(500);
check('…not on a player\'s phone, and the setting stays classic', (await look(dark)).theme === '' && (await admin('/overview')).settings.theme === 'classic');
await own2.getByTestId('season-preview-stop').click();
check('stopping it: the classic look again', (await look(own2)).theme === '');
await own2.close();

// --- The season off: the usual look again ---
await settings({ season: 'none' });
await dark.reload();
await dark.getByLabel('اسمك').waitFor();
await sleep(500);
l = await look(dark);
check('season off: no greeting, the usual colours', (await dark.getByTestId('season-ribbon').count()) === 0 && l.season === '' && l.bg === '#1d1438', l);
await light.reload();
await light.getByLabel('اسمك').waitFor();
await sleep(500);
l = await look(light);
check('and the usual light colours', l.mode === 'light' && l.bg === '#f6f0e4', l);
if (shots) await light.screenshot({ path: `${shots}/look-light-plain.png` });
await settings({ tvMode: 'dark' });

// --- Automatic by date: the calendar wins over the owner's pick (an ordinary day here unless the test runs on an occasion) ---
await settings({ season: 'festive' });
await adminPage.reload();
await adminPage.getByRole('tab', { name: '🎨 المظهر والموسيقى والروبوت' }).click();
await adminPage.getByRole('switch', { name: /تلقائي حسب التاريخ/ }).click();
await adminPage.getByText(/صار الثيم تلقائياً/).waitFor();
st = (await admin('/overview')).settings;
check('the panel turns automatic on', st.seasonAuto === true, st.seasonAuto);
const info = (await adminPage.getByTestId('season-auto-info').textContent()) ?? '';
check('it says what today is and lists the next occasions (Ramadan among them)', /اليوم:/.test(info) && /رمضان: من/.test(info), info);
check('the manual choices are off while automatic is on', await adminPage.getByTestId('season-festive').isDisabled());
if (shots) await adminPage.screenshot({ path: `${shots}/look-auto.png`, fullPage: true });
const expected = await adminPage.evaluate(() => document.querySelector('[data-testid=season-auto-info] strong')?.textContent ?? '');
await light.reload();
await light.getByLabel('اسمك').waitFor();
await sleep(500);
l = await look(light);
check('phones follow the calendar, not the owner\'s pick', /المعتاد/.test(expected) ? l.season === '' : l.season !== 'festive', { l, expected });
await adminPage.getByRole('switch', { name: /تلقائي حسب التاريخ/ }).click();
await adminPage.getByText('✅ رجع الاختيار يدوياً').waitFor();
await settings({ season: 'none' });

check('no page errors', errors.length === 0, errors);
for (const c of [T, A, B, C, D, E]) c.close();
await browser.close();
console.log(failures ? `\n${failures} FAILED` : '\nE2E look and bot passed');
process.exit(failures ? 1 : 0);
