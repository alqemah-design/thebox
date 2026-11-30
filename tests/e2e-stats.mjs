// Statistics and the questions the game did not understand, against wrangler dev with
// ADMIN_PASSWORD=test-pass on a fresh database: visits, a played room, the admin API and pages.
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { Client, sleep, URL_BASE } from './probes/wsclient.mjs';

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ' — ' + JSON.stringify(detail) : ''}`); };
const api = async (path, { method = 'GET', body, token } = {}) => {
  const res = await fetch(`${URL_BASE}/api/admin${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, ...(await res.json()) };
};
const { token } = await api('/login', { method: 'POST', body: { password: 'test-pass' } });
check('admin login', !!token);

const before = await api('/stats?days=1', { token });
check('stats answer on an empty database', before.ok && before.totals.roomsPlayed === 0 && Array.isArray(before.rooms));

// --- Visits ---
const visit = (first) => fetch(`${URL_BASE}/api/visit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ first }) });
check('visit beacon answers 204', (await visit(true)).status === 204);
await visit(false);
await sleep(300);
let today = await api('/stats?days=1', { token });
check('visits counted (one new)', today.totals.visitors === before.totals.visitors + 2 && today.totals.newVisitors === before.totals.newVisitors + 1, today.totals);

// --- A room: 3 players, one round with an unknown question ---
const players = [new Client(), new Client(), new Client()];
const states = players.map(() => null);
players.forEach((c, i) => c.on('state:update', (s) => (states[i] = s)));
const made = await players[0].call('room:create', { name: 'أحمد', avatar: 'box01' });
check('room created', made.ok, made);
const code = made.code;
await players[1].call('room:join', { code, name: 'سارة', avatar: 'box02' });
await players[2].call('room:join', { code, name: 'خالد', avatar: 'box03' });
check('round started', (await players[0].call('game:start')).ok);
for (const [i, item] of ['cat', 'car', 'spoon'].entries()) {
  await players[i].call('item:hide', { itemId: item });
  await players[i].call('card:draw'); // power cards are on by default
}
await sleep(3200); // the round starts 2.5 s after the last card is drawn
const askerIdx = states.findIndex((s) => s?.phase === 'asking' && s.players[s.turnIndex]?.id === s.you);
check('a player has the turn', askerIdx >= 0, states.map((s) => s?.phase));
const asker = players[askerIdx];

const NONSENSE = 'هل يستطيع الغناء في الفضاء الخارجي';
const m = await asker.call('question:match', { text: NONSENSE });
check('an unknown question is not understood', m.ok && !m.understood, m);
await sleep(300);
let un = await api('/unmatched?status=new', { token });
const row = un.rows?.find((r) => r.typed === NONSENSE);
check('it is on the review list', !!row && row.count === 1 && un.counts.new >= 1, un);
// Asked again (another spelling): same row, counted twice.
await asker.call('question:match', { text: 'هل يستطيع الغناءَ في الفضاء الخارجي؟' });
// The player then picks a question anyway, from the ideas.
const pickedId = 'q_sound';
check('question asked', (await asker.call('question:confirm', { questionId: pickedId, typed: 'هل يستطيع الغناءَ في الفضاء الخارجي؟' })).ok);
await sleep(300);
un = await api('/unmatched?status=new', { token });
const row2 = un.rows.find((r) => r.norm === row.norm);
check('grouped by spelling and the pick noted', row2?.count === 2 && row2?.pickedId === pickedId, row2);

// Back to the lobby: the round's time counts.
await sleep(1200);
check('host stops the round', (await players[0].call('room:reset')).ok);
await sleep(500);
today = await api('/stats?days=1', { token });
const t = today.totals;
check('room, players, round, question and time counted',
  t.roomsCreated === before.totals.roomsCreated + 1 && t.roomsPlayed === before.totals.roomsPlayed + 1 && t.games === 1 && t.players === 3
  && t.questions === 1 && t.playMs >= 1000 && t.avgPlayers === 3 && t.biggestRoom === 3, t);
const roomRow = today.rooms.find((r) => r.code === code);
check('the room is in the latest rooms', roomRow && roomRow.players === 3 && roomRow.games === 1 && roomRow.endedAt === null, roomRow);
check('per-day row', today.daily.length === 1 && today.daily[0].roomsPlayed >= 1, today.daily);

// --- Review list: add as a wording, then the game understands it ---
const added = await api('/content/variant', { method: 'POST', token, body: { questionId: pickedId, text: NONSENSE } });
check('added as a wording', added.ok, added);
un = await api('/unmatched?status=new', { token });
check('off the review list once added', !un.rows.some((r) => r.norm === row.norm) && un.counts.added === 1, un.counts);
await sleep(1500); // content reaches the room
check('round restarted', (await players[0].call('game:start')).ok);
for (const [i, item] of ['dog', 'cup', 'pen'].entries()) {
  await players[i].call('item:hide', { itemId: item });
  await players[i].call('card:draw');
}
await sleep(3200);
const asker2 = players[states.findIndex((s) => s?.phase === 'asking' && s.players[s.turnIndex]?.id === s.you)];
const m2 = await asker2.call('question:match', { text: NONSENSE });
check('the game now understands it', m2.ok && m2.understood && m2.candidates[0].id === pickedId, m2);

// Dismiss and restore.
await asker2.call('question:match', { text: 'كلام غير مفهوم ابدا زززز' });
await sleep(300);
un = await api('/unmatched?status=new', { token });
const junk = un.rows.find((r) => r.typed === 'كلام غير مفهوم ابدا زززز');
check('second unknown question listed', !!junk);
check('dismissed', (await api('/unmatched/status', { method: 'POST', token, body: { norm: junk.norm, status: 'dismissed' } })).ok);
un = await api('/unmatched?status=dismissed', { token });
check('on the dismissed list', un.rows.some((r) => r.norm === junk.norm) && un.counts.dismissed === 1);
check('bad status refused', (await api('/unmatched/status', { method: 'POST', token, body: { norm: junk.norm, status: 'gone' } })).status === 400);
check('needs the admin token', (await api('/stats?days=1')).status === 401 && (await api('/unmatched')).status === 401);

// --- Admin pages on a phone ---
const browser = await chromium.launch();
const page = await (await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${URL_BASE}/admin`);
await page.getByLabel('كلمة المرور').fill('test-pass');
await page.getByRole('button', { name: 'دخول' }).click();
await page.getByRole('tab', { name: 'الإحصائيات' }).click();
await page.getByText('رومات لُعبت').first().waitFor();
await page.getByRole('tab', { name: 'اليوم' }).click();
await page.locator('[data-testid="stats-rooms"]').getByText(code).waitFor();
const tile = await page.locator('.stat-tile', { hasText: 'متوسط اللاعبين في الروم' }).locator('.stat-value').textContent();
check('statistics page shows the average players', tile?.trim() === '3', tile);
const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
check('statistics page fits the phone', wide <= 1, wide);
if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/stats.png`, fullPage: true });

// The review list: restore the dismissed one, then add it as a wording from the page.
await page.getByRole('tab', { name: 'سجل الأسئلة' }).click();
await page.getByRole('tab', { name: /متجاهلة/ }).click();
await page.getByRole('button', { name: 'إرجاع للمراجعة' }).click();
await page.getByRole('tab', { name: /للمراجعة/ }).click();
const item = page.locator('.unmatched-item', { hasText: 'كلام غير مفهوم ابدا زززز' });
await item.waitFor();
await item.getByRole('combobox').selectOption('q_sound');
if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/unmatched-item.png` });
await item.getByRole('button', { name: 'أضف كصياغة' }).click();
await page.getByText('أُضيفت «كلام غير مفهوم ابدا زززز»').waitFor();
check('added from the page', (await api('/unmatched?status=added', { token })).rows.some((r) => r.norm === junk.norm));
const wide2 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
check('question log page fits the phone', wide2 <= 1, wide2);
if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/unmatched.png`, fullPage: true });
check('no page errors', errors.length === 0, errors);
await browser.close();

// The room closes: its end time is recorded.
const close = await api('/rooms/close', { method: 'POST', token, body: { code } });
await sleep(500);
const after = await api('/stats?days=1', { token });
const closed = after.rooms.find((r) => r.code === code);
check('closing the room records its end and both rounds', close.ok && closed?.endedAt > 0 && closed.games === 2, closed);

players.forEach((c) => c.close());
console.log(failures ? `E2E stats: ${failures} failed` : 'E2E stats passed');
process.exit(failures ? 1 : 0);
