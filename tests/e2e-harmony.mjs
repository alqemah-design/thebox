// «🤝 صناديق التناغم» end to end, against wrangler dev with ADMIN_PASSWORD=test-pass on a fresh
// database: the owner sets the seconds and the categories in the panel; a host in a browser picks
// the mode, 5 boxes and a category of their own; two more players over the network; boxes close as
// soon as everyone sent (or when the time runs out); the reveal, a merge by the host, the results,
// the TV all along, a new round; then the owner turns it off.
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
  while (Date.now() < end) { if (await fn()) return true; await sleep(150); }
  console.log(`  (waited ${ms / 1000}s for ${what})`);
  return false;
};

await settings({ harmonyEnabled: true, harmonyPaidOnly: false, harmonySeconds: 30, harmonyCategories: null, botEnabled: true });

const browser = await chromium.launch();
const errors = [];
const shots = process.env.E2E_SHOTS;
const phone = async () => {
  const p = await (await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' })).newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  return p;
};

// --- The panel: 15 seconds a box, and the owner's categories ---
const adminPage = await phone();
await adminPage.goto(`${URL_BASE}/admin`);
await adminPage.getByLabel('كلمة المرور').fill('test-pass');
await adminPage.getByRole('button', { name: /دخول/ }).click();
await adminPage.getByRole('tab', { name: '🤝 التناغم' }).click();
await adminPage.getByTestId('harmony-seconds').fill('15');
await adminPage.getByRole('button', { name: 'حفظ', exact: true }).click();
await adminPage.getByText(/يبقى مفتوحاً 15 ثانية/).waitFor();
const mine = ['أكلة شعبية', 'لاعب كرة', 'مدينة', 'لون', 'حيوان', 'فاكهة', 'مشروب', 'ماركة', 'مسلسل', 'دولة', 'رياضة', 'تطبيق'];
await adminPage.getByTestId('harmony-categories').fill(mine.slice(0, 9).join('\n'));
check('fewer than 10 categories cannot be saved', await adminPage.getByTestId('harmony-save-categories').isDisabled());
await adminPage.getByTestId('harmony-categories').fill([...mine, 'لون'].join('\n'));
await adminPage.getByTestId('harmony-save-categories').click();
await adminPage.getByText('✅ حُفظت 12 فئة').waitFor();
let st = (await admin('/overview')).settings;
check('the panel saves the seconds and the list (without repeats)', st.harmonySeconds === 15 && st.harmonyCategories?.length === 12, { s: st.harmonySeconds, c: st.harmonyCategories });
check('seconds outside 15–45 are refused', !(await settings({ harmonySeconds: 60 })).ok);
if (shots) await adminPage.screenshot({ path: `${shots}/harmony-admin.png`, fullPage: true });

// --- The host picks «صناديق التناغم» ---
const host = await phone();
await host.goto(`${URL_BASE}/`);
await host.getByLabel('اسمك').fill('سارة');
await host.getByRole('button', { name: /إنشاء|أنشئ/ }).first().click();
await host.getByText('غرفة الانتظار').waitFor();
const code = (await host.getByTestId('room-code').textContent()).trim();
await host.getByTestId('add-bot').click();
await host.getByTestId('bot-player').waitFor();
await host.getByTestId('mode-harmony').click();
await host.getByTestId('harmony-setup').waitFor();
check('the computer player leaves, and cannot be added', (await host.getByTestId('bot-player').count()) === 0 && (await host.getByTestId('add-bot').count()) === 0);
check('no section cards in harmony', (await host.getByTestId('section-general').count()) === 0);
let cats = await host.getByTestId('harmony-cats').locator('li').allTextContents();
check('10 boxes by default, from the owner\'s list', cats.length === 10 && cats.every((c) => mine.some((m) => c.includes(m))), cats);
await host.getByTestId('harmony-count-5').click();
await until('5 boxes', async () => (await host.getByTestId('harmony-cats').locator('li').count()) === 5);
check('the host picks 5 boxes', (await host.getByTestId('harmony-cats').locator('li').count()) === 5);
// The host writes a category of their own in the first box.
await host.getByTestId('harmony-cats').locator('button.harmony-cat').first().click();
await host.getByLabel('فئة الصندوق 1').fill('وجبة');
await host.getByRole('button', { name: 'حفظ' }).click();
await host.getByTestId('harmony-cats').getByText('وجبة').waitFor();

const mk = () => { const c = new Client(); c.state = null; c.on('state:update', (x) => (c.state = x)); return c; };
const B = mk(), C = mk();
await B.call('room:join', { code, name: 'بدر', avatar: 'box02' });
await C.call('room:join', { code, name: 'جود', avatar: 'box03' });
await until('3 players', () => B.state?.players.length === 3);
check('the others see the mode and the boxes', B.state.mode === 'harmony' && B.state.harmony?.categories[0] === 'وجبة' && B.state.harmony.categories.length === 5, B.state.harmony);
check('only the host changes the boxes', !(await B.call('harmony:count', { count: 7 })).ok && !(await B.call('harmony:shuffle')).ok);

// --- The TV ---
const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'ar' })).newPage();
tv.on('pageerror', (e) => errors.push(e.message));
await tv.goto(`${URL_BASE}/tv?room=${code}`);
await tv.getByText(/صناديق التناغم · 5 صناديق/).waitFor();
check('the TV lobby lists the boxes', await tv.getByText('وجبة').count() > 0);
if (shots) await host.screenshot({ path: `${shots}/harmony-lobby.png`, fullPage: true });

