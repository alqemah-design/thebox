// The artists section end to end, against wrangler dev with ADMIN_PASSWORD=test-pass on a fresh
// database. The owner adds an artist from the panel's «🎤 الفنانون» tab (in a browser) and one through
// the API; A (socket) hosts, B plays in a phone browser; the owner switches the section off and on.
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

// --- The panel: the tab, the built-in artists, the on/off and free/paid choice, adding one ---
const adminPage = await (await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' })).newPage();
adminPage.on('pageerror', (e) => errors.push(e.message));
await adminPage.goto(`${URL_BASE}/admin`);
await adminPage.getByLabel('كلمة المرور').fill('test-pass');
await adminPage.getByRole('button', { name: /دخول/ }).click();
await adminPage.getByRole('tab', { name: '🎤 الفنانون' }).click();
await adminPage.getByRole('list', { name: 'الفنانين' }).waitFor();
const builtIn = (await admin('/content')).content.items.filter((i) => i.section === 'artists' && !i.disabled);
check('the built-in artists are there', builtIn.length >= 100, builtIn.length);
check('the tab lists them', (await adminPage.getByRole('list', { name: 'الفنانين' }).getByRole('listitem').count()) === builtIn.length);
await adminPage.getByRole('radio', { name: /للمشتركين فقط/ }).click();
await adminPage.getByText('✅ تم الحفظ').waitFor();
check('free / subscribers choice saved', (await admin('/overview')).settings.sections?.artists?.paidOnly === true);
await adminPage.getByRole('radio', { name: /مجاني للجميع/ }).click();
await adminPage.waitForTimeout(500);
if (shots) await adminPage.screenshot({ path: `${shots}/artists-admin.png` });

await adminPage.getByRole('button', { name: '➕ أضف فناناً' }).click();
await adminPage.getByLabel('اسم الفنان').fill('فنانة الاختبار');
await adminPage.getByLabel('أسماء بديلة').fill('مطربة الاختبار');
await adminPage.getByLabel('الدولة').selectOption('kw');
await adminPage.getByLabel('الجنس').selectOption('f');
await adminPage.getByRole('button', { name: 'ممثل', exact: true }).click(); // singer + actor
await adminPage.getByLabel('سنة الميلاد').fill('1990');
await adminPage.getByText(/اللعبة ستجيب «نعم» على/).click();
check('the sheet previews the answers', await adminPage.getByText(/كويتي/).first().isVisible());
if (shots) await adminPage.screenshot({ path: `${shots}/artists-sheet.png` });
await adminPage.getByTestId('artist-save').click();
await adminPage.getByText('✅ أُضيف «فنانة الاختبار»').waitFor();
await adminPage.getByLabel('ابحث عن فنان').fill('مطربة الاختبار');
check('found by another name', (await adminPage.getByRole('list', { name: 'الفنانين' }).getByRole('listitem').count()) === 1);
const added = (await admin('/content')).content.items.find((i) => i.name === 'فنانة الاختبار');
check('saved with its facts and answers', added?.facts?.country === 'kw' && added.yes.includes('ar_sing_act') && added.yes.includes('ar_female'), added);
// One more through the API, a man from abroad, to hide from the socket player.
const api = await admin('/section/item', 'PUT', { section: 'artists', item: { name: 'مغني الاختبار', aliases: [], facts: { born: 1960, died: 2010, gender: 'm', country: 'us', roles: ['singer'], band: true } } });
check('adding through the API', api.ok, api);
check('a name already used is refused', !(await admin('/section/item', 'PUT', { section: 'artists', item: { name: 'مطربة الاختبار', aliases: [], facts: { born: 1990, gender: 'f', country: 'kw', roles: ['singer'] } } })).ok);
await sleep(3500); // settings are cached for 3 s

// --- Lobby: the host picks the artists section ---
const A = new Client();
let sa = null;
A.on('state:update', (x) => (sa = x));
const { code } = await A.call('room:create', { name: 'أحمد', avatar: 'box01' });
const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' });
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${URL_BASE}/?room=${code}`);
await page.getByLabel('اسمك').fill('بدر');
await page.getByRole('button', { name: 'دخول' }).click();
await page.getByText('غرفة الانتظار').waitFor();
await page.getByRole('radio', { name: /الفنانون/ }).waitFor();
check('players see the artists section in the picker', true);
check('host picks artists', (await A.call('room:section', { section: 'artists' })).ok);
await page.getByRole('radio', { name: /الفنانون/, checked: true }).waitFor();
if (shots) await page.screenshot({ path: `${shots}/artists-lobby.png` });

// --- Hiding: the socket hides the API artist, the browser types the panel's one ---
check('round started', (await A.call('game:start')).ok);
await page.getByText('خبّئ فناناً في صندوقك').waitFor();
check('spoons are not artists', !(await A.call('item:hide', { itemId: 'spoon' })).ok);
const man = (await admin('/content')).content.items.find((i) => i.name === 'مغني الاختبار');
check('the socket hides an artist', (await A.call('item:hide', { itemId: man.id })).ok);
await page.getByLabel('مثلاً: محمد عبده، عادل إمام، شاكيرا…').fill('فنانة الاختبار');
await page.getByRole('button', { name: /فنانة الاختبار.*خبّئه/ }).click();
await page.getByText('الدور 1').waitFor();
if (shots) await page.screenshot({ path: `${shots}/artists-hidden.png` });

// --- Asking ---
const m = await A.call('question:match', { text: 'هل هي ممثلة' });
check('an artists question is understood', m.ok && m.understood && m.candidates[0].id === 'aq_role_actor', m);
check('an everyday question is not offered in an artists round', !(await A.call('question:confirm', { questionId: 'q_metal', typed: '' })).ok);
await A.call('question:confirm', { questionId: 'aq_role_actor', typed: 'هل هي ممثلة' });
await page.getByTestId('box-بدر').locator('.answer-bubble.yes').waitFor();
check('she acts; he does not', sa.asked[0].answers[sa.you] === 'no');
await A.call('guess:skip');
await page.getByLabel('سؤالك').fill('هل هو مطرب');
await page.getByRole('button', { name: 'اسأل' }).click();
await page.getByRole('button', { name: /هل هو مطرب؟/ }).first().click();
await page.getByTestId('box-أحمد').locator('.answer-bubble.yes').waitFor();
check('both sing', sa.asked[1].answers[sa.players.find((p) => p.name === 'بدر').id] === 'yes');
if (shots) await page.screenshot({ path: `${shots}/artists-answers.png` });
await A.call('question:confirm', { questionId: 'aq_dead', typed: '' });
await sleep(400);
check('«هل توفي؟»: he died, she did not', sa.asked[2].answers[sa.you] === 'yes' && sa.asked[2].answers[sa.players.find((p) => p.name === 'بدر').id] === 'no', sa.asked[2]);
await A.call('guess:skip');

// --- Guessing an artist by name ---
await page.getByTestId('box-أحمد').click();
await page.getByRole('button', { name: '🎯 خمّن هذا الصندوق' }).click();
await page.getByLabel('اكتب تخمينك…').fill('مغني الاختبار');
await page.getByRole('button', { name: /مغني الاختبار.*خمّن/ }).click();
await page.getByText(/فاز|الفائز/).first().waitFor();
check('guessing him opens his box and ends the round', sa.phase === 'finished' && sa.winnerIds.length === 1);
check('no page errors', errors.length === 0, errors);

// --- The owner turns the section off: it disappears, and the room goes back to everyday things ---
await A.call('room:reset');
await settings({ sections: { artists: { enabled: false } } });
await sleep(3500);
await A.call('room:mode', { mode: 'classic' }); // any change re-sends the room's perks
await page.getByText('غرفة الانتظار').waitFor();
await page.waitForTimeout(500);
check('the picker hides the section when it is off', (await page.getByRole('radio', { name: /الفنانون/ }).count()) === 0);
const start = await A.call('game:start');
check('starting a round falls back to everyday things', !start.ok && sa.section === 'general', start);
check('picking artists is refused while it is off', !(await A.call('room:section', { section: 'artists' })).ok);
await settings({ sections: { artists: { enabled: true } }, cardsEnabled: true });

// --- Archiving from the panel: the artist is no longer offered ---
const arch = await admin('/section/item/disabled', 'POST', { section: 'artists', id: added.id, disabled: true });
check('archiving an artist', arch.ok && (await admin('/content')).content.items.find((i) => i.id === added.id)?.disabled === true, arch);

await browser.close();
A.close();
console.log(failures ? `E2E artists: ${failures} failed` : 'E2E artists passed');
process.exit(failures ? 1 : 0);
