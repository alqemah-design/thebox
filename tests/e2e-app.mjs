// The phone app's server side and screens, against wrangler dev on a fresh database with:
//   --var ADMIN_PASSWORD:test-pass --var REQUIRE_ACCOUNT:true --var FREE_GAMES:1 --var ROOMS_PER_IP:10000
//   --var ALLOW_TEST_HOOKS:1 --var REVENUECAT_WEBHOOK_SECRET:rc-test-secret --var REVENUECAT_API_KEY:sk_test_key
//   --var REVENUECAT_API_BASE:http://localhost:3799 --var APPLE_TEAM_ID:ABCDE12345
//   --var ANDROID_CERT_SHA256:<32 bytes as AA:BB:…> --var REVIEW_LOGIN:review@albox.fun:246810
// and SERVER_LOG = wrangler's log (for the sign-in codes). A stand-in for RevenueCat's API runs on 3799.
// The app's screens are shown in Chromium with window.__ALBOX_TEST_PLATFORM__ (still talking to this server).
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const WebSocket = require('ws');

const URL_BASE = process.env.E2E_URL ?? 'http://localhost:8787';
const LOG = process.env.SERVER_LOG;
const SHOTS = process.env.E2E_SHOTS;
const SECRET = 'rc-test-secret';
const FINGERPRINT = Array.from({ length: 32 }, (_, i) => (i * 7 + 16).toString(16).toUpperCase().padStart(2, '0')).join(':');

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ' — ' + JSON.stringify(detail).slice(0, 400) : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 15_000) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await sleep(200);
  }
};

const rpc = async (event, body = {}, origin) => {
  const res = await fetch(`${URL_BASE}/api/rpc/${event}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) }, body: JSON.stringify(body) });
  return res.json();
};
const admin = async (path, { method = 'GET', body, token } = {}) => {
  const res = await fetch(`${URL_BASE}/api/admin${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return res.json();
};
const codeFor = (email) => readFileSync(LOG, 'utf8').split('\n').filter((l) => l.includes(`[login code] ${email}:`)).at(-1)?.split(': ').at(-1).trim();
async function signIn(email) {
  const sent = await rpc('auth:request-code', { email });
  if (!sent.ok) throw new Error(`code for ${email}: ${sent.error}`);
  await until(`code for ${email}`, () => !!codeFor(email));
  const v = await rpc('auth:verify', { email, code: codeFor(email) });
  if (!v.ok) throw new Error(`verify ${email}: ${v.error}`);
  return v.token;
}
const hook = async (event, auth = SECRET) => {
  const res = await fetch(`${URL_BASE}/api/app/revenuecat`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) }, body: JSON.stringify({ api_version: '1.0', event }) });
  return { status: res.status, ...(await res.json().catch(() => ({}))) };
};
const purchase = (over) => ({
  type: 'NON_RENEWING_PURCHASE', id: `evt_${Math.random()}`, store: 'APP_STORE', environment: 'PRODUCTION', currency: 'SAR',
  price_in_purchased_currency: 29.99, purchased_at_ms: Date.now(), ...over,
});

// ---- A stand-in for RevenueCat's REST API (customer records) ----
const rcCalls = [];
const records = new Map();
const rc = createServer((req, res) => {
  rcCalls.push(`${req.method} ${req.url} ${req.headers.authorization}`);
  const id = decodeURIComponent(req.url.split('/').at(-1));
  if (req.headers.authorization !== 'Bearer sk_test_key') return res.writeHead(401).end('{}');
  if (req.method === 'DELETE') return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ app_user_id: id, deleted: true }));
  res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(records.get(id) ?? { subscriber: { non_subscriptions: {} } }));
});
await new Promise((r) => rc.listen(3799, r));

