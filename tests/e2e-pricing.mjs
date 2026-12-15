// The subscription page (/pricing): built with the default settings (free for everyone during the
// launch, with its message), then redrawn from the owner's settings: free games, room size, locked
// sections and features, plan prices and section packs. Its buttons lead to sign-in and then the
// subscribe screen with the chosen plan or pack.
// Run the game server (wrangler dev --local) with:
//   --var ADMIN_PASSWORD:test-pass --var ROOMS_PER_IP:10000
// and SERVER_LOG pointing at its log, then: node tests/e2e-pricing.mjs
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium, devices } = createRequire(import.meta.url)('playwright');

const URL_BASE = process.env.E2E_URL ?? 'http://localhost:8787';
const LOG = process.env.SERVER_LOG;
const shots = process.env.E2E_SHOTS;
let failed = 0;
const check = (what, ok, got) => {
  if (ok) console.log('✓', what);
  else { failed++; console.log('✗', what, got === undefined ? '' : JSON.stringify(got)); }
};
const browser = await chromium.launch();
const errors = [];
const phone = async (opts = {}) => {
  const p = await (await browser.newContext({ ...devices['iPhone 13'], locale: 'ar', ...opts })).newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  return p;
};
const cellTexts = (p, label) => p.locator('[data-testid=compare] tbody tr').filter({ hasText: label }).first().locator('td').allInnerTexts();
const wide = (p) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

// --- The built page, as search engines read it (no script) ---
const plain = await phone({ javaScriptEnabled: false });
await plain.goto(`${URL_BASE}/pricing`);
check('one H1', (await plain.locator('h1').count()) === 1);
check('title and canonical', /الاشتراك في لعبة الصندوق/.test(await plain.title()) && (await plain.locator('link[rel=canonical]').getAttribute('href')).endsWith('/pricing'));
check('launch message (accounts off by default)', (await plain.getByTestId('launch-free').innerText()).includes('مجاناً وألعاب غير محدودة لفترة مؤقتة بمناسبة الإصدار'));
check('the table is in the HTML', (await plain.locator('[data-testid=compare] tbody tr').count()) >= 10);
const prices = await plain.locator('.price-amount').allInnerTexts();
check('the four plans with the suggested prices', prices.join() === '9 ريال,19 ريال,29 ريال,149 ريال', prices);
check('during the launch the button is «play now»', (await plain.getByTestId('pricing-play').first().getAttribute('href')) === '/');
check('breadcrumb structured data', (await plain.locator('script[type="application/ld+json"]').allInnerTexts()).some((t) => t.includes('BreadcrumbList') && t.includes('/pricing')));
const home = await phone({ javaScriptEnabled: false });
await home.goto(`${URL_BASE}/`);
check('the footer links to the page', (await home.locator('footer a[href="/pricing"]').count()) === 1);
const sitemap = await (await fetch(`${URL_BASE}/sitemap.xml`)).text();
check('in the sitemap', sitemap.includes('/pricing</loc>'));

// --- In the browser, with the default settings ---
const p = await phone();
await p.goto(`${URL_BASE}/pricing`);
await p.waitForLoadState('networkidle');
check('still the launch message once the settings arrive', await p.getByTestId('launch-free').isVisible());
check('no wider than the phone', (await wide(p)) <= 1, await wide(p));
if (shots) await p.screenshot({ path: `${shots}/pricing-launch.png`, fullPage: true });

// --- The owner turns accounts on and sets what is free ---
const token = (await (await fetch(`${URL_BASE}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'test-pass' }) })).json()).token;
const put = await (await fetch(`${URL_BASE}/api/admin/settings`, {
  method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  body: JSON.stringify({
    requireAccount: true, freeGames: 2, freeMaxPlayers: 6, footballPaidOnly: true, presenterPaidOnly: true,
    paymentProvider: 'moyasar', paymentSecretKey: 'sk_test_pricing_1',
    plans: { night: { enabled: false }, week: { price: 15 } }, packs: { football: { enabled: true, price: 12 } },
  }),
})).json();
check('settings saved', put.ok, put.error);

await p.reload();
await p.getByTestId('pricing-subscribe').first().waitFor();
check('no launch message once accounts are on', (await p.getByTestId('launch-free').count()) === 0);
check('free games from the panel (2)', (await cellTexts(p, 'عدد الألعاب')).join('|') === 'لعبتان مجاناً|بلا حدود', await cellTexts(p, 'عدد الألعاب'));
check('room size from the panel (6 against 12)', (await cellTexts(p, 'اللاعبون')).join('|') === 'حتى 6 لاعبين|حتى 12 لاعباً', await cellTexts(p, 'اللاعبون'));
check('the football section locked for free hosts', (await cellTexts(p, 'قسم لاعبين'))[0].includes('🔒'), await cellTexts(p, 'قسم لاعبين'));
check('the TV locked for free hosts', (await cellTexts(p, 'التلفزيون'))[0].includes('🔒'));
check('the general section open to all', (await cellTexts(p, 'قسم عام')).every((t) => t.includes('✅')));
const live = await p.locator('.price-amount').allInnerTexts();
check('plans as set: no night, the week at 15', live.join() === '15 ريال,29 ريال,149 ريال', live);
check('«best value» on the year', (await p.getByTestId('price-year').locator('.price-badge').count()) === 1);
check('the football pack for good', (await p.locator('.pack-links a').allInnerTexts()).join().includes('12 ريال'));
check('no wider than the phone', (await wide(p)) <= 1, await wide(p));
if (shots) await p.screenshot({ path: `${shots}/pricing-live.png`, fullPage: true });

// --- «اشترك» on the week: sign in, then the subscribe screen with the week chosen ---
await p.getByTestId('price-week').getByRole('link', { name: 'اشترك' }).click();
await p.getByLabel('البريد الإلكتروني').waitFor();
const email = 'pricing@example.com';
await p.getByLabel('البريد الإلكتروني').fill(email);
await p.getByRole('button', { name: 'أرسل رمز الدخول' }).click();
await p.getByLabel('رمز الدخول').waitFor();
await p.waitForTimeout(300);
const code = readFileSync(LOG, 'utf8').split('\n').filter((l) => l.includes(`[login code] ${email}:`)).at(-1).split(': ').at(-1).trim();
await p.getByLabel('رمز الدخول').fill(code);
await p.getByTestId('signin').getByRole('button', { name: 'دخول', exact: true }).click();
await p.getByTestId('paywall').waitFor();
check('the week is chosen', (await p.getByTestId('plan-week').getAttribute('aria-checked')) === 'true');
check('…and its price on the pay button', (await p.getByTestId('pay').innerText()).includes('15 ريال'), await p.getByTestId('pay').innerText());
check('the address is clean again', new URL(p.url()).search === '');
if (shots) await p.screenshot({ path: `${shots}/pricing-paywall.png` });

// --- A section pack, already signed in: straight to the subscribe screen with it ---
await p.goto(`${URL_BASE}/pricing`);
await p.locator('.pack-links a').first().click();
await p.getByTestId('paywall').waitFor();
check('the football pack is chosen', (await p.getByTestId('pack-football').getAttribute('aria-pressed')) === 'true');

check('no page errors', errors.length === 0, errors);
await browser.close();
if (failed) {
  console.log(`E2E pricing failed (${failed})`);
  process.exit(1);
}
console.log('E2E pricing passed');
