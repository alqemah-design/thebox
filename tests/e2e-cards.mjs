// Power cards end to end, against wrangler dev with ADMIN_PASSWORD=test-pass on a fresh database.
// A (socket) hosts, B plays in a phone browser, C (socket) plays; a TV page watches the room.
// Each round the admin leaves one card in the deck so everyone draws a known card.
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const CARD_IDS = ['shield', 'silence', 'secret', 'hint', 'lock', 'extra', 'safe'];
import { Client, sleep, URL_BASE } from './probes/wsclient.mjs';

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ' — ' + JSON.stringify(detail) : ''}`); };
const admin = async (path, { method = 'GET', body } = {}) => {
  const res = await fetch(`${URL_BASE}/api/admin${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  return res.json();
};
const { token } = await (await fetch(`${URL_BASE}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'test-pass' }) })).json();
const onlyCard = (card) => admin('/settings', { method: 'PUT', body: { disabledCards: CARD_IDS.filter((c) => c !== card) } });

const A = new Client();
const C = new Client();
let sa = null; let sc = null;
A.on('state:update', (x) => (sa = x));
C.on('state:update', (x) => (sc = x));
const made = await A.call('room:create', { name: 'أحمد', avatar: 'box01' });
const code = made.code;

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const shot = async (name) => { if (process.env.E2E_SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png` }); } };
const wide = async (where) => {
  const w = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(`${where} fits the phone`, w <= 1, w);
};

await page.goto(`${URL_BASE}/?room=${code}`);
await page.getByLabel('اسمك').fill('بدر');
await page.getByRole('button', { name: 'دخول' }).click();
await page.getByText('غرفة الانتظار').waitFor();
await C.call('room:join', { code, name: 'سلمى', avatar: 'box03' });

// --- Lobby: cards on by default; the host can turn them off ---
await page.getByText('كروت المساعدة').waitFor();
check('lobby shows the cards on', await page.getByText('كل لاعب يسحب كرتاً سرياً').isVisible());
await A.call('room:cards', { on: false });
await page.getByText('الجولة بدون كروت').waitFor();
check('host turned the cards off', true);
await A.call('room:cards', { on: true });
await page.getByText('كل لاعب يسحب كرتاً سرياً').waitFor();
// The host's switch is a small switch: the base text-field style once made it full width and
// squeezed the text to one word a line.
{
  const hostCtx = await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' });
  const host = await hostCtx.newPage();
  await host.goto(URL_BASE);
  await host.getByRole('button', { name: /أنشئ|ابدأ|العب/ }).first().click().catch(() => {});
  await host.getByLabel('اسمك').fill('مضيف');
  await host.getByRole('button', { name: /إنشاء|أنشئ/ }).first().click();
  await host.locator('.cards-toggle input').waitFor();
  const text = await host.locator('.cards-toggle-text').boundingBox();
  const sw = await host.locator('.cards-toggle input').boundingBox();
  check('the host\'s cards switch is small and the text has room', sw.width <= 60 && text.width >= 180, { text: text.width, switch: sw.width });
  await hostCtx.close();
}
check('only the host may switch', !(await C.call('room:cards', { on: false })).ok);
await shot('cards-lobby');

