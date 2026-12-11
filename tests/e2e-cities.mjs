// The capitals section end to end, against wrangler dev with ADMIN_PASSWORD=test-pass on a fresh
// database. The owner adds a city from the panel's «🏙️ عواصم» tab (in a browser); A (socket) hosts,
// B plays in a phone browser; the owner switches the section off.
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { Client, sleep, URL_BASE } from './probes/wsclient.mjs';

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ' — ' + JSON.stringify(detail).slice(0, 300) : ''}`); };
const { token } = await (await fetch(`${URL_BASE}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'test-pass' }) })).json();
const admin = (path, method = 'GET', body) => fetch(`${URL_BASE}/api/admin${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, ...(body ? { body: JSON.stringify(body) } : {}) }).then((r) => r.json());
const settings = (body) => admin('/settings', 'PUT', body);

await settings({ cardsEnabled: false });

const browser = await chromium.launch();
const errors = [];
const shots = process.env.E2E_SHOTS;

// --- The panel: the tab, the built-in capitals, adding a city ---
const adminPage = await (await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' })).newPage();
adminPage.on('pageerror', (e) => errors.push(e.message));
await adminPage.goto(`${URL_BASE}/admin`);
await adminPage.getByLabel('كلمة المرور').fill('test-pass');
await adminPage.getByRole('button', { name: /دخول/ }).click();
await adminPage.getByRole('tab', { name: '🏙️ عواصم' }).click();
await adminPage.getByRole('list', { name: 'العواصم' }).waitFor();
const builtIn = (await admin('/content')).content.items.filter((i) => i.section === 'cities' && !i.disabled);
check('all the capitals are there', builtIn.length >= 190, builtIn.length);
check('the tab lists them', (await adminPage.getByRole('list', { name: 'العواصم' }).getByRole('listitem').count()) === builtIn.length);
await adminPage.getByLabel('ابحث عن عاصمة').fill('اليابان');
check('search by country', (await adminPage.getByRole('list', { name: 'العواصم' }).getByText('طوكيو').count()) === 1);
await adminPage.getByLabel('ابحث عن عاصمة').fill('');
if (shots) await adminPage.screenshot({ path: `${shots}/cities-admin.png` });

await adminPage.getByRole('button', { name: '➕ أضف عاصمة' }).click();
await adminPage.getByLabel('اسم العاصمة').fill('مدينة الاختبار');
await adminPage.getByLabel('أسماء بديلة').fill('مدينه الاختبار');
await adminPage.getByLabel('الدولة', { exact: true }).selectOption('om');
await adminPage.getByRole('switch', { name: /عاصمة الدولة/ }).click(); // a city that is not a capital
await adminPage.getByLabel('عدد السكان').fill('1500000');
await adminPage.getByLabel('خط العرض').fill('23.6');
await adminPage.getByText('على البحر', { exact: true }).click();
if (shots) await adminPage.screenshot({ path: `${shots}/cities-sheet.png` });
await adminPage.getByTestId('city-save').click();
await adminPage.getByText('✅ أُضيفت «مدينة الاختبار»').waitFor();
const added = (await admin('/content')).content.items.find((i) => i.name === 'مدينة الاختبار');
check('saved with its facts and answers', added?.section === 'cities' && added.facts?.country === 'om' && added.yes.includes('cy_coast') && added.yes.includes('cy_reg_gulf') && !added.yes.includes('cy_capital'), added);
check('a name already used is refused', !(await admin('/section/item', 'PUT', { section: 'cities', item: { name: 'الرياض', aliases: [], facts: { country: 'sa', pop: 1000, lat: 20 } } })).ok);
await sleep(3500); // settings are cached for 3 s

// --- Lobby: the host picks the capitals ---
const A = new Client();
let sa = null;
A.on('state:update', (x) => (sa = x));
const { code } = await A.call('room:create', { name: 'أحمد', avatar: 'box01' });
const page = await (await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' })).newPage();
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${URL_BASE}/?room=${code}`);
await page.getByLabel('اسمك').fill('بدر');
await page.getByRole('button', { name: 'دخول' }).click();
await page.getByText('غرفة الانتظار').waitFor();
await page.getByRole('radio', { name: /عواصم/ }).waitFor();
check('players see the capitals in the picker', true);
check('host picks capitals', (await A.call('room:section', { section: 'cities' })).ok);
await page.getByRole('radio', { name: /عواصم/, checked: true }).waitFor();

// --- Hiding: the socket hides Cairo, the browser types Riyadh ---
check('round started', (await A.call('game:start')).ok);
await page.getByText('خبّئ عاصمة في صندوقك').waitFor();
check('spoons are not capitals', !(await A.call('item:hide', { itemId: 'spoon' })).ok);
const cairo = builtIn.find((i) => i.name === 'القاهرة');
check('the socket hides a capital', (await A.call('item:hide', { itemId: cairo.id })).ok);
await page.getByLabel('مثلاً: الرياض، القاهرة، باريس، طوكيو…').fill('الرياض');
await page.getByRole('button', { name: /الرياض.*خبّئه/ }).click();
await page.getByText('الدور 1').waitFor();

// --- Asking ---
const m = await A.call('question:match', { text: 'هل هي على البحر' });
check('a capitals question is understood', m.ok && m.understood && m.candidates[0].id === 'cq_coast', m);
const dev = await A.call('question:match', { text: 'هل هي في شرق أوروبا' });
check('the new country questions are understood', dev.ok && dev.understood && dev.candidates[0].id === 'cq_t_eu_east', dev);
check('an everyday question is not offered', !(await A.call('question:confirm', { questionId: 'q_metal', typed: '' })).ok);
await A.call('question:confirm', { questionId: 'cq_coast', typed: 'هل هي على البحر' });
await page.getByTestId('box-بدر').locator('.answer-bubble.no').waitFor();
check('Riyadh is not on the sea', true);
await A.call('guess:skip');
await page.getByLabel('سؤالك').fill('هل هي مدينة عربية');
await page.getByRole('button', { name: 'اسأل' }).click();
await page.getByRole('button', { name: /هل هي مدينة عربية؟/ }).first().click();
await page.getByTestId('box-أحمد').locator('.answer-bubble.yes').waitFor();
check('Cairo is Arab', sa.asked[1].answers[sa.players.find((p) => p.name === 'بدر').id] === 'yes');
if (shots) await page.screenshot({ path: `${shots}/cities-answers.png` });

// --- Guessing by name ---
await page.getByTestId('box-أحمد').click();
await page.getByRole('button', { name: '🎯 خمّن هذا الصندوق' }).click();
await page.getByLabel('اكتب تخمينك…').fill('القاهره');
await page.getByRole('button', { name: /القاهرة.*خمّن/ }).click();
await page.getByText(/فاز|الفائز/).first().waitFor();
check('guessing Cairo ends the round', sa.phase === 'finished' && sa.winnerIds.length === 1);
check('no page errors', errors.length === 0, errors);

// --- The owner turns the section off ---
await A.call('room:reset');
await settings({ sections: { cities: { enabled: false } } });
await sleep(3500);
await A.call('room:mode', { mode: 'classic' });
await page.waitForTimeout(500);
check('the picker hides the section when it is off', (await page.getByRole('radio', { name: /عواصم/ }).count()) === 0);
check('picking capitals is refused while it is off', !(await A.call('room:section', { section: 'cities' })).ok);
await settings({ sections: { cities: { enabled: true } }, cardsEnabled: true });

await browser.close();
A.close();
console.log(failures ? `E2E cities: ${failures} failed` : 'E2E cities passed');
process.exit(failures ? 1 : 0);
