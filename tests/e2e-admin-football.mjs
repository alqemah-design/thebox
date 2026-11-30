// The admin panel's football tab, against wrangler dev with ADMIN_PASSWORD=test-pass on a fresh
// database: settings, the 60/30/10 split, adding a player (then hiding them in a game), editing a
// transfer, archiving, and that saving the content tab keeps the footballers.
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { Client, sleep, URL_BASE } from './probes/wsclient.mjs';

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ' — ' + JSON.stringify(detail).slice(0, 300) : ''}`); };
const { token } = await (await fetch(`${URL_BASE}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'test-pass' }) })).json();
const admin = (path, init = {}) => fetch(`${URL_BASE}/api/admin${path}`, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } }).then((r) => r.json());

const browser = await chromium.launch();
const page = await (await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('dialog', (d) => d.accept());
const shot = async (name) => { if (process.env.E2E_SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png`, fullPage: true }); } };
const wide = async (where) => {
  const w = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(`${where} fits the phone`, w <= 1, w);
};

await page.goto(`${URL_BASE}/admin`);
await page.getByLabel('كلمة المرور').fill('test-pass');
await page.getByRole('button', { name: 'دخول' }).click();
await page.getByRole('tab', { name: 'كرة القدم' }).click();
await page.getByLabel('توزيع اللاعبين').waitFor();
const split = await page.getByLabel('توزيع اللاعبين').textContent();
check('shows the world / Saudi / Arab split with the targets', /الهدف 60٪/.test(split) && /الهدف 30٪/.test(split) && /الهدف 10٪/.test(split), split);
check('the built-in players are listed', (await page.locator('.content-list li button').count()) > 150);
await page.getByRole('tab', { name: 'يحتاج تحقق' }).click();
check('playing players never checked are flagged', (await page.locator('.content-list li button').count()) > 20);
await page.getByRole('tab', { name: 'الكل' }).click();
await wide('football tab');
await shot('fb-admin-list');

// --- Add a player ---
await page.getByRole('button', { name: '➕ أضف لاعباً' }).click();
await page.getByLabel('اسم اللاعب').fill('مصعب الجوير');
await page.getByLabel('أسماء بديلة').fill('الجوير');
await page.getByLabel('الجنسية').selectOption('sa');
await page.getByLabel('سنة الميلاد').fill('2003');
await page.getByLabel('المركز الأساسي').selectOption('mid');
await page.getByLabel('النادي الحالي').selectOption('al_hilal');
await page.getByRole('button', { name: 'كأس الخليج' }).click();
await page.locator('.fb-preview summary').click();
check('the form previews the answers', (await page.locator('.fb-preview').textContent()).includes('سعودي'));
await wide('player form');
await shot('fb-admin-form');
await page.getByTestId('player-save').click();
await page.getByText('✅ أُضيف «مصعب الجوير»').waitFor();
const content = (await admin('/content')).content;
const added = content.items.find((i) => i.name === 'مصعب الجوير');
check('saved with facts, check date and answers', added && added.section === 'football' && added.facts.club === 'al_hilal' && /^\d{4}-\d{2}$/.test(added.facts.checked) && added.yes.includes('fb_aw_gulf_cup'), added);

// The new player can be hidden in a football round at once.
await sleep(1200);
const A = new Client(); const B = new Client();
let st = null; A.on('state:update', (x) => (st = x));
const { code } = await A.call('room:create', { name: 'أ', avatar: 'box01' });
await B.call('room:join', { code, name: 'ب', avatar: 'box02' });
await A.call('room:section', { section: 'football' });
await A.call('room:cards', { on: false });
await A.call('game:start');
check('the new player can be hidden', (await A.call('item:hide', { itemId: added.id })).ok);
A.close(); B.close();

// --- A name another player uses is refused ---
await page.getByRole('button', { name: '➕ أضف لاعباً' }).click();
await page.getByLabel('اسم اللاعب').fill('ميسي الجديد');
await page.getByLabel('أسماء بديلة').fill('ميسي');
await page.getByTestId('player-save').click();
await page.getByRole('alert').getByText('ليونيل ميسي').waitFor();
check('a name used by another player is refused', true);
await page.getByRole('button', { name: 'إلغاء' }).click();

// --- A transfer: edit the current club ---
await page.getByLabel('ابحث عن لاعب').fill('مصعب');
await page.getByRole('button', { name: 'تعديل مصعب الجوير' }).click();
await page.getByLabel('النادي الحالي').selectOption('al_shabab');
await page.getByTestId('player-save').click();
await page.getByText('✅ حُفظ «مصعب الجوير»').waitFor();
const moved = (await admin('/content')).content.items.find((i) => i.id === added.id);
check('a transfer updates the answers', moved.yes.includes('fb_now_al_shabab') && !moved.yes.includes('fb_now_al_hilal') && moved.yes.includes('fb_club_al_hilal'), moved.yes);

// --- Saving the content tab keeps the footballers ---
await page.getByRole('tab', { name: 'المحتوى' }).click();
await page.getByRole('button', { name: /حفظ ونشر/ }).first().waitFor();
const before = (await admin('/content')).content;
const put = await admin('/content', { method: 'PUT', body: JSON.stringify({ content: { ...before, items: before.items.filter((i) => i.section !== 'football') } }) });
const after = (await admin('/content')).content;
check('saving everyday content never drops the footballers', put.ok && after.items.some((i) => i.id === added.id) && after.items.filter((i) => i.section === 'football').length === before.items.filter((i) => i.section === 'football').length);

// --- Archive ---
await page.getByRole('tab', { name: 'كرة القدم' }).click();
await page.getByLabel('ابحث عن لاعب').fill('مصعب');
await page.getByRole('button', { name: 'تعديل مصعب الجوير' }).click();
await page.getByRole('button', { name: 'أرشفة' }).click();
await page.getByText('✅ أُرشف «مصعب الجوير»').waitFor();
await page.getByRole('tab', { name: 'مؤرشفون' }).click();
await page.getByRole('button', { name: 'تعديل مصعب الجوير' }).waitFor();
check('archived players are listed apart', true);

// --- Section settings ---
await page.getByRole('switch', { name: /قسم كرة القدم في اللعبة/ }).waitFor().catch(() => {});
await page.getByRole('radio', { name: /للمشتركين فقط/ }).click();
await page.getByText('✅ تم الحفظ').waitFor();
check('free / subscribers choice saved', (await admin('/overview')).settings.footballPaidOnly === true);
await page.getByRole('radio', { name: /مجاني للجميع/ }).click();
check('no page errors', errors.length === 0, errors);

await browser.close();
console.log(failures ? `E2E admin football: ${failures} failed` : 'E2E admin football passed');
process.exit(failures ? 1 : 0);