// ---- CORS: only the app's two origins ----
for (const origin of ['capacitor://localhost', 'https://localhost']) {
  const pre = await fetch(`${URL_BASE}/api/rpc/app:config`, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } });
  check(`CORS preflight for ${origin}`, pre.status === 204 && pre.headers.get('access-control-allow-origin') === origin && /POST/.test(pre.headers.get('access-control-allow-methods') ?? '') && /content-type/i.test(pre.headers.get('access-control-allow-headers') ?? ''));
  const res = await fetch(`${URL_BASE}/api/rpc/app:config`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{}' });
  check(`the app (${origin}) may read the answers`, res.headers.get('access-control-allow-origin') === origin && (await res.json()).ok);
}
const health = await fetch(`${URL_BASE}/health`, { headers: { Origin: 'capacitor://localhost' } });
check('/health (the offline check) is readable from the app', health.headers.get('access-control-allow-origin') === 'capacitor://localhost');
const evilPre = await fetch(`${URL_BASE}/api/rpc/app:config`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' } });
const evil = await fetch(`${URL_BASE}/api/rpc/app:config`, { method: 'POST', headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' }, body: '{}' });
check('other origins get no CORS', !evilPre.headers.get('access-control-allow-origin') && !evil.headers.get('access-control-allow-origin'));
const plain = await fetch(`${URL_BASE}/api/rpc/app:config`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
check('the website (same origin) is answered as before', !plain.headers.get('access-control-allow-origin') && (await plain.json()).ok);
// The results-picture counters (share card) are sent from the app too.
const ev = await fetch(`${URL_BASE}/api/event`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'capacitor://localhost' }, body: JSON.stringify({ name: 'share_opened' }) });
check('share-card counters are accepted from the app', ev.ok && ev.headers.get('access-control-allow-origin') === 'capacitor://localhost', ev.status);

// ---- The room socket accepts the app's origins only ----
const made = await (await fetch(`${URL_BASE}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();
const socketOpens = (origin) => new Promise((resolve) => {
  const ws = new WebSocket(`${URL_BASE.replace(/^http/, 'ws')}/ws?code=${made.code ?? 'ABCD'}`, { headers: { Origin: origin } });
  ws.on('open', () => { ws.close(); resolve(true); });
  ws.on('unexpected-response', () => resolve(false));
  ws.on('error', () => resolve(false));
});
// Rooms need an account here (REQUIRE_ACCOUNT): use a signed-in host to make one.
const hostToken = await signIn('host@example.com');
const room = await (await fetch(`${URL_BASE}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountToken: hostToken }) })).json();
made.code = room.code;
check('a room for the socket checks', /^[A-Z]{4}$/.test(room.code ?? ''), room);
check('the socket opens from capacitor://localhost', await socketOpens('capacitor://localhost'));
check('the socket opens from https://localhost', await socketOpens('https://localhost'));
check('the socket refuses another site', !(await socketOpens('https://evil.example')));

// ---- Invite links: Universal Links and App Links files ----
const aasa = await fetch(`${URL_BASE}/.well-known/apple-app-site-association`);
const aasaBody = await aasa.json();
check('apple-app-site-association is JSON with the invite path only', aasa.status === 200 && /application\/json/.test(aasa.headers.get('content-type') ?? '')
  && aasaBody.applinks.details[0].appIDs[0] === 'ABCDE12345.fun.albox.app'
  && JSON.stringify(aasaBody.applinks.details[0].components) === JSON.stringify([{ '/': '/', '?': { room: '????' }, comment: 'دعوة إلى غرفة' }]), aasaBody);
const links = await fetch(`${URL_BASE}/.well-known/assetlinks.json`);
const linksBody = await links.json();
check('assetlinks.json names the app and its certificate', links.status === 200 && /application\/json/.test(links.headers.get('content-type') ?? '')
  && linksBody[0].target.package_name === 'fun.albox.app' && linksBody[0].target.sha256_cert_fingerprints[0] === FINGERPRINT, linksBody);
check('other .well-known paths stay static (404)', (await fetch(`${URL_BASE}/.well-known/nothing.txt`)).status === 404);

