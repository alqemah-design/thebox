// What search engines and link previews see, against wrangler dev serving a fresh `npm run build`:
// the prerendered landing page, structured data, robots.txt, sitemap.xml, noindex on the owner's
// pages, and that the app still starts on top of the prerendered page (no errors, no jump).
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { URL_BASE } from './probes/wsclient.mjs';

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ' — ' + JSON.stringify(detail).slice(0, 300) : ''}`); };
const raw = async (path) => {
  const res = await fetch(URL_BASE + path, { redirect: 'manual' });
  return { status: res.status, type: res.headers.get('content-type') ?? '', text: await res.text() };
};

// --- The home page without JavaScript ---
const home = await raw('/');
const title = home.text.match(/<title>([^<]*)<\/title>/)?.[1] ?? '';
check('home: title says what the game is', title.includes('لعبة جماعية') && title.includes('الصندوق'), title);
check('home: canonical link', home.text.includes('<link rel="canonical" href="https://albox.fun/"'));
check('home: not noindex', !home.text.includes('noindex'));
check('home: landing content is in the HTML', ['<h1', 'كيف تلعب؟', 'طريقتان للعب', 'أسئلة شائعة', 'كم عدد اللاعبين؟'].every((t) => home.text.includes(t)));
const blocks = [...home.text.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const types = blocks.map((b) => b['@type']);
check('home: structured data WebSite, WebApplication, FAQPage', ['WebSite', 'WebApplication', 'FAQPage'].every((t) => types.includes(t)), types);
const faq = blocks.find((b) => b['@type'] === 'FAQPage');
check('home: every FAQ answer is also on the page', faq?.mainEntity.length >= 5 && faq.mainEntity.every((q) => home.text.includes(q.name)), faq?.mainEntity.length);
check('home: buttons wait for the app', !/<button (?!disabled)/.test(home.text.split('<div id="root">')[1] ?? ''));

// --- Crawling files ---
const robots = await raw('/robots.txt');
check('robots.txt: keeps /admin, /setup and /api out, points to the sitemap', robots.status === 200 && /Disallow: \/admin/.test(robots.text) && /Disallow: \/setup/.test(robots.text) && /Disallow: \/api\//.test(robots.text) && /Sitemap: https:\/\/albox\.fun\/sitemap\.xml/.test(robots.text), robots.text);
const sitemap = await raw('/sitemap.xml');
check('sitemap.xml: lists / and /privacy', sitemap.status === 200 && sitemap.text.includes('<loc>https://albox.fun/</loc>') && sitemap.text.includes('<loc>https://albox.fun/privacy</loc>'), sitemap.status);

// --- The owner's pages: their own empty page, not indexed ---
for (const path of ['/admin', '/setup', '/tv']) {
  const p = await raw(path);
  check(`${path}: noindex, no landing content`, p.status === 200 && p.text.includes('<meta name="robots" content="noindex"') && !p.text.includes('كيف تلعب؟') && p.text.includes('<div id="root"></div>'), p.status);
}
const privacy = await raw('/privacy');
check('/privacy: its own title and canonical', privacy.text.includes('<title>الخصوصية والشروط · الصندوق</title>') && privacy.text.includes('href="https://albox.fun/privacy"'));
check('/privacy: its text is in the HTML (readable without the app)', privacy.text.includes('<h1>الخصوصية وشروط الاستخدام</h1>') && privacy.text.includes('ما الذي نحفظه'));
for (const path of ['/no-such-page', '/admin/x', '/join/ABCD']) {
  const nf = await raw(path);
  check(`${path}: a real 404 page, not indexed`, nf.status === 404 && nf.text.includes('الصفحة غير موجودة') && nf.text.includes('<meta name="robots" content="noindex"'), nf.status);
}
const invite = await raw('/?room=ABCD');
check('invite link: served (canonical points to /)', invite.status === 200 && invite.text.includes('href="https://albox.fun/"'));

// --- In a browser ---
const browser = await chromium.launch();
const errors = [];
const watch = (page) => {
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
};

// Without JavaScript (how a simple crawler sees it).
const noJs = await (await browser.newContext({ javaScriptEnabled: false, ...devices['iPhone 13'] })).newPage();
await noJs.goto(URL_BASE + '/');
check('without JavaScript: the landing page shows', await noJs.getByRole('heading', { name: 'أسئلة شائعة' }).isVisible());
if (process.env.E2E_SHOTS) await noJs.screenshot({ path: `${process.env.E2E_SHOTS}/seo-nojs.png`, fullPage: true });

// With JavaScript: the app takes over the prerendered page.
const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' });
const page = await ctx.newPage();
watch(page);
await page.addInitScript(() => {
  window.__shift = 0;
  new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__shift += e.value; }).observe({ type: 'layout-shift', buffered: true });
});
await page.goto(URL_BASE + '/');
await page.getByLabel('اسمك').waitFor();
check('the app starts on top of the prerendered page', (await page.locator('h1').count()) === 1 && (await page.getByRole('heading', { name: 'أسئلة شائعة' }).count()) === 1);
const startHeight = await page.locator('#start').evaluate((el) => el.getBoundingClientRect().height);
const shift = await page.evaluate(() => window.__shift);
check(`layout shift when the app starts is small (CLS ${shift.toFixed(3)}, start card ${Math.round(startHeight)}px)`, shift < 0.1, shift);
await page.getByRole('button', { name: 'ابدأ اللعب الآن 🚀' }).first().click();
check('buttons work once the app runs', await page.getByLabel('اسمك').isVisible());

// The owner's pages open the right screen at once.
const admin = await ctx.newPage();
watch(admin);
await admin.goto(URL_BASE + '/admin');
// The panel's login, or (no admin password set yet, as on this test server) the set-up wizard it sends the owner to.
await admin.getByLabel('كلمة المرور').or(admin.getByRole('heading', { name: /تثبيت/ })).first().waitFor();
await admin.waitForLoadState('networkidle');
const adminUrl = new URL(admin.url()).pathname;
check('/admin opens the panel login (or set-up, when not installed)', (adminUrl === '/admin' || adminUrl === '/setup') && !(await admin.getByText('كيف تلعب؟').count()), adminUrl);
const tv = await ctx.newPage();
watch(tv);
await tv.goto(URL_BASE + '/tv');
await tv.getByText('شاشة العرض').first().waitFor();
check('/tv opens the TV screen', true);
check('no page or CSP errors', errors.length === 0, errors);

await browser.close();
console.log(failures ? `E2E seo: ${failures} failed` : 'E2E seo passed');
process.exit(failures ? 1 : 0);
