// The cars and brands sections end to end, against wrangler dev with ADMIN_PASSWORD=test-pass on a
// fresh database. The owner adds a model and a brand from the panel's tabs (in a browser); A (socket)
// hosts, B plays in a phone browser: a cars round, then a brands round; the owner switches one off.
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

// --- The panel: the cars tab, adding a model ---
const adminPage = await (await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' })).newPage();
adminPage.on('pageerror', (e) => errors.push(e.message));
await adminPage.goto(`${URL_BASE}/admin`);
await adminPage.getByLabel('كلمة المرور').fill('test-pass');
await adminPage.getByRole('button', { name: /دخول/ }).click();
await adminPage.getByRole('tab', { name: '🚗 سيارات' }).click();
await adminPage.getByRole('list', { name: 'السيارات' }).waitFor();
const content = (await admin('/content')).content;
const cars = content.items.filter((i) => i.section === 'cars' && !i.disabled);
const brands = content.items.filter((i) => i.section === 'brands' && !i.disabled);
check('the built-in cars are there', cars.length >= 120, cars.length);
check('the built-in brands are there', brands.length >= 120, brands.length);
check('the tab lists the cars', (await adminPage.getByRole('list', { name: 'السيارات' }).getByRole('listitem').count()) === cars.length);
await adminPage.getByLabel('ابحث عن موديل أو شركة').fill('نيسان');
const nissans = cars.filter((i) => i.facts.make === 'nissan').length;
await adminPage.getByRole('list', { name: 'السيارات' }).getByRole('listitem').nth(nissans).waitFor({ state: 'detached' });
check('search by maker', (await adminPage.getByRole('list', { name: 'السيارات' }).getByRole('listitem').count()) === nissans, nissans);
await adminPage.getByLabel('ابحث عن موديل أو شركة').fill('');
if (shots) await adminPage.screenshot({ path: `${shots}/cars-admin.png` });

await adminPage.getByRole('button', { name: '➕ أضف سيارة' }).click();
await adminPage.getByLabel('اسم السيارة').fill('سيارة الاختبار');
await adminPage.getByLabel('الشركة', { exact: true }).selectOption('kia');
await adminPage.getByLabel('الشكل', { exact: true }).selectOption('suv');
await adminPage.getByLabel('الفئة', { exact: true }).selectOption('economy');
await adminPage.getByLabel('الحجم', { exact: true }).selectOption('small');
await adminPage.getByLabel('أول سنة ظهرت', { exact: true }).fill('2019');
await adminPage.getByLabel('دفع رباعي', { exact: true }).selectOption('some');
await adminPage.getByLabel('كروس أوفر', { exact: true }).selectOption('yes');
if (shots) await adminPage.screenshot({ path: `${shots}/cars-sheet.png`, fullPage: true });
await adminPage.getByTestId('tag-save').click();
await adminPage.getByText('✅ أُضيف «سيارة الاختبار»').waitFor();
const car = (await admin('/content')).content.items.find((i) => i.name === 'سيارة الاختبار');
check('the model is saved with its facts and answers', car?.section === 'cars' && car.facts?.make === 'kia' && car.yes.includes('ca_c_kr') && car.yes.includes('ca_t_crossover') && car.sometimes.includes('ca_t_awd') && car.yes.includes('ca_post2010'), car);

// --- The brands tab, adding a brand ---
await adminPage.getByRole('tab', { name: '🏷️ براندات' }).click();
await adminPage.getByRole('list', { name: 'البراندات' }).waitFor();
check('the tab lists the brands', (await adminPage.getByRole('list', { name: 'البراندات' }).getByRole('listitem').count()) === brands.length);
await adminPage.getByRole('button', { name: '➕ أضف ماركة' }).click();
await adminPage.getByLabel('اسم البراند').fill('ماركة الاختبار');
await adminPage.getByLabel('الدولة', { exact: true }).selectOption('kw');
await adminPage.getByRole('button', { name: 'مقهى', exact: true }).click();
await adminPage.getByLabel('سنة التأسيس', { exact: true }).fill('2015');
await adminPage.getByLabel('السعر', { exact: true }).selectOption('cheap');
await adminPage.getByLabel('تطلب منها بالتطبيق', { exact: true }).selectOption('yes');
await adminPage.getByTestId('tag-save').click();
await adminPage.getByText('✅ أُضيف «ماركة الاختبار»').waitFor();
const brand = (await admin('/content')).content.items.find((i) => i.name === 'ماركة الاختبار');
check('the brand is saved with its facts and answers', brand?.section === 'brands' && brand.yes.includes('br_f_cafe') && brand.yes.includes('br_c_kw') && brand.yes.includes('br_gulf') && brand.yes.includes('br_post2000') && brand.icon === '☕', brand);
check('a brand name already used is refused', !(await admin('/section/item', 'PUT', { section: 'brands', item: { name: 'المراعي', aliases: [], facts: { country: 'sa', fields: ['dairy'], founded: 1977, tier: 'cheap' } } })).ok);
await sleep(3500); // settings are cached for 3 s

// --- Lobby: the host picks the cars ---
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
await page.getByRole('radio', { name: /سيارات/ }).waitFor();
await page.getByRole('radio', { name: /براندات/ }).waitFor();
check('players see both sections in the picker', true);
check('host picks cars', (await A.call('room:section', { section: 'cars' })).ok);
await page.getByRole('radio', { name: /سيارات/, checked: true }).waitFor();

// --- A cars round: the socket hides a Land Cruiser, the browser types Camry ---
check('round started', (await A.call('game:start')).ok);
await page.getByText('خبّئ سيارة في صندوقك').waitFor();
check('spoons are not cars', !(await A.call('item:hide', { itemId: 'spoon' })).ok);
const lc = cars.find((i) => i.name === 'لاندكروزر');
check('the socket hides a model', (await A.call('item:hide', { itemId: lc.id })).ok);
await page.getByLabel('مثلاً: لاندكروزر، كامري، جي كلاس، موستنج…').fill('كامري');
await page.getByRole('button', { name: /كامري.*خبّئه/ }).click();
await page.getByText('الدور 1').waitFor();

const m = await A.call('question:match', { text: 'هل هي جيب' });
check('«جيب» is the SUV question', m.ok && m.understood && m.candidates[0].id === 'caq_b_suv', m);
const jp = await A.call('question:match', { text: 'هل هي يابانية' });
check('a maker\'s country question is understood', jp.ok && jp.understood && jp.candidates[0].id === 'caq_c_jp', jp);
check('an everyday question is not offered', !(await A.call('question:confirm', { questionId: 'q_metal', typed: '' })).ok);
await A.call('question:confirm', { questionId: 'caq_b_suv', typed: 'هل هي جيب' });
await page.getByTestId('box-بدر').locator('.answer-bubble.no').waitFor();
check('a Camry is not an SUV', true);
await A.call('guess:skip');
await page.getByLabel('سؤالك').fill('هل هي يابانية');
await page.getByRole('button', { name: 'اسأل' }).click();
await page.getByRole('button', { name: /هل هي يابانية؟/ }).first().click();
await page.getByTestId('box-أحمد').locator('.answer-bubble.yes').waitFor();
check('a Land Cruiser is Japanese', sa.asked[1].answers[sa.players.find((p) => p.name === 'بدر').id] === 'yes');
if (shots) await page.screenshot({ path: `${shots}/cars-answers.png` });
await page.getByTestId('box-أحمد').click();
await page.getByRole('button', { name: '🎯 خمّن هذا الصندوق' }).click();
await page.getByLabel('اكتب تخمينك…').fill('لاند كروزر');
await page.getByRole('button', { name: /لاندكروزر.*خمّن/ }).click();
await page.getByText(/فاز|الفائز/).first().waitFor();
check('guessing by another name ends the round', sa.phase === 'finished' && sa.winnerIds.length === 1);

// --- A brands round ---
await A.call('room:reset');
check('host picks brands', (await A.call('room:section', { section: 'brands' })).ok);
await page.getByRole('radio', { name: /براندات/, checked: true }).waitFor();
check('round started', (await A.call('game:start')).ok);
await page.getByText('خبّئ براند في صندوقك').waitFor();
const marai = brands.find((i) => i.name === 'المراعي');
check('the socket hides a brand', (await A.call('item:hide', { itemId: marai.id })).ok);
await page.getByLabel('مثلاً: المراعي، البيك، أبل، نايكي…').fill('البيك');
await page.getByRole('button', { name: /البيك.*خبّئه/ }).click();
await page.getByText('الدور 1').waitFor();
const rest = await A.call('question:match', { text: 'هل هي مطعم' });
check('a brands question is understood', rest.ok && rest.understood && rest.candidates[0].id === 'brq_f_restaurant', rest);
await A.call('question:confirm', { questionId: 'brq_f_restaurant', typed: 'هل هي مطعم' });
await page.getByTestId('box-بدر').locator('.answer-bubble.yes').waitFor();
check('AlBaik is a restaurant', true);
await A.call('guess:skip');
await page.getByLabel('سؤالك').fill('هل هي سعودية');
await page.getByRole('button', { name: 'اسأل' }).click();
await page.getByRole('button', { name: /هل هي سعودية؟/ }).first().click();
await page.getByTestId('box-أحمد').locator('.answer-bubble.yes').waitFor();
check('Almarai is Saudi', true);
if (shots) await page.screenshot({ path: `${shots}/brands-answers.png` });
await page.getByTestId('box-أحمد').click();
await page.getByRole('button', { name: '🎯 خمّن هذا الصندوق' }).click();
await page.getByLabel('اكتب تخمينك…').fill('مراعي');
await page.getByRole('button', { name: /المراعي.*خمّن/ }).click();
await page.getByText(/فاز|الفائز/).first().waitFor();
check('guessing the brand ends the round', sa.phase === 'finished');
check('no page errors', errors.length === 0, errors);

// --- The owner turns the cars off ---
await A.call('room:reset');
await settings({ sections: { cars: { enabled: false } } });
await sleep(3500);
await A.call('room:mode', { mode: 'classic' });
await page.waitForTimeout(500);
check('the picker hides the cars when they are off', (await page.getByRole('radio', { name: /سيارات/ }).count()) === 0);
check('the brands stay', (await page.getByRole('radio', { name: /براندات/ }).count()) === 1);
check('picking cars is refused while they are off', !(await A.call('room:section', { section: 'cars' })).ok);
await settings({ sections: { cars: { enabled: true } }, cardsEnabled: true });

await browser.close();
A.close();
console.log(failures ? `E2E cars and brands: ${failures} failed` : 'E2E cars and brands passed');
process.exit(failures ? 1 : 0);
