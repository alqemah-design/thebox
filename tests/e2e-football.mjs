// The football section end to end, against wrangler dev with ADMIN_PASSWORD=test-pass on a fresh
// database. A (socket) hosts, B plays in a phone browser; a TV page watches; the admin switches the
// section off and on.
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { Client, sleep, URL_BASE } from './probes/wsclient.mjs';

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ' — ' + JSON.stringify(detail).slice(0, 300) : ''}`); };
const { token } = await (await fetch(`${URL_BASE}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'test-pass' }) })).json();
const settings = (body) => fetch(`${URL_BASE}/api/admin/settings`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }).then((r) => r.json());
// Power cards off for this test (they have their own).
await settings({ cardsEnabled: false });
await sleep(3500); // settings are cached for 3 s

const A = new Client();
let sa = null;
A.on('state:update', (x) => (sa = x));
const { code } = await A.call('room:create', { name: 'أحمد', avatar: 'box01' });

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const shot = async (name) => { if (process.env.E2E_SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png` }); } };
await page.goto(`${URL_BASE}/?room=${code}`);
await page.getByLabel('اسمك').fill('بدر');
await page.getByRole('button', { name: 'دخول' }).click();
await page.getByText('غرفة الانتظار').waitFor();

// --- Lobby: the section picker; only the host chooses ---
await page.getByRole('radio', { name: /كرة القدم/ }).waitFor();
check('players see the section picker (disabled for non-hosts)', await page.getByRole('radio', { name: /كرة القدم/ }).isDisabled());
check('only the host may pick', !(await (async () => { const c = new Client(); const j = await c.call('room:join', { code, name: 'سلمى', avatar: 'box03' }); const r = await c.call('room:section', { section: 'football' }); await c.call('room:leave'); c.close(); return j.ok && r.ok; })()));
check('host picks football', (await A.call('room:section', { section: 'football' })).ok);
await page.getByRole('radio', { name: /كرة القدم/, checked: true }).waitFor();
await shot('football-lobby');

// --- Hiding a footballer in the browser ---
check('round started', (await A.call('game:start')).ok);
await page.getByText('خبّئ لاعباً في صندوقك').waitFor();
check('spoons are not footballers', !(await A.call('item:hide', { itemId: 'spoon' })).ok);
await A.call('item:hide', { itemId: 'fb_salem' });
await page.getByLabel('مثلاً: ميسي، سالم الدوسري، صلاح…').fill('ميسي');
await page.getByRole('button', { name: /ليونيل ميسي.*خبّئه/ }).click();
await page.getByText('الدور 1').waitFor();
await shot('football-hidden');

// The TV shows the football round.
const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
await tv.goto(`${URL_BASE}/tv?room=${code}`);
await tv.getByText('دور').first().waitFor();

// --- Asking: A's turn first (socket), then B types a question in the browser ---
const m = await A.call('question:match', { text: 'هل اللاعب ارجنتيني' });
check('a football question is understood', m.ok && m.understood && m.candidates[0].id === 'fq_nat_ar', m);
check('an everyday question is not offered in a football round', !(await A.call('question:confirm', { questionId: 'q_metal', typed: '' })).ok);
await A.call('question:confirm', { questionId: 'fq_nat_ar', typed: 'هل اللاعب ارجنتيني' });
await page.getByTestId('box-بدر').locator('.answer-bubble.yes').waitFor();
check('Messi is Argentinian, Salem is not', sa.asked[0].answers[sa.you] === 'no');
await A.call('guess:skip');
await page.getByLabel('سؤالك').fill('هل يلعب حاليا في الهلال');
await page.getByRole('button', { name: 'اسأل' }).click();
await page.getByRole('button', { name: /هل يلعب الآن في الهلال؟/ }).first().click();
await page.getByTestId('box-أحمد').locator('.answer-bubble.yes').waitFor();
check('Salem plays for Al-Hilal now; Messi does not', sa.asked[1].answers[sa.players.find((p) => p.name === 'بدر').id] === 'no');
await shot('football-answers');
await tv.getByText('هل يلعب الآن في الهلال؟').first().waitFor();
check('the TV shows the question', true);

// --- Guessing a footballer by name ---
await page.getByTestId('box-أحمد').click();
await page.getByRole('button', { name: '🎯 خمّن هذا الصندوق' }).click();
await page.getByLabel('اكتب تخمينك…').fill('سالم الدوسري');
await page.getByRole('button', { name: /سالم الدوسري.*خمّن/ }).click();
await page.getByText(/فاز|الفائز/).first().waitFor();
check('guessing Salem opens his box and ends the round', sa.phase === 'finished' && sa.winnerIds.length === 1);
await shot('football-results');
check('no page errors', errors.length === 0, errors);

// --- Ages on the Worker: its clock reads 1970 while the code loads, which once made every
// footballer «under 25». A retired star is over 40; a legend who died answers «هل توفي؟» ---
{
  const C = new Client(); const D = new Client();
  let sc = null; C.on('state:update', (x) => (sc = x));
  const r = await C.call('room:create', { name: 'جود', avatar: 'box04' });
  await D.call('room:join', { code: r.code, name: 'ريم', avatar: 'box05' });
  await C.call('room:section', { section: 'football' });
  await C.call('game:start');
  await C.call('item:hide', { itemId: 'fb_torres' });
  await D.call('item:hide', { itemId: 'fb_pele' });
  await sleep(600);
  const ask = async (q) => {
    let who = C;
    if (!(await C.call('question:confirm', { questionId: q, typed: '' })).ok) { who = D; await D.call('question:confirm', { questionId: q, typed: '' }); }
    await sleep(300);
    const a = sc.asked.at(-1).answers;
    await who.call('guess:skip');
    return { torres: a[sc.you], pele: a[sc.players.find((p) => p.id !== sc.you).id] };
  };
  const u25 = await ask('fq_age_u25');
  check('a retired star is not «under 25» on the Worker', u25.torres === 'no' && u25.pele === 'no', u25);
  const o40 = await ask('fq_age_o40');
  check('…and is over 40', o40.torres === 'yes' && o40.pele === 'yes', o40);
  const dead = await ask('fq_dead');
  check('a legend who died answers «هل توفي؟»', dead.pele === 'yes' && dead.torres === 'no', dead);
  await C.call('room:leave'); await D.call('room:leave'); C.close(); D.close();
}

// --- The owner turns the section off: it disappears, and a room left on it goes back to everyday things ---
await A.call('room:reset');
await settings({ footballEnabled: false });
await sleep(3500);
await A.call('room:mode', { mode: 'classic' }); // any change re-sends the room's perks
await page.getByText('غرفة الانتظار').waitFor();
await page.waitForTimeout(500);
check('the picker is gone when the section is off', (await page.getByRole('radio', { name: /كرة القدم/ }).count()) === 0);
const start = await A.call('game:start');
check('starting a round falls back to everyday things', !start.ok && sa.section === 'general', start);
check('picking football is refused while it is off', !(await A.call('room:section', { section: 'football' })).ok);
await settings({ footballEnabled: true, cardsEnabled: true });

await browser.close();
A.close();
console.log(failures ? `E2E football: ${failures} failed` : 'E2E football passed');
process.exit(failures ? 1 : 0);