// --- Round 0: all 7 cards lie face down; B picks first and sees them all turn over ---
await admin('/settings', { method: 'PUT', body: { disabledCards: [] } });
await sleep(3500); // settings are cached for 3 s
check('round with all cards started', (await A.call('game:start')).ok);
await page.getByLabel('مثلاً: ملعقة، سيارة، قطة…').fill('مسطرة');
await page.getByRole('button', { name: /مسطرة.*خبّئه/ }).first().click();
await page.getByText('اختر كرتاً من 7 كروت مقلوبة').waitFor();
check('7 face-down cards (🍀 «حظ أوفر» is no longer dealt)', (await page.locator('.card-slot').count()) === 7);
await shot('cards-deck');
await page.getByTestId('card-slot-5').click();
await page.getByTestId('my-card').waitFor();
await page.waitForTimeout(1200); // the others turn over too
const faces = await page.locator('.card-slot img').evaluateAll((imgs) => imgs.map((i) => i.alt));
const TITLES = ['احجب صندوقي', 'اسكت لاعباً', 'سؤال سري', 'تلميح', 'اقفل صندوقي', 'سؤال إضافي', 'تخمين آمن'];
check('all 7 cards turn over, each once', faces.length === 7 && new Set(faces).size === 7 && faces.every((f) => TITLES.includes(f)), faces);
await shot('cards-deck-turned');
await A.call('item:hide', { itemId: 'cat' });
await C.call('item:hide', { itemId: 'spoon' });
await A.call('card:draw');
await C.call('card:draw');
await page.getByText('الكل جاهز، تبدأ الجولة').waitFor();
await page.getByText('الدور 1').waitFor();
check('the round starts after the short pause', true);
A.call('room:reset');
await page.getByText('غرفة الانتظار').waitFor();

/** Start a round where everyone draws `card`; B hides and draws in the browser. */
async function round(card, item) {
  await onlyCard(card);
  await sleep(3500); // settings are cached for 3 s
  check(`round with ${card} started`, (await A.call('game:start')).ok);
  await A.call('item:hide', { itemId: 'cat' });
  await C.call('item:hide', { itemId: 'spoon' });
  await A.call('card:draw');
  await C.call('card:draw');
  await page.getByLabel('مثلاً: ملعقة، سيارة، قطة…').fill(item);
  await page.getByRole('button', { name: new RegExp(`${item}.*خبّئه`) }).first().click();
  await page.getByTestId('card-slot-0').click(); // one card left in the deck: one face-down card
  // B drew last, so the round starts at once and shows B's card in full during the first turn.
  await page.getByText('الدور 1').waitFor();
  await page.getByTestId('my-card').first().waitFor();
}

const pass = async (client, q) => { await client.call('question:confirm', { questionId: q, typed: '' }); await client.call('guess:skip'); };

// --- Round 1: 🔍 secret question, from the browser ---
await round('secret', 'سيارة');
check('B drew the secret card', (await page.getByTestId('my-card').first().getByRole('img', { name: 'سؤال سري' }).count()) === 1);
check('others cannot see B\'s card', sa.players.find((p) => p.name === 'بدر').card === null && sa.players.find((p) => p.name === 'بدر').hasCard === true);
await page.getByText('🃏 كرتك لهذه الجولة').waitFor(); // shown while it is A's turn
await pass(A, 'q_living');
await page.getByTestId('card-use').click();
await page.getByTestId('target-أحمد').click();
await page.getByLabel('سؤالك السري').fill('هل هو حيوان');
await page.getByRole('button', { name: 'ابحث' }).click();
await shot('cards-secret-sheet');
await page.getByRole('button', { name: /🔍 هل هو حيوان/ }).first().click();
await page.getByTestId('card-secrets').getByText('✅ نعم').waitFor();
check('the secret answer shows to B only', (sc.cardSecrets ?? []).length === 0 && (sa.cardSecrets ?? []).length === 0);
check('everyone sees the card was used', sc.cardLog.at(-1)?.card === 'secret' && sc.cardLog.at(-1)?.targetId === sa.you);
await page.getByTestId('card-banner').getByText('سؤال سري من بدر عن صندوق أحمد').waitFor();
check('the card button is gone after use', (await page.getByTestId('card-use').count()) === 0);

// The TV shows the announcement, never the secret.
const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
await tv.goto(`${URL_BASE}/tv?room=${code}`);
await tv.getByTestId('card-banner').getByText('سؤال سري من').waitFor();
check('TV shows the card announcement without the answer', !(await tv.locator('.card-banner').textContent()).includes('نعم') && (await tv.getByTestId('card-secrets').count()) === 0);
await wide('game with a secret');
await shot('cards-secret-done');
await tv.close();
A.call('room:reset');
await page.getByText('غرفة الانتظار').waitFor();