// --- Writing ---
await host.getByRole('button', { name: /ابدأ/ }).click();
await host.getByTestId('harmony-input').waitFor();
check('box 1 shows its category', (await host.getByTestId('harmony-category').textContent()) === 'وجبة');
check('a way out of the round while writing', await host.getByTestId('harmony-leave').isVisible());
await host.getByTestId('harmony-input').fill('الكبسة');
await host.getByTestId('harmony-send').click();
await host.getByTestId('harmony-sent').waitFor();
check('the others cannot see what the host wrote', B.state.harmony.answers[B.state.hostId][0] === null && B.state.harmony.sent.includes(B.state.hostId), B.state.harmony);
if (shots) await host.screenshot({ path: `${shots}/harmony-writing.png`, fullPage: true });
await B.call('harmony:write', { text: 'كبسه' });
const t0 = Date.now();
await C.call('harmony:write', { text: 'برجر' });
await until('box 2', () => B.state.harmony.box === 1);
check('everyone sent: the next box opens at once', B.state.harmony.box === 1 && Date.now() - t0 < 3000, Date.now() - t0);
await host.getByTestId('harmony-input').waitFor();
check('a new empty box on the host\'s phone', (await host.getByTestId('harmony-input').inputValue()) === '');
// Box 2: جود does not write; the box closes after 15 seconds.
await host.getByTestId('harmony-input').fill('أحمر');
await host.getByTestId('harmony-send').click();
await B.call('harmony:write', { text: 'أزرق' });
check('changing an answer before the box closes', (await B.call('harmony:write', { text: 'أحمر' })).ok);
if (shots) await tv.screenshot({ path: `${shots}/harmony-tv-writing.png` });
await until('box 3 after the time', () => B.state.harmony.box === 2, 25_000);
check('the time runs out: the next box opens', B.state.harmony.box === 2);
for (let box = 2; box < 5; box++) {
  await until(`box ${box + 1}`, () => B.state.harmony.box === box && B.state.phase === 'writing');
  await until(`box ${box + 1} on the host's phone`, async () => (await host.getByTestId('harmony-category').textContent()) === B.state.harmony.categories[box]);
  await host.getByTestId('harmony-input').fill(box === 2 ? 'ميسي' : `شيء ${box}`);
  await host.getByTestId('harmony-send').click();
  await B.call('harmony:write', { text: box === 2 ? 'ليونيل ميسي' : `شيء ${box}` });
  await C.call('harmony:write', { text: box === 2 ? 'رونالدو' : `أمر ${box}` });
}

