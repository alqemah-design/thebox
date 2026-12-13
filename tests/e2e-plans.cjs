// Plans and prices against a stand-in Moyasar: the owner sets prices, a discount code and a section
// pack; players buy a week with a code, a gift (redeemed by a friend) and a section for good; the owner
// refunds the section; a renewal reminder goes out once.
// Run the game server (wrangler dev --local) with:
//   --var ADMIN_PASSWORD:test-pass --var PAYMENT_API_BASE:http://localhost:3199/v1 --var ALLOW_TEST_HOOKS:1 --var ROOMS_PER_IP:10000
// and SERVER_LOG pointing at its log, then: node tests/e2e-plans.cjs
const http = require('node:http');
const { readFileSync } = require('node:fs');
const { chromium, devices } = require('playwright');

const URL = process.env.E2E_URL ?? 'http://localhost:8787';
const MOCK_PORT = 3199;
const SHOTS = process.env.E2E_SHOTS;
const LOG = process.env.SERVER_LOG;
const step = (m) => console.log('✓', m);
const KEY = 'sk_test_mock_plans_1';

// ---- Stand-in for Moyasar's invoices API and payment page ----
const invoices = new Map();
const mock = http.createServer(async (req, res) => {
  const u = new globalThis.URL(req.url, `http://localhost:${MOCK_PORT}`);
  const authed = req.headers.authorization === `Basic ${Buffer.from(`${KEY}:`).toString('base64')}`;
  const send = (status, body, type = 'application/json') => { res.writeHead(status, { 'Content-Type': type }); res.end(type === 'application/json' ? JSON.stringify(body) : body); };
  const readBody = () => new Promise((r) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => r(d)); });
  if (u.pathname.startsWith('/v1/') && !authed) return send(401, { message: 'Invalid authorization credentials' });
  if (req.method === 'POST' && u.pathname === '/v1/invoices') {
    const b = JSON.parse(await readBody());
    const id = `inv_${invoices.size + 1}`;
    invoices.set(id, { id, status: 'initiated', amount: b.amount, currency: b.currency, description: b.description, metadata: b.metadata, success_url: b.success_url });
    return send(201, { id, status: 'initiated', url: `http://localhost:${MOCK_PORT}/checkout/${id}` });
  }
  const inv = u.pathname.match(/^\/v1\/invoices\/(.+)$/);
  if (req.method === 'GET' && inv) return invoices.has(inv[1]) ? send(200, invoices.get(inv[1])) : send(404, { message: 'not found' });
  const page = u.pathname.match(/^\/checkout\/([^/]+)$/);
  if (req.method === 'GET' && page) {
    const i = invoices.get(page[1]);
    return send(200, `<!doctype html><meta charset="utf-8"><h1>Mock Moyasar</h1><p id="amount">${i.amount / 100} ${i.currency}</p><p>${i.description}</p>
      <form method="post" action="/checkout/${i.id}/pay"><button>Pay now</button></form>`, 'text/html');
  }
  const pay = u.pathname.match(/^\/checkout\/([^/]+)\/pay$/);
  if (req.method === 'POST' && pay) {
    const i = invoices.get(pay[1]);
    i.status = 'paid';
    res.writeHead(303, { Location: `${i.success_url}&id=${i.id}&status=paid` });
    return res.end();
  }
  send(404, { message: 'no route' });
});

const logLines = (needle) => readFileSync(LOG, 'utf8').split('\n').filter((l) => l.includes(needle));

