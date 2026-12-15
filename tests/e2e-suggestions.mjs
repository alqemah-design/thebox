// The owner turns the item suggestions off (few things: the suggestions give the list away), and
// the «guess a box» / «pass the turn» buttons a player sees right under their question. Against a fresh `wrangler dev --local`
// with --var ADMIN_PASSWORD:test-pass --var ROOMS_PER_IP:10000.
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { Client, sleep, URL_BASE } from './probes/wsclient.mjs';

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ' — ' + JSON.stringify(detail).slice(0, 300) : ''}`); };
const { token } = await (await fetch(`${URL_BASE}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'test-pass' }) })).json();
const settings = (body) => fetch(`${URL_BASE}/api/admin/settings`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }).then((r) => r.json());

const browser = await chromium.launch();
const errors = [];
const phone = async () => {
  const page = await (await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' })).newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  return page;
};
const shot = async (page, name) => { if (process.env.E2E_SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png` }); } };

// --- 1. The panel: two switches under «المؤقتات والاقتراحات» ---
const adm = await phone();
await adm.goto(`${URL_BASE}/admin`);
await adm.getByLabel('كلمة المرور').fill('test-pass');
await adm.getByRole('button', { name: 'دخول' }).click();
await adm.getByRole('tab', { name: 'المؤقتات والاقتراحات' }).click();
await adm.getByText('الاقتراحات عند الإخفاء').click();
await adm.getByText('✅ تم الحفظ').waitFor();
await adm.getByText('الاقتراحات عند التخمين').click();
await sleep(500);
const saved = (await (await fetch(`${URL_BASE}/api/admin/overview`, { headers: { Authorization: `Bearer ${token}` } })).json()).settings;
check('the owner turns both suggestion switches off', saved.hideSuggestions === false && saved.guessSuggestions === false, saved);
await shot(adm, 'suggest-admin');
await settings({ cardsEnabled: false });
await sleep(3500); // settings are cached for 3 s

// --- 2. Hiding without suggestions: only the exact name ---
const A = new Client();
let sa = null;
A.on('state:update', (x) => (sa = x));
const { code } = await A.call('room:create', { name: 'أحمد', avatar: 'box01' });
const page = await phone();
await page.goto(`${URL_BASE}/?room=${code}`);
await page.getByLabel('اسمك').fill('بدر');
await page.getByRole('button', { name: 'دخول' }).click();
await page.getByText('غرفة الانتظار').waitFor();
await A.call('game:start');
await page.getByText('خبّئ شيئاً في صندوقك').waitFor();
const input = page.getByLabel('مثلاً: ملعقة، سيارة، قطة…');
await input.fill('جسر');
await page.getByText('لم نجده بهذا الاسم').waitFor();
check('a near name gets no «did you mean» list', (await page.locator('.picker .choice').count()) === 0);
check('no browse list and no 🔥 ideas', (await page.getByRole('button', { name: /تصفح كل الأصناف/ }).count()) === 0 && (await page.locator('.hard-ideas').count()) === 0);
await shot(page, 'suggest-hide-off');
await input.fill('ملعقه');
await page.getByRole('button', { name: /ملعقة.*خبّئه/ }).click();
await A.call('item:hide', { itemId: 'cat' });
await page.getByText('الدور 1').waitFor();
check('the exact name is still accepted', sa.players.find((p) => p.name === 'بدر').hasHidden);

// --- 3. A's turn, then B's: after the question, the pass bar ---
await A.call('question:confirm', { questionId: 'q_metal', typed: '' });
await A.call('guess:skip');
await page.getByLabel('سؤالك').fill('هل هو حيوان');
await page.getByRole('button', { name: 'اسأل' }).click();
await page.getByRole('button', { name: /هل هو حيوان؟/ }).first().click();
await page.getByTestId('reading').waitFor();
check('right after the answers: the reading pause, without the guess/pass buttons', (await page.getByRole('group', { name: 'ماذا تفعل الآن؟' }).count()) === 0);
await shot(page, 'turn-reading');
const actions = page.getByRole('group', { name: 'ماذا تفعل الآن؟' });
await actions.waitFor();
check('after the pause, the reading notice is gone', (await page.getByTestId('reading').count()) === 0);
const box = await actions.boundingBox();
const viewport = page.viewportSize();
check('after the question, «guess» and «pass» are right there at the top (no scrolling)', box && box.y >= 0 && box.y + box.height <= viewport.height, { box, viewport });
check('both buttons are there', (await actions.getByRole('button', { name: '🎯 خمّن صندوق' }).count()) === 1 && (await actions.getByRole('button', { name: '⏭️ مرّر الدور' }).count()) === 1);
await shot(page, 'turn-actions');

// «Guess a box»: only one box left, so it is picked straight away; then type (no suggestions).
await actions.getByRole('button', { name: '🎯 خمّن صندوق' }).click();
check('one box to guess: picked straight away', (await page.getByRole('group', { name: 'أي صندوق تخمّن؟' }).count()) === 0 && /أحمد/.test(await page.getByTestId('guess-target').textContent()));
await page.getByText('ماذا يوجد في صندوق').waitFor();
await page.getByLabel('اكتب تخمينك…').fill('جسر');
await page.getByText('لم نجده بهذا الاسم').waitFor();
check('guessing: no «did you mean» list', (await page.locator('.picker .choice').count()) === 0);
await shot(page, 'turn-guess');
await page.getByRole('button', { name: '⏭️ مرّر الدور' }).click();
await sleep(600);
check('pressing «pass» passes the turn', sa.phase === 'asking' && sa.players[sa.turnIndex].name === 'أحمد', { phase: sa.phase });
check('the buttons are gone when it is not your turn', (await page.getByRole('group', { name: 'ماذا تفعل الآن؟' }).count()) === 0);

// --- 4. Suggestions back on: the list shows again ---
await settings({ hideSuggestions: true, guessSuggestions: true, cardsEnabled: true });
await sleep(3500);
await A.call('room:reset');
await A.call('game:start');
await page.getByText('خبّئ شيئاً في صندوقك').waitFor();
await page.getByLabel('مثلاً: ملعقة، سيارة، قطة…').fill('جسر');
await page.getByText('هل تقصد أحد هذه؟').waitFor();
check('with suggestions on, the «did you mean» list is back', (await page.locator('.picker .choice').count()) > 0);

check('no page errors', errors.length === 0, errors);
await browser.close();
A.close();
console.log(failures ? `E2E suggestions: ${failures} failed` : 'E2E suggestions passed');
process.exit(failures ? 1 : 0);