// ---- The owner sets the store product ids and RevenueCat's public keys ----
const { token: adminToken } = await admin('/login', { method: 'POST', body: { password: 'test-pass' } });
const bad = await admin('/settings', { method: 'PUT', token: adminToken, body: { iapAppleKey: 'goog_wrongstore123' } });
check('a wrong public key is refused', !bad.ok && /appl_/.test(bad.error ?? ''), bad);
const saved = await admin('/settings', {
  method: 'PUT', token: adminToken, body: {
    plans: { month: { enabled: true, price: 29, apple: 'fun.albox.month', google: 'month' }, year: { enabled: true, price: 149, apple: 'fun.albox.year', google: 'year' } },
    packs: { football: { enabled: true, price: 19, apple: 'fun.albox.football', google: 'football' } },
    footballEnabled: true, footballPaidOnly: true,
    iapAppleKey: 'appl_TestPublicKey123', iapGoogleKey: 'goog_TestPublicKey456',
  },
});
check('store ids and keys saved', saved.ok && saved.settings.iapAppleKey === 'appl_TestPublicKey123', saved.error);
const config = await rpc('app:config', {});
check('the app gets the public keys and each product id', config.config.store?.apple === 'appl_TestPublicKey123' && config.config.store?.google === 'goog_TestPublicKey456'
  && config.config.offer.plans.find((p) => p.id === 'month')?.store.apple === 'fun.albox.month' && config.config.offer.packs.find((p) => p.section === 'football')?.store.google === 'football', config.config.store);

// ---- The App Review account: a fixed code, no email ----
const reviewSent = await rpc('auth:request-code', { email: 'Review@albox.fun' });
check('review account: «send code» answers without sending', reviewSent.ok && !readFileSync(LOG, 'utf8').includes('[login code] review@albox.fun'), reviewSent);
check('review account: a wrong code is refused', !(await rpc('auth:verify', { email: 'review@albox.fun', code: '000000' })).ok);
const reviewer = await rpc('auth:verify', { email: 'review@albox.fun', code: '246810' });
check('review account: the fixed code signs in', reviewer.ok && reviewer.account.email === 'review@albox.fun', reviewer);
check('review account: other emails still need their emailed code', !(await rpc('auth:verify', { email: 'someone@example.com', code: '246810' })).ok);

// ---- A player's anonymous id at RevenueCat ----
const email = 'player@example.com';
const token = await signIn(email);
const id1 = await rpc('app:identity', { accountToken: token });
const id2 = await rpc('app:identity', { accountToken: token });
check('app:identity: one random id per account', id1.ok && /^u_[0-9a-f]{24}$/.test(id1.appUserId) && id2.appUserId === id1.appUserId, id1);
check('app:identity needs a signed-in account', !(await rpc('app:identity', { accountToken: 'nope' })).ok);
const appUserId = id1.appUserId;
const account = async () => (await rpc('app:config', { accountToken: token })).account;

// ---- The webhook ----
check('webhook: no secret → 401', (await hook(purchase({ app_user_id: appUserId, product_id: 'fun.albox.month', transaction_id: 't-month' }), null)).status === 401);
check('webhook: wrong secret → 401', (await hook(purchase({ app_user_id: appUserId, product_id: 'fun.albox.month', transaction_id: 't-month' }), 'Bearer nope')).status === 401);
check('the account is not paid yet', (await account()).paid === false);
const month = await hook(purchase({ app_user_id: appUserId, product_id: 'fun.albox.month', transaction_id: 't-month' }));
check('webhook: a month bought in the App Store is given', month.status === 200 && month.result === 'granted' && (await account()).paid === true, month);
const until1 = (await account()).paidUntil;
const again = await hook(purchase({ app_user_id: appUserId, product_id: 'fun.albox.month', transaction_id: 't-month' }));
check('webhook: the same transaction again gives nothing more', again.result === 'already' && (await account()).paidUntil === until1, again);
check('webhook: about 30 days', Math.abs(until1 - Date.now() - 30 * 86_400_000) < 120_000, until1);
const pack = await hook(purchase({ app_user_id: appUserId, product_id: 'football', store: 'PLAY_STORE', transaction_id: 'GPA.1111', environment: 'SANDBOX' }));
check('webhook: a Google Play test purchase of a pack is given', pack.result === 'granted' && (await account()).packs.includes('football'), pack);
check('webhook: unknown product', (await hook(purchase({ app_user_id: appUserId, product_id: 'nothing', transaction_id: 't-x' }))).result === 'unknown product');
check('webhook: unknown user', (await hook(purchase({ app_user_id: 'u_000000000000000000000000', product_id: 'fun.albox.month', transaction_id: 't-y' }))).result === 'unknown user');
check('webhook: the test event', (await hook({ type: 'TEST', id: 'e', store: 'APP_STORE' })).result === 'test');
const refund = await hook({ type: 'CANCELLATION', cancel_reason: 'CUSTOMER_SUPPORT', store: 'PLAY_STORE', transaction_id: 'GPA.1111', app_user_id: appUserId, product_id: 'football' });
check('webhook: a refund takes the pack back', refund.result === 'refunded' && !(await account()).packs.includes('football'), refund);
const sales = await admin('/payments', { token: adminToken });
const orders = sales.orders ?? sales.recent ?? [];
const monthOrder = orders.find((o) => o.orderId === 'ios_t-month');
const packOrder = orders.find((o) => o.orderId === 'gp_GPA.1111');
check('the orders are in the sales list (store, price, the test one at 0, the refund)', monthOrder?.provider === 'app_store' && monthOrder.amountMinor === 2999 && monthOrder.status === 'paid'
  && packOrder?.provider === 'play_store' && packOrder.amountMinor === 0 && packOrder.status === 'refunded', { monthOrder, packOrder, keys: Object.keys(sales) });

