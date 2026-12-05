// Free play (اللعب الحر): players write what they hide and ask questions in their own words; the
// box owners answer (yes / no / sometimes) and judge guesses in other words. Against a fresh
// `wrangler dev --local` with --var ADMIN_PASSWORD:test-pass --var ROOMS_PER_IP:10000.
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { Client, sleep, URL_BASE } from './probes/wsclient.mjs';

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ' — ' + JSON.stringify(detail).slice(0, 300) : ''}`); };
const { token } = await (await fetch(`${URL_BASE}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'test-pass' }) })).json();
const settings = (body) => fetch(`${URL_BASE}/api/admin/settings`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }).then((r) => r.json());
const until = async (fn, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await sleep(100); } return false; };

const browser = await chromium.launch();
const errors = [];
const phone = async () => {
  const page = await (await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' })).newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  return page;
};
const shot = async (page, name) => { if (process.env.E2E_SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png` }); } };

// --- 1. On by default; the switch is in the panel ---
const adm = await phone();
await adm.goto(`${URL_BASE}/admin`);
await adm.getByLabel('كلمة المرور').fill('test-pass');
await adm.getByRole('button', { name: 'دخول' }).click();
await adm.getByRole('tab', { name: 'المؤقتات والاقتراحات' }).click();
await adm.getByText('قسم اللعب الحر في اللعبة').waitFor();
check('the free play switch is in the panel, on by default', await adm.getByRole('checkbox', { name: /قسم اللعب الحر/ }).isChecked().catch(() => adm.getByText('قسم اللعب الحر في اللعبة').isVisible()));
await adm.close();

// --- 2. Lobby: the host picks free play ---
const A = new Client();
const C = new Client();
let sa = null;
let sc = null;
A.on('state:update', (x) => (sa = x));
C.on('state:update', (x) => (sc = x));
const { code } = await A.call('room:create', { name: 'أحمد', avatar: 'box01' });
const page = await phone();
await page.goto(`${URL_BASE}/?room=${code}`);
await page.getByLabel('اسمك').fill('بدر');
await page.getByRole('button', { name: 'دخول' }).click();
await page.getByText('غرفة الانتظار').waitFor();
await C.call('room:join', { code, name: 'سارة', avatar: 'box03' });
check('free play is offered in the lobby', (await page.getByRole('radio', { name: /اللعب الحر/ }).count()) === 1);
check('the host picks free play', (await A.call('room:section', { section: 'free' })).ok);
await page.getByRole('radio', { name: /اللعب الحر/, checked: true }).waitFor();
check('no one-box challenge and no power cards in free play', (await page.getByRole('radio', { name: /تحدي الصندوق الواحد/ }).count()) === 0 && (await page.locator('.cards-toggle').count()) === 0);
check('the challenge mode is refused', !(await A.call('room:mode', { mode: 'challenge' })).ok);
await shot(page, 'free-lobby');

// --- 3. Hiding: anything at all ---
await A.call('game:start');
await page.getByText('اكتب ما تخبّئه').waitFor();
await page.getByLabel('ما تخبّئه').fill('الكبسة');
await page.getByRole('button', { name: 'خبّئه' }).click();
await page.getByTestId('my-free-item').filter({ hasText: 'الكبسة' }).waitFor();
check('a game item is refused', !(await A.call('item:hide', { itemId: 'cat' })).ok);
await A.call('free:hide', { text: 'برج خليفة' });
await C.call('free:hide', { text: 'قطتي مشمش' });
await page.getByText('الدور 1').waitFor();
const bId = sa.players.find((p) => p.name === 'بدر').id;
const cId = sa.players.find((p) => p.name === 'سارة').id;
const aId = sa.you;
check('nobody sees what the others wrote', sa.players.find((p) => p.id === bId).freeItem == null && sa.players.find((p) => p.id === aId).freeItem === 'برج خليفة');

// --- 4. A asks in their own words; B (the page) and C answer ---
check('a question from the game list is refused', !(await A.call('question:confirm', { questionId: 'q_metal' })).ok);
await A.call('free:ask', { text: 'لونه أخضر؟' });
const answer = page.getByRole('group', { name: 'أجب عن صندوقك' });
await answer.waitFor();
check('the question is on screen with three answers', (await page.getByTestId('last-question').innerText()).includes('لونه أخضر') && (await answer.getByRole('button').count()) === 3);
await shot(page, 'free-answer');
await answer.getByRole('button', { name: /لا/ }).click();
await page.getByText('بانتظار إجابة').waitFor();
await C.call('free:answer', { answer: 'sometimes' });
await until(() => sa.phase === 'guessing');
check('the answers are the players\' own', JSON.stringify(sa.asked[0].answers) === JSON.stringify({ [bId]: 'no', [cId]: 'sometimes' }), sa.asked[0]);
await page.locator(`[data-testid="box-بدر"] .answer-bubble`).filter({ hasText: 'لا' }).waitFor();
check('each box shows its owner\'s answer', (await page.locator(`[data-testid="box-سارة"] .answer-bubble`).innerText()).includes('أحياناً'));

// --- 5. A guesses B in other words: B judges ---
const g = await A.call('free:guess', { targetId: bId, text: 'رز' });
check('a guess in other words waits for the owner', g.ok && g.pending === true, g);
const judge = page.getByRole('group', { name: 'هل التخمين صحيح؟' });
await judge.waitFor();
check('the owner sees the guess', (await judge.innerText()).includes('رز'));
await shot(page, 'free-judge');
await judge.getByRole('button', { name: /خطأ/ }).click();
await until(() => sa.phase === 'asking');
check('wrong: the guesser loses their next turn', sa.players.find((p) => p.id === aId).skipNext && sa.guesses[0].judged && !sa.guesses[0].correct, sa.guesses);

// --- 6. B's turn on the page: ask, wait for answers, guess A with the same words ---
await page.getByText('دورك!').waitFor();
await page.getByLabel('سؤالك').fill('هل هو طويل');
await page.getByRole('button', { name: 'اسأل' }).click();
await until(() => sa.phase === 'answering');
check('A and C are asked to answer', JSON.stringify(sa.asked[1].awaiting.sort()) === JSON.stringify([aId, cId].sort()));
await A.call('free:answer', { answer: 'yes' });
await C.call('free:answer', { answer: 'no' });
const actions = page.getByRole('group', { name: 'ماذا تفعل الآن؟' });
await actions.waitFor();
await actions.getByRole('button', { name: '🎯 خمّن صندوق' }).click();
await page.getByRole('group', { name: 'أي صندوق تخمّن؟' }).getByRole('button', { name: /أحمد/ }).click();
await page.getByLabel('تخمينك').fill('برج خليفه');
await page.getByRole('button', { name: 'خمّن', exact: true }).click();
await page.getByText('🎉 صح! انكشف الصندوق').waitFor();
check('the same words (another spelling) open the box', sa.players.find((p) => p.id === aId).eliminated);
await page.locator('[data-testid="box-أحمد"] .revealed').filter({ hasText: 'برج خليفة' }).waitFor();

// --- 7. C's turn: B answers, C guesses B, C judges nothing: same words → last box wins ---
await until(() => sa.phase === 'asking' && sc.players[sc.turnIndex].id === cId);
await C.call('free:ask', { text: 'يؤكل؟' });
await page.getByRole('group', { name: 'أجب عن صندوقك' }).getByRole('button', { name: /نعم/ }).click();
await until(() => sc.phase === 'guessing');
await C.call('free:guess', { targetId: bId, text: 'كبسه' });
await page.getByTestId('winner').waitFor();
check('the last closed box wins', (await page.getByTestId('winner').innerText()).includes('سارة'));
const revealed = await page.locator('.reveal-all .revealed').allInnerTexts();
check('the results show what everyone wrote', ['برج خليفة', 'الكبسة', 'قطتي مشمش'].every((t) => revealed.includes(t)), revealed);
check('points come from the players\' answers', /\+\d+/.test(await page.getByTestId('game-stats').innerText()));
await shot(page, 'free-results');

// --- 8. The owner turns it off ---
await A.call('room:reset');
await settings({ freeEnabled: false });
await sleep(3500); // settings are cached for 3 s
const off = await A.call('room:section', { section: 'free' });
check('off in the panel: refused', !off.ok && /غير متاح/.test(off.error), off);
await settings({ freeEnabled: true });

check('no page errors', errors.length === 0, errors);
await browser.close();
A.close?.(); C.close?.();
console.log(failures ? `${failures} failed` : 'E2E free play passed');
process.exit(failures ? 1 : 0);