// --- Round 2: 🙈 A hides their box; B sees 🙈 on it ---
await round('shield', 'قلم');
check('A uses the shield', (await A.call('card:use', {})).ok);
await pass(A, 'q_living'); // A's own question is not hidden
await page.getByLabel('سؤالك').fill('هل يؤكل');
await page.getByRole('button', { name: 'اسأل' }).click();
await page.getByRole('button', { name: /نعم/ }).first().click();
const boxA = page.getByTestId('box-أحمد');
await boxA.locator('.answer-bubble.masked').waitFor();
check('A\'s answer is hidden on B\'s phone', (await boxA.locator('.answer-bubble').textContent()).includes('محجوب'));
check('A\'s box shows the shield', (await boxA.getByText('🙈 محجوب (1)').count()) === 1);
check('the real answer is not sent to B', sa.asked.at(-1).answers[sa.you] !== undefined && sc.asked.at(-1).answers[sa.you] === 'masked');
await shot('cards-shield');
await page.getByRole('button', { name: '⏭️ مرّر الدور' }).click();
A.call('room:reset');
await page.getByText('غرفة الانتظار').waitFor();

// --- Round 3: 🔒 A locks their box; B cannot guess it ---
await round('lock', 'مفتاح');
check('A locks', (await A.call('card:use', {})).ok);
await pass(A, 'q_living');
await page.getByTestId('box-أحمد').getByText('🔒 مقفل').waitFor();
await page.getByLabel('سؤالك').fill('هل هو معدن');
await page.getByRole('button', { name: 'اسأل' }).click();
await page.getByRole('button', { name: /نعم/ }).first().click();
await page.getByRole('group', { name: 'ماذا تفعل الآن؟' }).waitFor(); // after the reading pause
await page.getByTestId('box-أحمد').click();
await page.getByText('🔒 مقفل: لا أحد يستطيع تخمينه').waitFor();
check('no guess button on a locked box', (await page.locator('section[aria-label="صندوق أحمد"]').getByRole('button', { name: '🎯 خمّن هذا الصندوق' }).count()) === 0);
check('other boxes can still be guessed', (await page.locator('section[aria-label="صندوق سلمى"]').getByRole('button', { name: '🎯 خمّن هذا الصندوق' }).count()) === 1);
await shot('cards-lock');
await page.goBack();
check('no page errors', errors.length === 0, errors);

// --- Admin: the cards tab and the usage numbers ---
const adminPage = await ctx.newPage();
await adminPage.goto(`${URL_BASE}/admin`);
await adminPage.getByLabel('كلمة المرور').fill('test-pass');
await adminPage.getByRole('button', { name: 'دخول' }).click();
await adminPage.getByRole('tab', { name: 'الكروت' }).click();
await adminPage.getByRole('radio', { name: /للمشتركين فقط/ }).click();
await adminPage.getByRole('switch', { name: 'سؤال سري' }).check();
await adminPage.getByRole('button', { name: 'حفظ الكروت' }).click();
await adminPage.getByText('✅ تم الحفظ').waitFor();
const st = (await admin('/overview')).settings;
check('admin saved: subscribers only, secret card back in the deck', st.cardsPaidOnly === true && !st.disabledCards.includes('secret'), st);
await adminPage.getByText('استُخدم مرة واحدة في آخر 30 يوماً').first().waitFor();
const w = await adminPage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
check('cards tab fits the phone', w <= 1, w);
if (process.env.E2E_SHOTS) await adminPage.screenshot({ path: `${process.env.E2E_SHOTS}/cards-admin.png`, fullPage: true });
await adminPage.getByRole('tab', { name: 'الإحصائيات' }).click();
await adminPage.getByText('🔍 سؤال سري').waitFor();
check('statistics list the cards used', true);
// Open game (no accounts): «subscribers only» has no effect yet, so cards stay available.
await admin('/settings', { method: 'PUT', body: { cardsPaidOnly: false, disabledCards: [] } });

await browser.close();
A.close(); C.close();
console.log(failures ? `E2E cards: ${failures} failed` : 'E2E cards passed');
process.exit(failures ? 1 : 0);