// --- The reveal ---
await until('reveal', () => B.state.phase === 'revealing');
await host.getByTestId('harmony-groups').waitFor();
check('box 1 opens: الكبسة = كبسه', await host.getByTestId('harmony-match').count() === 1 && await host.getByTestId('harmony-match').getByText('كبسه').count() === 1);
check('the others now see box 1, not box 2', B.state.harmony.answers[C.state.you][0] === 'برجر' && B.state.harmony.answers[C.state.you][1] === null);
check('only the host moves on', !(await B.call('harmony:next')).ok);
check('a way out of the round while the boxes open', await host.getByTestId('harmony-leave').isVisible());
{
  // «الصندوق التالي» is never under anything: the point in its middle hits the button itself.
  const next = host.getByTestId('harmony-next');
  await next.scrollIntoViewIfNeeded();
  const free = await next.evaluate((b) => { const r = b.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + 8, r.top + r.height / 2); return !!hit && (hit === b || b.contains(hit)); });
  check('nothing covers «الصندوق التالي»', free);
}
// The host joins برجر to the كبسة group (tap one, then the other).
await host.getByRole('button', { name: /جود.*برجر/ }).click();
await host.getByRole('button', { name: /سارة.*الكبسة/ }).click();
await until('merge', () => new Set(Object.values(B.state.harmony.keys[0])).size === 1);
check('the host merges two answers', new Set(Object.values(B.state.harmony.keys[0])).size === 1, B.state.harmony.keys[0]);
if (shots) await host.screenshot({ path: `${shots}/harmony-reveal.png`, fullPage: true });
if (shots) await tv.screenshot({ path: `${shots}/harmony-tv-reveal.png` });
for (let i = 0; i < 5; i++) {
  await host.getByTestId('harmony-next').click();
  await sleep(400);
}

// --- Results ---
await until('results', () => B.state.phase === 'finished');
await host.getByTestId('harmony-ranking').waitFor();
// Box 1: all 3 (2 each); box 2: سارة+بدر (1 each); box 3: ميسي (1 each); boxes 4–5: سارة+بدر (1 each).
const winner = (await host.getByTestId('winner').textContent()) ?? '';
check('سارة and بدر are the most in tune (6 points each)', winner.includes('سارة') && winner.includes('بدر'), winner);
const total = (name) => Object.values(B.state.series.totals).find((t) => t.name === name)?.points;
check('the series counts the harmony points: 6, 6 and 2', total('سارة') === 6 && total('بدر') === 6 && total('جود') === 2, B.state.series.totals);
check('the winners are both', B.state.winnerIds.length === 2 && !B.state.winnerIds.includes(C.state.you), B.state.winnerIds);
check('the titles show', await host.getByTestId('harmony-titles').getByText('التوأم').count() === 1);
await host.getByText('مين أكثر واحد يشبهك؟').waitFor();
check('who is most like you: بدر 100%', (await host.getByTestId('harmony-alike').locator('li').first().textContent()).includes('100%'));
if (shots) await host.screenshot({ path: `${shots}/harmony-results.png`, fullPage: true });
await tv.getByTestId('harmony-ranking').waitFor();
if (shots) await tv.screenshot({ path: `${shots}/harmony-tv-results.png` });

// --- A new round: the same mode, 5 new boxes ---
await host.getByRole('button', { name: 'جولة جديدة 🔁' }).click();
await host.getByTestId('harmony-setup').waitFor();
await until('lobby', () => B.state.phase === 'lobby');
check('a new round keeps harmony and 5 boxes', B.state.mode === 'harmony' && B.state.harmony.categories.length === 5 && B.state.harmony.answers && Object.keys(B.state.harmony.answers).length === 0, B.state.harmony);