(async () => {
  await new Promise((r) => mock.listen(MOCK_PORT, r));
  const browser = await chromium.launch();
  const phone = async () => (await browser.newContext({ ...devices['Pixel 7'], locale: 'ar' })).newPage();
  const shot = async (p, name) => { if (SHOTS) { await p.waitForTimeout(700); await p.screenshot({ path: `${SHOTS}/${name}.png` }); } };

  // ---- Owner: payments on, accounts required, the artists section for subscribers ----
  const token = (await (await fetch(`${URL}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'test-pass' }) })).json()).token;
  const put = await (await fetch(`${URL}/api/admin/settings`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ requireAccount: true, freeGames: 5, paymentProvider: 'moyasar', paymentSecretKey: KEY, sections: { artists: { enabled: true, paidOnly: true } } }),
  })).json();
  if (!put.ok) throw new Error('settings: ' + put.error);

  const adm = await phone();
  adm.on('dialog', (d) => d.accept());
  await adm.goto(`${URL}/admin`);
  await adm.getByLabel('كلمة المرور').fill('test-pass');
  await adm.getByRole('button', { name: 'دخول' }).click();
  await adm.getByRole('tab', { name: 'الخطط والأسعار' }).click();
  // Suggested prices are filled in; the owner lowers the week, turns off the night and sells the artists section.
  await adm.getByTestId('edit-plans-week').getByLabel(/السعر/).fill('15');
  await adm.getByTestId('edit-plans-night').getByRole('checkbox').uncheck();
  await adm.getByTestId('edit-packs-artists').getByRole('checkbox').check();
  await adm.getByTestId('edit-packs-artists').getByLabel(/السعر/).fill('12');
  await adm.getByTestId('vat-on').check();
  await adm.getByTestId('plans-save').click();
  await adm.getByText('تم الحفظ، والأسعار الجديدة').waitFor();
  await adm.getByTestId('coupon-code').fill('eid20');
  await adm.getByTestId('coupon-percent').fill('20');
  await adm.getByTestId('coupon-add').click();
  await adm.getByTestId('coupon-EID20').waitFor();
  await shot(adm, 'p1-admin-plans');
  step('owner sets prices, turns a plan off, sells a section, turns tax on and adds a discount code');

  const signIn = async (p, name, email) => {
    await p.goto(URL);
    await p.getByLabel('اسمك').fill(name);
    await p.getByRole('button', { name: 'إنشاء غرفة جديدة' }).click();
    await p.getByLabel('البريد الإلكتروني').fill(email);
    await p.getByRole('button', { name: 'أرسل رمز الدخول' }).click();
    await p.getByLabel('رمز الدخول').waitFor();
    await p.waitForTimeout(300);
    const code = logLines(`[login code] ${email}:`).at(-1).split(': ').at(-1).trim();
    await p.getByLabel('رمز الدخول').fill(code);
    await p.getByTestId('signin').getByRole('button', { name: 'دخول', exact: true }).click();
    await p.getByTestId('account-bar').waitFor();
  };
  const payOnMock = async (p, amount) => {
    await p.getByText('Mock Moyasar').waitFor({ timeout: 8000 });
    const shown = await p.locator('#amount').innerText();
    if (shown !== amount) throw new Error(`payment page shows ${shown}, expected ${amount}`);
    await p.getByRole('button', { name: 'Pay now' }).click();
  };

  // ---- A week with a discount code ----
  const a = await phone();
  await signIn(a, 'سارة', 'sara@example.com');
  // Leave the room page if it opened; the account bar is on the home page.
  await a.goto(URL);
  await a.getByTestId('account-bar').getByRole('button', { name: /اشترك/ }).click();
  await a.getByTestId('plan-week').getByText('15 ريال').waitFor();
  if (await a.getByTestId('plan-night').count()) throw new Error('a plan turned off is still on sale');
  await a.getByText('شامل ضريبة القيمة المضافة 15٪').waitFor();
  await a.getByTestId('plan-week').click();
  await a.getByRole('button', { name: 'عندي كود خصم' }).click();
  await a.getByLabel('كود الخصم').fill('WRONG');
  await a.getByRole('button', { name: 'تطبيق' }).click();
  await a.getByText('كود الخصم غير صالح').waitFor();
  await a.getByLabel('كود الخصم').fill('eid20');
  await a.getByRole('button', { name: 'تطبيق' }).click();
  await a.getByText('خصم 20٪: السعر الآن 12 ريال').waitFor();
  await shot(a, 'p2-paywall-plans');
  await a.getByTestId('pay').click();
  await payOnMock(a, '12 SAR');
  await a.getByText('تم الدفع وتفعيل اشتراكك').waitFor();
  await a.getByTestId('account-bar').getByText(/مشترك حتى/).waitFor();
  step('player picks the week, a wrong code is refused, the right one takes 20% off, pays 12 and is subscribed');

  // ---- A gift for a friend ----
  await a.getByTestId('account-bar').getByRole('button', { name: /جدّد/ }).click();
  await a.getByTestId('plan-month').click();
  await a.getByTestId('as-gift').check();
  await a.getByTestId('pay').click();
  await payOnMock(a, '29 SAR');
  await a.getByTestId('gift-bought').waitFor();
  const giftCode = (await a.getByTestId('gift-bought').innerText()).match(/GIFT-[A-Z0-9]{4}-[A-Z0-9]{4}/)?.[0];
  if (!giftCode) throw new Error('no gift code shown');
  if (!logLines(`[gift code] sara@example.com: ${giftCode}`).length) throw new Error('gift code was not mailed to the buyer');
  await shot(a, 'p3-gift-bought');

  const n = await phone();
  await signIn(n, 'نورة', 'nora@example.com');
  await n.goto(URL);
  await n.getByTestId('account-bar').getByRole('button', { name: /اشترك/ }).click();
  await n.getByTestId('redeem-open').click();
  await n.getByLabel('كود الهدية').fill(giftCode.toLowerCase());
  await n.getByRole('button', { name: 'تفعيل' }).click();
  await n.getByTestId('account-bar').getByText(/مشترك حتى/).waitFor();
  // A used code cannot be used again.
  const again = await phone();
  await signIn(again, 'فهد', 'fahd@example.com');
  await again.goto(URL);
  await again.getByTestId('account-bar').getByRole('button', { name: /اشترك/ }).click();
  await again.getByTestId('redeem-open').click();
  await again.getByLabel('كود الهدية').fill(giftCode);
  await again.getByRole('button', { name: 'تفعيل' }).click();
  await again.getByText(/استُخدم|مستخدم/).waitFor();
  step('a gift: the buyer gets a code (on screen and by mail), a friend redeems it once');

  // ---- A section for good, bought from the lobby ----
  const f = again;
  await f.goto(URL);
  await f.getByRole('button', { name: 'إنشاء غرفة جديدة' }).click();
  await f.getByTestId('room-code').waitFor();
  await f.getByTestId('section-artists').getByText('افتحه للأبد').waitFor();
  await shot(f, 'p4-lobby-locked');
  await f.getByTestId('section-artists').click();
  await f.getByTestId('pack-artists').getByText('12 ريال').waitFor();
  await f.getByTestId('pay').click();
  await payOnMock(f, '12 SAR');
  await f.getByText('فُتح قسم').waitFor();
  // Back in the same lobby (the room rejoins by itself), the section is open now.
  await f.getByTestId('room-code').waitFor();
  await f.getByTestId('section-artists').getByText('افتحه للأبد').waitFor({ state: 'detached' });
  await f.getByTestId('section-artists').click();
  await f.getByRole('radio', { name: /فنانين/, checked: true }).waitFor();
  step('a locked section bought from the lobby opens for good');

  // ---- Owner: orders, refund, sales ----
  await adm.getByRole('tab', { name: 'بوابة الدفع' }).click();
  const row = adm.locator('tr', { hasText: 'fahd@example.com' });
  await row.getByText('قسم الفنانين').waitFor();
  await row.getByRole('button', { name: 'استرجاع' }).click();
  await adm.getByText('سُجّل الاسترجاع').waitFor();
  await row.getByText('مسترجع').waitFor();
  await f.reload();
  await f.getByTestId('room-code').waitFor();
  await f.getByTestId('section-artists').getByText('افتحه للأبد').waitFor();
  step('refund from the panel takes the section back');

  await adm.getByRole('tab', { name: 'الخطط والأسعار' }).click();
  await adm.getByTestId('coupon-EID20').getByText('1').first().waitFor();
  const items = await adm.getByTestId('sales-items').innerText();
  for (const t of ['أسبوع', 'هدية']) if (!items.includes(t)) throw new Error(`sales table misses ${t}: ${items}`);
  await adm.getByText(/مسترجع: 1 عملية/).waitFor();
  if (SHOTS) { await adm.waitForTimeout(700); await adm.screenshot({ path: `${SHOTS}/p5-admin-sales.png`, fullPage: true }); }
  step('sales by item and month, coupon uses and refunds in the panel');

  // ---- Renewal reminder, sent once ----
  const remind = () => fetch(`${URL}/api/test/reminders`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ now: Date.now() + 6 * 86_400_000 }) });
  await remind();
  await remind();
  const sent = logLines('[renewal reminder] sara@example.com').length;
  if (sent !== 1) throw new Error(`expected one reminder for sara, got ${sent}`);
  if (logLines('[renewal reminder] nora@example.com').length) throw new Error('nora has a month left: no reminder yet');
  step('renewal reminder two days before the end, once');

  await browser.close();
  mock.close();
  console.log('E2E plans passed');
})().catch((err) => {
  console.error('E2E plans failed:', err.message);
  process.exit(1);
});
