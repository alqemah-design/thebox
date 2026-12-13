// Full flow against a stand-in Moyasar server: the owner connects payments from the admin panel,
// a player pays and is subscribed automatically; then a challenge-mode round on phones and a TV.
// Run the game server with:
//   NODE_ENV=production ADMIN_PASSWORD=test-pass PAYMENT_API_BASE=http://localhost:3199/v1
//   ALLOW_TEST_HOOKS=1 TEST_MYSTERY_ITEM=cat  (+ fresh SETTINGS_FILE, ACCOUNTS_FILE, ORDERS_FILE)
// and SERVER_LOG pointing at its log, then: node tests/e2e-pay-challenge.cjs
const http = require('node:http');
const { readFileSync } = require('node:fs');
const { chromium, devices } = require('playwright');

const URL = process.env.E2E_URL ?? 'http://localhost:8787';
const MOCK_PORT = 3199;
const SHOTS = process.env.E2E_SHOTS;
const LOG = process.env.SERVER_LOG;
const step = (m) => console.log('✓', m);

// ---- Stand-in for Moyasar's invoices API and hosted payment page ----
const invoices = new Map();
let webhooksSent = 0;
const KEY = 'sk_test_mock_123456';
const mock = http.createServer(async (req, res) => {
  const u = new globalThis.URL(req.url, `http://localhost:${MOCK_PORT}`);
  const authed = req.headers.authorization === `Basic ${Buffer.from(`${KEY}:`).toString('base64')}`;
  const send = (status, body, type = 'application/json') => { res.writeHead(status, { 'Content-Type': type }); res.end(type === 'application/json' ? JSON.stringify(body) : body); };
  const readBody = () => new Promise((r) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => r(d)); });
  if (u.pathname.startsWith('/v1/') && !authed) return send(401, { message: 'Invalid authorization credentials' });
  if (req.method === 'GET' && u.pathname === '/v1/invoices') return send(200, { invoices: [] });
  if (req.method === 'POST' && u.pathname === '/v1/invoices') {
    const b = JSON.parse(await readBody());
    const id = `inv_${invoices.size + 1}`;
    invoices.set(id, { id, status: 'initiated', amount: b.amount, currency: b.currency, metadata: b.metadata, success_url: b.success_url, callback_url: b.callback_url });
    return send(201, { id, status: 'initiated', url: `http://localhost:${MOCK_PORT}/checkout/${id}` });
  }
  const inv = u.pathname.match(/^\/v1\/invoices\/(.+)$/);
  if (req.method === 'GET' && inv) return invoices.has(inv[1]) ? send(200, invoices.get(inv[1])) : send(404, { message: 'not found' });
  const page = u.pathname.match(/^\/checkout\/([^/]+)$/);
  if (req.method === 'GET' && page) {
    const i = invoices.get(page[1]);
    return send(200, `<!doctype html><meta charset="utf-8"><h1>Mock Moyasar</h1><p>${i.amount / 100} ${i.currency}</p>
      <form method="post" action="/checkout/${i.id}/pay"><button>Pay now</button></form>`, 'text/html');
  }
  const pay = u.pathname.match(/^\/checkout\/([^/]+)\/pay$/);
  if (req.method === 'POST' && pay) {
    const i = invoices.get(pay[1]);
    i.status = 'paid';
    // Moyasar notifies the callback url, and sends the payer back to success_url.
    fetch(i.callback_url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: i.id, status: 'paid' }) })
      .then(() => webhooksSent++).catch(() => {});
    res.writeHead(303, { Location: `${i.success_url}&id=${i.id}&status=paid` });
    return res.end();
  }
  send(404, { message: 'no route' });
});