// --- Two players: no winner or titles, their harmony with a line ---
await C.call('room:leave');
await until('2 players', () => B.state.players.length === 2);
await host.getByRole('button', { name: /ابدأ/ }).click();
for (let box = 0; box < 5; box++) {
  await until(`duo box ${box + 1}`, () => B.state.phase === 'writing' && B.state.harmony.box === box);
  await until(`duo box ${box + 1} on the host's phone`, async () => (await host.getByTestId('harmony-category').textContent()) === B.state.harmony.categories[box]);
  await host.getByTestId('harmony-input').fill(box < 2 ? `نفس ${box}` : `هذا ${box}`);
  await host.getByTestId('harmony-send').click();
  await B.call('harmony:write', { text: box < 2 ? `نفس ${box}` : `ذاك ${box}` });
}
await until('duo reveal', () => B.state.phase === 'revealing');
for (let i = 0; i < 5; i++) {
  await host.getByTestId('harmony-next').click();
  await sleep(400);
}
await until('duo results', () => B.state.phase === 'finished');
await host.getByTestId('harmony-duo').waitFor();
const duoHead = (await host.getByTestId('winner').textContent()) ?? '';
check('two players: their harmony, not «the most in tune» (2 of 5 = 40%)', duoHead.includes('40%') && !duoHead.includes('الأكثر تناغماً'), duoHead);
check('…with a line for that score', (await host.getByTestId('duo-line').textContent()).includes('تناغم لا بأس به'));
check('no titles, ranking or «who is like you» for a pair', (await host.getByTestId('harmony-titles').count()) === 0 && (await host.getByTestId('harmony-ranking').count()) === 0 && (await host.getByTestId('harmony-alike').count()) === 0);
check('the series card does not count «the most in tune» for a pair', (await host.getByText(/الأكثر تناغماً \d+ من/).count()) === 0);
await tv.getByTestId('harmony-duo').waitFor();
check('the TV shows the pair\'s harmony too', ((await tv.getByTestId('winner').textContent()) ?? '').includes('40%'));
if (shots) await host.screenshot({ path: `${shots}/harmony-duo.png`, fullPage: true });
if (shots) await tv.screenshot({ path: `${shots}/harmony-tv-duo.png` });
await host.getByRole('button', { name: 'جولة جديدة 🔁' }).click();
await until('lobby again', () => B.state.phase === 'lobby');

// --- The owner turns it off ---
await settings({ harmonyEnabled: false });
const D = mk();
await D.call('room:create', { name: 'د', avatar: 'box04' });
check('off: the mode is refused', await until('the switch to reach the room', async () => /غير متاحة/.test((await D.call('room:mode', { mode: 'harmony' })).error ?? ''), 30_000));
// The host's room was set to harmony before: once it reads the switch, starting goes back to the classic game.
let ready = false;
await until('the host\'s room to read the switch', async () => { ready = !ready; await B.call('player:ready', { ready }); await sleep(300); return B.state.perks?.harmonyAvailable === false; }, 30_000);
await host.getByRole('button', { name: /ابدأ/ }).click();
await host.getByText(/صناديق التناغم لم تعد متاحة/).waitFor({ timeout: 10_000 }).catch(() => {});
await until('classic', () => B.state.mode === 'classic', 5000);
check('the round that was set goes back to the classic game', B.state.mode === 'classic' && B.state.phase === 'lobby', { mode: B.state.mode, phase: B.state.phase });
check('and the card is gone from the lobby', (await host.getByTestId('mode-harmony').count()) === 0);
await settings({ harmonyEnabled: true, harmonySeconds: 30, harmonyCategories: null });

check('no page errors', errors.length === 0, errors);
for (const c of [B, C, D]) c.close();
await browser.close();
console.log(failures ? `\n${failures} FAILED` : '\nE2E harmony passed');
process.exit(failures ? 1 : 0);