// ---- «استعادة المشتريات»: RevenueCat's record has a purchase the webhook never told us about ----
records.set(appUserId, { subscriber: { non_subscriptions: { 'fun.albox.football': [{ id: 'rc9', store_transaction_id: '2000000555', store: 'app_store', purchase_date: new Date().toISOString(), is_sandbox: false }] } } });
const restored = await rpc('app:restore', { accountToken: token });
check('app:restore gives the missed purchase', restored.ok && restored.checked && restored.granted === 1 && restored.account.packs.includes('football'), restored);
const restored2 = await rpc('app:restore', { accountToken: token });
check('app:restore again gives nothing twice', restored2.ok && restored2.granted === 0, restored2);
check('RevenueCat was asked with the secret key', rcCalls.some((c) => c.startsWith(`GET /v1/subscribers/${appUserId} Bearer sk_test_key`)), rcCalls);

// ---- The app's screens (iPhone), in the browser ----
const browser = await chromium.launch();
const errors = [];
const newerServer = (page) => page.route('**/api/rpc/app:config', async (route) => {
  const res = await route.fetch();
  const body = await res.json();
  await route.fulfill({ response: res, json: { ...body, version: 'newer-test-version' } });
});
const appPage = async (tok, platform = 'ios') => {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' });
  await ctx.addInitScript(([t, p]) => {
    if (p) window.__ALBOX_TEST_PLATFORM__ = p;
    localStorage.setItem('alsundooq:tour-seen', '1');
    if (t) localStorage.setItem('alsundooq:account', t);
  }, [tok, platform]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(URL_BASE);
  return page;
};

const app = await appPage(token);
await app.getByTestId('account-bar').waitFor();
check('app: no TV-screen button and no «install» button', (await app.locator('a[href="/tv"]').count()) === 0 && (await app.getByText('ثبّت اللعبة').count()) === 0);
// The app's home is short: logo, title, buttons with «؟»; the long text and questions stay on the website.
check('app: short home (no long text, prices, questions or site links)', await app.getByTestId('app-hero').isVisible()
  && (await app.locator('#faq').count()) === 0 && (await app.getByTestId('hero-price').count()) === 0
  && (await app.locator('.hero-tagline').count()) === 0 && (await app.locator('.landing-footer').count()) === 0);
check('app: the footer has privacy and «راسلنا»', await app.getByTestId('app-footer').getByRole('link', { name: 'الخصوصية والشروط' }).isVisible()
  && await app.getByTestId('app-footer').getByRole('link', { name: 'راسلنا' }).isVisible());
const helps = app.getByTestId('help-btn');
check('app: «؟» beside «إنشاء غرفة جديدة» and beside «دخول»', (await helps.count()) === 2);
await helps.first().click();
check('app: «؟» opens its explanation', /رابط دعوة/.test(await app.getByTestId('help-text').innerText()) && (await helps.first().getAttribute('aria-expanded')) === 'true');
await helps.first().click();
check('app: pressing «؟» again closes it', (await app.getByTestId('help-text').count()) === 0);
await app.getByTestId('app-how').click();
check('app: «كيف نلعب» opens the short tour', await app.getByTestId('tour').isVisible());
await app.getByTestId('tour').getByRole('button', { name: 'تخطّي' }).click();
await app.getByTestId('tour').waitFor({ state: 'detached' });
// A new version on the server never shows «حدّث الآن» in the app: reloading shows the same files.
const appNewer = await appPage(token);
await newerServer(appNewer);
await appNewer.reload();
await appNewer.getByTestId('account-bar').waitFor();
await sleep(1500);
check('app: no «نسخة جديدة» banner when the server is newer', (await appNewer.getByTestId('update-banner').count()) === 0);
await appNewer.context().close();
check('app: privacy link and «حذف الحساب» in the account bar', await app.getByTestId('account-bar').getByRole('link', { name: 'الخصوصية' }).isVisible() && await app.getByTestId('delete-account').isVisible());
await app.getByTestId('account-bar').getByRole('button', { name: /جدّد|اشترك/ }).click();
const wall = app.getByTestId('paywall');
await wall.waitFor();
check('app: the store purchase screen, not the web one', (await wall.getAttribute('data-store')) === 'ios');
check('app: no web payment, gifts, gift codes or discount codes', (await wall.getByTestId('pay').count()) === 0 && (await wall.getByText('هدية').count()) === 0
  && (await wall.getByText('كود خصم').count()) === 0 && (await wall.getByTestId('redeem-open').count()) === 0);
check('app: «استعادة المشتريات», privacy and the App Store terms', await wall.getByTestId('store-restore').isVisible() && await wall.getByRole('link', { name: 'الخصوصية والشروط' }).isVisible()
  && (await wall.getByRole('link', { name: /EULA/ }).getAttribute('href'))?.includes('apple.com/legal'));
check('app: the plans with a store id are offered', await wall.getByTestId('store-month').isVisible() && await wall.getByTestId('store-year').isVisible());
// No store in a browser: the screen says so instead of breaking.
await until('the store message', async () => (await wall.getByRole('alert').count()) > 0 || (await wall.getByTestId('store-buy').isDisabled()));
check('app: without a store the buy button stays off', await wall.getByTestId('store-buy').isDisabled());
if (SHOTS) await wall.screenshot({ path: `${SHOTS}/app-paywall.png` });
await wall.getByTestId('store-restore').click();
await until('restore answered', async () => (await wall.getByRole('status').count()) > 0);
check('app: «استعادة المشتريات» says the purchases are on the account', /مفعّلة/.test(await wall.getByRole('status').innerText()));
await wall.getByRole('button', { name: 'رجوع' }).click();

// The website keeps everything (search engines read it).
const site = await (await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' })).newPage();
await site.addInitScript(() => localStorage.setItem('alsundooq:tour-seen', '1'));
await newerServer(site);
await site.goto(URL_BASE);
await site.locator('#faq').waitFor();
await site.getByTestId('update-banner').waitFor();
check('website: a newer server still shows «حدّث الآن»', await site.getByTestId('update-banner').isVisible());
check('website: full home with questions and footer, no «؟» buttons', (await site.locator('.landing-footer').count()) === 1 && (await site.getByTestId('app-hero').count()) === 0
  && (await site.getByTestId('help-btn').count()) === 0);
await site.context().close();

// The owner's pages are not in the app.
const adminInApp = await appPage(null);
await adminInApp.goto(`${URL_BASE}/admin`);
await adminInApp.waitForLoadState('networkidle');
check('app: /admin and /setup are not there', (await adminInApp.getByLabel('كلمة المرور').count()) === 0 && /غير موجودة|404/.test(await adminInApp.locator('body').innerText()));
await adminInApp.goto(`${URL_BASE}/setup`);
await adminInApp.waitForLoadState('networkidle');
check('app: /setup shows the not-found page', /غير موجودة|404/.test(await adminInApp.locator('body').innerText()));

// iOS reports «connected» when the app starts, and can report a brief «disconnected» on coming back to
// the front: with the server reachable, neither may show the offline screen, not even for a moment.
await app.evaluate(() => {
  sessionStorage.removeItem('offline-seen');
  new MutationObserver(() => { if (document.querySelector('[data-testid="offline"]')) sessionStorage.setItem('offline-seen', '1'); })
    .observe(document.body, { childList: true, subtree: true });
  window.dispatchEvent(new Event('online'));
  window.dispatchEvent(new Event('offline'));
  window.dispatchEvent(new Event('online'));
});
await sleep(1500);
await app.getByTestId('account-bar').waitFor(); // (the old code reloaded the page here)
check('app: «connected» or a brief «disconnected» with the server reachable shows nothing', !(await app.evaluate(() => sessionStorage.getItem('offline-seen'))));

// Offline: a calm screen with «حاول مرة أخرى», gone once the internet is back.
await app.context().setOffline(true);
await app.evaluate(() => window.dispatchEvent(new Event('offline')));
await app.getByTestId('offline').waitFor();
check('app: the offline screen', /ما فيه اتصال/.test(await app.getByTestId('offline').innerText()));
if (SHOTS) await app.screenshot({ path: `${SHOTS}/app-offline.png` });
await app.getByTestId('offline-retry').click();
await until('still offline', async () => (await app.getByTestId('offline-retry').isEnabled()));
check('app: still offline after «حاول مرة أخرى» without internet', await app.getByTestId('offline').isVisible());
// Back online: the page reloads by itself; «حاول مرة أخرى» also works if the event is missed.
await app.context().setOffline(false);
await app.getByTestId('offline-retry').click({ timeout: 3000 }).catch(() => {});
await until('back online', async () => (await app.getByTestId('offline').count()) === 0);
await app.getByTestId('account-bar').waitFor();
check('app: back online, the game is back', await app.getByTestId('account-bar').isVisible());

// Deleting the account from the app.
await app.getByTestId('delete-account').click();
const dialog = app.getByTestId('delete-dialog');
await dialog.waitFor();
check('app: deleting asks to type «حذف»', await dialog.getByTestId('delete-go').isDisabled());
if (SHOTS) { await sleep(400); await app.screenshot({ path: `${SHOTS}/app-delete.png` }); }
await dialog.getByTestId('delete-confirm').fill('حذف');
await dialog.getByTestId('delete-go').click();
await until('account gone', async () => (await app.getByTestId('account-bar').count()) === 0);
check('app: the account is deleted and signed out', (await rpc('app:config', { accountToken: token })).account === null && (await app.evaluate(() => localStorage.getItem('alsundooq:account'))) === null);
check('the server forgets its RevenueCat id (a later webhook has no user)', (await hook(purchase({ app_user_id: appUserId, product_id: 'fun.albox.month', transaction_id: 't-late' }))).result === 'unknown user');
await until('RevenueCat customer deleted', async () => rcCalls.some((c) => c.startsWith(`DELETE /v1/subscribers/${appUserId}`)));
check('the customer is deleted at RevenueCat too', true);
const after = await admin('/payments', { token: adminToken });
const kept = (after.orders ?? after.recent ?? []).find((o) => o.orderId === 'ios_t-month');
check('payment records stay, without the email', kept && kept.email.startsWith('deleted-') && kept.amountMinor === 2999, kept);
check('account:delete needs «حذف»', (await rpc('account:delete', { accountToken: hostToken, confirm: 'نعم' })).ok === false && (await rpc('app:config', { accountToken: hostToken })).account?.email === 'host@example.com');

// ---- The website is unchanged ----
const web = await appPage(hostToken, null);
await web.getByTestId('account-bar').waitFor();
check('website: TV-screen button, no «حذف الحساب»', (await web.locator('a[href="/tv"]').count()) > 0 && (await web.getByTestId('delete-account').count()) === 0);
await web.getByTestId('account-bar').getByRole('button', { name: /جدّد|اشترك/ }).count().then(async (n) => {
  if (!n) return check('website: no subscribe button without a payment provider (as before)', true);
  await web.getByTestId('account-bar').getByRole('button', { name: /جدّد|اشترك/ }).click();
  check('website: the web paywall', (await web.getByTestId('paywall').getAttribute('data-store')) === null);
});
await web.goto(`${URL_BASE}/admin`);
check('website: /admin is there', await web.getByLabel('كلمة المرور').waitFor({ timeout: 15_000 }).then(() => true, () => false));


// ---- «📱 التطبيق» in the panel: the same three values without Cloudflare (the panel's wins) ----
const put = (body) => admin('/settings', { method: 'PUT', body, token: adminToken });
const aasaTeam = async () => (await (await fetch(`${URL_BASE}/.well-known/apple-app-site-association`)).json()).applinks?.details?.[0]?.appIDs?.[0];
const printsNow = async () => (await (await fetch(`${URL_BASE}/.well-known/assetlinks.json`)).json())[0]?.target?.sha256_cert_fingerprints;
check('panel: a wrong Team ID is refused', !(await put({ appleTeamId: 'SHORT' })).ok);
check('panel: a wrong fingerprint is refused', !(await put({ androidCertSha256: 'AB:CD' })).ok);
check('panel: a wrong reviewer code is refused', !(await put({ reviewCode: '12ab' })).ok);
check('panel: the overview says the three are also set in Cloudflare',
  JSON.stringify((await admin('/overview', { token: adminToken })).checks?.appVars) === JSON.stringify({ reviewLogin: true, appleTeamId: true, androidCert: true }));
await web.getByLabel('كلمة المرور').fill('test-pass');
await web.getByRole('button', { name: /دخول/ }).click();
await web.getByRole('tab', { name: '📱 التطبيق' }).click();
const keyStatus = web.getByTestId('key-status');
check('panel tab: each value works from Cloudflare until saved here', (await keyStatus.allInnerTexts()).every((t) => t.includes('من متغير في Cloudflare')), await keyStatus.allInnerTexts());
// The reviewers' account, from the tab.
await web.getByTestId('review-email').fill('store-review@albox.fun');
await web.getByTestId('review-random').click();
const panelCode = await web.getByTestId('review-code').inputValue();
check('panel tab: «🎲 رمز عشوائي» gives 6 digits', /^\d{6}$/.test(panelCode), panelCode);
await web.getByTestId('review-save').click();
await web.getByText('✅ حُفظ حساب المراجعين').waitFor();
// The status line follows once the panel reloads its overview after the save.
const fromPanel = await keyStatus.first().getByText(/من هذه الصفحة/).waitFor({ timeout: 5000 }).then(() => true, () => false);
check('panel tab: the reviewer now works from the panel', fromPanel, await keyStatus.first().innerText());
// («send code» for the reviewer is checked above with the Cloudflare one; codes are limited to 3 a minute.)
const inNew = await rpc('auth:verify', { email: 'store-review@albox.fun', code: panelCode });
check('panel reviewer: the panel code signs in', inNew.ok && inNew.account.email === 'store-review@albox.fun', inNew);
check('panel reviewer: replaces the Cloudflare one', !(await rpc('auth:verify', { email: 'review@albox.fun', code: '246810' })).ok);
// Apple and Android, from the tab.
await web.getByTestId('apple-team').fill('zyxwv98765');
await web.getByTestId('apple-save').click();
await web.getByText('✅ حُفظ رقم فريق Apple').waitFor();
check('panel tab: the Team ID is used at once (upper case)', (await aasaTeam()) === 'ZYXWV98765.fun.albox.app', await aasaTeam());
const loose = FINGERPRINT.replace(/:/g, '').toLowerCase();
await web.getByTestId('android-prints').fill(`${loose}\n${FINGERPRINT.split(':').reverse().join(':')}`);
await web.getByTestId('android-save').click();
await web.getByText('✅ حُفظت بصمة الأندرويد').waitFor();
const prints = await printsNow();
check('panel tab: fingerprints pasted without colons or on two lines are tidied and used at once',
  prints?.length === 2 && prints[0] === FINGERPRINT && prints[1] === FINGERPRINT.split(':').reverse().join(':'), prints);
if (SHOTS) await web.screenshot({ path: `${SHOTS}/admin-app-tab.png`, fullPage: true });
// Deleted from the panel: the Cloudflare values work again.
await web.getByTestId('review-delete').click();
await web.getByText('✅ حُذف حساب المراجعين').waitFor();
check('panel tab: reviewer deleted, the Cloudflare one works again', (await rpc('auth:verify', { email: 'review@albox.fun', code: '246810' })).ok
  && !(await rpc('auth:verify', { email: 'store-review@albox.fun', code: panelCode })).ok);
await put({ appleTeamId: '', androidCertSha256: '' });
check('panel: emptied, the Cloudflare Team ID and fingerprint are back', (await aasaTeam()) === 'ABCDE12345.fun.albox.app' && (await printsNow())?.[0] === FINGERPRINT);
check('panel: the reviewer code is never sent to the app', !JSON.stringify(await rpc('app:config', {})).includes(panelCode));

check('no errors in the pages', errors.length === 0, errors);
await browser.close();
rc.close();
console.log(failures ? `${failures} FAILED` : 'E2E app passed');
process.exit(failures ? 1 : 0);