(async () => {
  await new Promise((r) => mock.listen(MOCK_PORT, r));
  const browser = await chromium.launch();
  const phone = async () => (await browser.newContext({ ...devices['Pixel 7'], locale: 'ar' })).newPage();
  const shot = async (p, name) => { if (SHOTS) { await p.waitForTimeout(900); await p.screenshot({ path: `${SHOTS}/${name}.png` }); } };

  // ---- Owner connects the payment gateway from the admin panel ----
  const adm = await phone();
  await adm.goto(`${URL}/admin`);
  await adm.getByLabel('كلمة المرور').fill('test-pass');
  await adm.getByRole('button', { name: 'دخول' }).click();
  await adm.getByRole('tab', { name: 'الربح والاشتراك' }).click();
  await adm.getByRole('switch', { name: /إنشاء الغرفة يحتاج حساباً/ }).check();
  await adm.getByLabel(/عدد الألعاب المجانية/).fill('1');
  await adm.getByLabel(/نص السعر/).fill('19 ريال شهرياً');
  await adm.getByRole('button', { name: 'حفظ التغييرات' }).click();
  await adm.getByText('تم الحفظ').waitFor();
  await adm.getByRole('tab', { name: 'بوابة الدفع' }).click();
  await adm.getByTestId('pay-status').getByText('غير مفعّل').waitFor();
  await adm.getByRole('radio', { name: /ميسّر/ }).click();
  await adm.getByLabel('المفتاح السري (Secret Key)').fill('sk_test_wrong_key');
  await adm.getByLabel('رابط اللعبة العام').fill('');
  await adm.getByRole('button', { name: 'حفظ', exact: true }).click();
  await adm.getByText('✅ تم الحفظ').waitFor();
  await adm.getByRole('button', { name: 'اختبار الاتصال' }).click();
  await adm.getByText('المفتاح السري مرفوض').waitFor();
  step('wrong key: "test connection" says the key is rejected');
  await adm.getByLabel('المفتاح السري (Secret Key)').fill(KEY);
  await adm.getByRole('button', { name: 'حفظ', exact: true }).click();
  await adm.getByText('✅ تم الحفظ').waitFor();
  await adm.getByRole('button', { name: 'اختبار الاتصال' }).click();
  await adm.getByText('الاتصال يعمل والمفتاح مقبول').waitFor();
  await adm.getByTestId('pay-status').getByText('الدفع الإلكتروني مفعّل').waitFor();
  const panelText = await adm.locator('main').innerText();
  if (panelText.includes(KEY)) throw new Error('secret key shown in full in the panel');
  await shot(adm, '23-admin-payments');
  step('right key: connection works, payments on, key shown masked only');

  // ---- A player pays and is subscribed automatically ----
  const a = await phone();
  await a.goto(URL);
  await a.getByLabel('اسمك').fill('سارة');
  await a.getByRole('button', { name: 'إنشاء غرفة جديدة' }).click();
  await a.getByLabel('البريد الإلكتروني').fill('sara@example.com');
  await a.getByRole('button', { name: 'أرسل رمز الدخول' }).click();
  await a.getByLabel('رمز الدخول').waitFor();
  await a.waitForTimeout(300);
  const code = readFileSync(LOG, 'utf8').split('\n').filter((l) => l.includes('[login code] sara@example.com:')).at(-1).split(': ').at(-1).trim();
  await a.getByLabel('رمز الدخول').fill(code);
  await a.getByTestId('signin').getByRole('button', { name: 'دخول', exact: true }).click();
  await a.getByTestId('account-bar').getByRole('button', { name: /اشترك/ }).click();
  // No prices set by the owner: the suggested plans, with the month chosen.
  await a.getByTestId('plan-month').getByText('29 ريال').waitFor();
  await a.getByRole('radio', { name: /شهر/, checked: true }).waitFor();
  await shot(a, '24-paywall-checkout');
  await a.getByTestId('pay').click();
  await a.getByText('Mock Moyasar').waitFor({ timeout: 8000 }).catch(async () => { throw new Error('checkout did not open: ' + (await a.locator('.paywall').innerText())); });
  if ((await a.content()).indexOf('29 SAR') < 0) throw new Error('wrong amount on the payment page');
  await a.getByRole('button', { name: 'Pay now' }).click();
  await a.getByText('تم الدفع وتفعيل اشتراكك').waitFor();
  await a.getByTestId('account-bar').getByText('⭐ مشترك').waitFor();
  step('player pays on the provider page, comes back subscribed (verified with the provider)');

  await adm.getByRole('tab', { name: 'نظرة عامة' }).click();
  await adm.getByRole('tab', { name: 'بوابة الدفع' }).click();
  await adm.getByText('✅ مدفوع').waitFor();
  await adm.getByRole('tab', { name: 'نظرة عامة' }).click();
  await adm.getByText('الإيراد (SAR)').waitFor();
  step('admin panel lists the payment and the revenue');

  // Forged webhook claiming another order was paid changes nothing
  const forged = await fetch(`${URL}/api/pay/webhook/moyasar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: 'inv_999', status: 'paid', metadata: { order_id: 'ord_forged' } }) });
  if (forged.status !== 200) throw new Error('webhook endpoint should always answer 200');
  const bogus = await fetch(`${URL}/pay/return?order=ord_forged`, { redirect: 'manual' });
  if (!String(bogus.headers.get('location')).includes('pay=failed')) throw new Error('unknown order must fail');
  step('forged webhook / return links are ignored');

  // ---- Challenge mode on phones + TV ----
  await a.getByRole('button', { name: 'إنشاء غرفة جديدة' }).click();
  await a.getByTestId('room-code').waitFor({ timeout: 8000 }).catch(async () => {
    if (process.env.DEBUG_SHOT) await a.screenshot({ path: process.env.DEBUG_SHOT });
    throw new Error('room not created: ' + (await a.locator('main').innerText()).slice(0, 400));
  });
  const room = (await a.getByTestId('room-code').textContent()).trim();
  await a.getByRole('radio', { name: /تحدي الصندوق الواحد/ }).click();
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'ar' })).newPage();
  await tv.goto(`${URL}/tv?room=${room}`); // a /tv?room= link starts showing the room by itself
  const b = await phone(), c = await phone();
  for (const [p, n] of [[b, 'فهد'], [c, 'نورة']]) {
    await p.goto(`${URL}/?room=${room}`);
    await p.getByLabel('اسمك').fill(n);
    await p.getByRole('button', { name: 'دخول' }).click();
    await p.getByRole('radio', { name: /تحدي الصندوق الواحد/, checked: true }).waitFor();
    await p.getByRole('button', { name: /أنا جاهز/ }).click();
  }
  await shot(b, '25-lobby-modes');
  await a.getByRole('button', { name: 'ابدأ اللعبة 🚀' }).click();
  await a.getByTestId('mystery-box').waitFor();
  if (await a.getByText('خبّئ شيئاً في صندوقك').count()) throw new Error('challenge mode should skip hiding');
  step('challenge mode: host picks it, everyone sees it, play starts with no hiding');

  // Turn 1 (سارة): asks, guesses wrong → loses her next turn
  await a.getByLabel('سؤالك').fill('هل هو حيوان');
  await a.getByRole('button', { name: 'اسأل' }).click();
  await a.getByRole('button', { name: /نعم$/ }).click();
  await tv.locator('.tv-challenge .answer-bubble').getByText('نعم').waitFor();
  await a.getByRole('button', { name: '🎯 خمّن الصندوق' }).click();
  await a.getByLabel('اكتب تخمينك…').fill('كلب');
  await a.locator('.picker').getByRole('button', { name: /خمّن/ }).click();
  await b.getByText('دورك!').waitFor();
  await b.getByText('كلب · سارة').waitFor();
  await tv.locator('.turn-order li.skip').getByText('سارة').waitFor();
  await shot(tv, '26-tv-challenge');
  step('wrong guess: everyone sees it, the guesser is marked to lose their next turn');

  // Turn 2 (فهد) asks and passes; turn 3 (نورة) asks and passes; سارة is skipped → فهد again
  await b.getByLabel('سؤالك').fill('هل هو اليف');
  await b.getByRole('button', { name: 'اسأل' }).click();
  await b.getByRole('button', { name: /نعم$/ }).click();
  await shot(b, '27-challenge-phone');
  await b.getByRole('button', { name: '⏭️ مرّر الدور' }).click();
  await c.getByLabel('سؤالك').fill('هل له فرو');
  await c.getByRole('button', { name: 'اسأل' }).click();
  await c.getByRole('button', { name: /نعم$/ }).click();
  await c.getByRole('button', { name: '⏭️ مرّر الدور' }).click();
  await b.getByText('دورك!').waitFor();
  step('turn order respected and the wrong guesser\'s turn was skipped');

  await b.getByLabel('سؤالك').fill('هل يصدر صوت');
  await b.getByRole('button', { name: 'اسأل' }).click();
  await b.getByRole('button', { name: /نعم$/ }).click();
  await b.getByRole('button', { name: '🎯 خمّن الصندوق' }).click();
  await b.getByLabel('اكتب تخمينك…').fill('قطه');
  await b.locator('.picker').getByRole('button', { name: /خمّن/ }).click();
  for (const p of [a, b, c]) await p.getByTestId('winner').getByText(/الفائز بتخمين الصندوق:.*فهد/).waitFor();
  await a.getByTestId('mystery-reveal').getByText('قطة').waitFor();
  await tv.getByText(/الفائز بتخمين الصندوق:.*فهد/).waitFor();
  await shot(a, '28-challenge-results');
  await shot(tv, '29-tv-challenge-results');
  step('first correct guess wins; the box opens on phones and TV');

  await browser.close();
  mock.close();
  console.log(`E2E pay + challenge passed (webhooks sent: ${webhooksSent})`);
})().catch((err) => {
  console.error('E2E pay + challenge failed:', err.message);
  process.exit(1);
});
