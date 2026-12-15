// What search engines and link previews see, against wrangler dev serving a fresh `npm run build`:
// the prerendered landing page, the guide pages (/how-to-play, /sections/…), structured data,
// robots.txt, sitemap.xml, noindex on the owner's pages, and that the app still starts on top of the
// prerendered page (no errors, no jump).
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { URL_BASE } from './probes/wsclient.mjs';

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ' — ' + JSON.stringify(detail).slice(0, 300) : ''}`); };
const raw = async (path) => {
  const res = await fetch(URL_BASE + path, { redirect: 'manual' });
  return { status: res.status, type: res.headers.get('content-type') ?? '', csp: res.headers.get('content-security-policy') ?? '', text: await res.text() };
};

// --- The home page without JavaScript ---
const home = await raw('/');
const title = home.text.match(/<title>([^<]*)<\/title>/)?.[1] ?? '';
check('home: title says what the game is', title.includes('لعبة جماعية') && title.includes('الصندوق'), title);
check('home: canonical link', home.text.includes('<link rel="canonical" href="https://albox.fun/"'));
check('home: not noindex', !home.text.includes('noindex'));
check('home: CSP lets Cloudflare Web Analytics load and report', home.csp.includes('script-src \'self\' https://static.cloudflareinsights.com') && home.csp.includes('https://cloudflareinsights.com'), home.csp);
check('privacy: says visits are counted by Cloudflare without cookies', (await raw('/privacy')).text.includes('نجمع إحصاءات زيارات عامة بدون كوكيز عبر Cloudflare'));
check('home: landing content is in the HTML', ['<h1', 'كيف تلعب لعبة الصندوق؟', 'طرق اللعب', 'أقسام اللعبة', 'متى تلعبها؟', 'أسئلة شائعة', 'كم عدد اللاعبين؟'].every((t) => home.text.includes(t)));
const body = home.text.split('<body>')[1] ?? '';
const h1s = [...body.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => m[1]);
// The heading the owner chose: «لعبة الصندوق: لعبة أسئلة وتخمين جماعية للعائلة والأصدقاء» (text, not the logo).
check('home: one text H1 about a group game (no picture inside)', h1s.length === 1 && !h1s[0].includes('<img') && h1s[0].includes('لعبة الصندوق') && h1s[0].includes('لعبة') && h1s[0].includes('جماعية'), h1s);
check('home: the logo has its own alt text', body.includes('alt="شعار لعبة الصندوق"') && /srcset="\/brand\/box-closed-128\.webp 128w,[^"]*\/brand\/box-closed-512\.webp 512w" sizes="220px"/i.test(body));
const desc = home.text.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? '';
check(`home: description starts with the name, ${desc.length} characters (at most 160)`, desc.startsWith('لعبة الصندوق') && desc.length <= 160 && desc.length >= 120 && ['لعبة جماعية', 'العائلة والأصدقاء', 'من الجوال بدون تحميل'].every((t) => desc.includes(t)), desc);
const visible = body.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/g, ' ');
const words = visible.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
check(`home: ${words} words of text (at least 900)`, words >= 900, words);
const internal = new Set([...body.matchAll(/<a [^>]*href="(\/[^"#]*)/g)].map((m) => m[1]));
check(`home: ${internal.size} different internal links (at least 8)`, internal.size >= 8, [...internal]);
check('home: bold text only in a few places (at most 8)', (body.match(/<(b|strong)[ >]/g) ?? []).length <= 8);
check('home: no Google Fonts (the font is served by the site)', !home.text.includes('fonts.googleapis.com') && home.text.includes('/fonts/cairo-arabic.woff2'));
const stats = body.match(/أكثر من ([0-9]+) (شيء|شيئاً|أشياء)/);
check('home: numbers use Latin digits only', !/[\u0660-\u0669\u06F0-\u06F9]/.test(visible), visible.match(/.{0,20}[\u0660-\u0669\u06F0-\u06F9].{0,20}/)?.[0]);
check('home: the number of things is counted from the content', !!stats, stats?.[0]);
const blocks = [...home.text.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const types = blocks.map((b) => b['@type']);
check('home: structured data WebSite, Organization, WebApplication, FAQPage', ['WebSite', 'Organization', 'WebApplication', 'FAQPage'].every((t) => types.includes(t)), types);
const org = blocks.find((b) => b['@type'] === 'Organization');
check('home: Organization has name, alternate name, address and logo', org?.name === 'لعبة الصندوق' && org.alternateName === 'Albox' && org.url === 'https://albox.fun' && org.logo?.url === 'https://albox.fun/brand/box-closed-512.webp', org);
// The game's accounts (src/shared/social.ts): in sameAs and as icons in the footer of every indexed page.
const ACCOUNTS = ['https://www.tiktok.com/@alboxfun', 'https://x.com/alboxfun', 'https://www.youtube.com/@alboxfun', 'https://www.snapchat.com/add/alboxfun']; // Instagram is off while suspended
const socialOk = (html, where) => {
  const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const o = ld.find((b) => b['@type'] === 'Organization');
  check(`${where}: Organization with the ${ACCOUNTS.length} accounts in sameAs`, o?.['@id'] === 'https://albox.fun/#organization' && JSON.stringify(o.sameAs) === JSON.stringify(ACCOUNTS), o?.sameAs);
  const footer = html.match(/<footer[\s\S]*<\/footer>/)?.[0] ?? '';
  const icons = [...footer.matchAll(/<a href="([^"]*)" target="_blank" rel="me noopener noreferrer" aria-label="حساب لعبة الصندوق على [^"]+"[^>]*><svg[^>]*>/g)].map((m) => m[1]);
  check(`${where}: the footer has the ${ACCOUNTS.length} account icons (new tab, rel=me, Arabic label)`, JSON.stringify(icons) === JSON.stringify(ACCOUNTS), icons);
};
socialOk(home.text, 'home');
const app = blocks.find((b) => b['@type'] === 'WebApplication');
check('home: WebApplication is published by the Organization, with a screenshot and no lone free offer', app?.publisher?.['@id'] === org?.['@id'] && app.screenshot?.length > 0 && !(app.offers && [].concat(app.offers).every((o) => o.price === '0')), app);
check('home: no ratings or reviews in the structured data', !/aggregateRating|"review"/.test(JSON.stringify(blocks)));
const faq = blocks.find((b) => b['@type'] === 'FAQPage');
check('home: every FAQ question and answer is also on the page, word for word', faq?.mainEntity.length >= 7 && faq.mainEntity.length <= 11 && faq.mainEntity.every((q) => home.text.includes(`<summary>${q.name}</summary>`) && home.text.includes(`<p>${q.acceptedAnswer.text}</p>`)), faq?.mainEntity.length);
check('home: buttons wait for the app', !/<button (?!disabled)/.test(home.text.split('<div id="root">')[1] ?? ''));

// --- Crawling files ---
const robots = await raw('/robots.txt');
check('robots.txt: keeps /admin, /setup and /api out, points to the sitemap', robots.status === 200 && /Disallow: \/admin/.test(robots.text) && /Disallow: \/setup/.test(robots.text) && /Disallow: \/api\//.test(robots.text) && /Sitemap: https:\/\/albox\.fun\/sitemap\.xml/.test(robots.text), robots.text);
const favicon = await raw('/favicon.ico');
check('/favicon.ico is there', favicon.status === 200, favicon.status);
const font = await raw('/fonts/cairo-arabic.woff2');
check('the Cairo font is served by the site', font.status === 200 && /font\/woff2|octet-stream/.test(font.type), [font.status, font.type]);
const heading = await raw('/fonts/baloo-bhaijaan-2-arabic-700.woff2');
check('the heading font (Baloo Bhaijaan 2, bold) is served by the site', heading.status === 200 && /font\/woff2|octet-stream/.test(heading.type), [heading.status, heading.type]);
check('home: only the bold Arabic heading font is preloaded from Baloo Bhaijaan 2', (home.text.match(/rel="preload" as="font" href="\/fonts\/baloo[^"]*"/g) || []).join() === 'rel="preload" as="font" href="/fonts/baloo-bhaijaan-2-arabic-700.woff2"');
const ofl = await raw('/fonts/OFL-Baloo-Bhaijaan-2.txt');
check('the font licence (OFL) is next to the font', ofl.status === 200 && /SIL OPEN FONT LICENSE/i.test(ofl.text), ofl.status);
const sitemap = await raw('/sitemap.xml');
check('sitemap.xml: lists / and /privacy', sitemap.status === 200 && sitemap.text.includes('<loc>https://albox.fun/</loc>') && sitemap.text.includes('<loc>https://albox.fun/privacy</loc>'), sitemap.status);
check('sitemap.xml: each page has a real date', [...sitemap.text.matchAll(/<lastmod>([^<]*)<\/lastmod>/g)].every((m) => /^20\d\d-\d\d-\d\d$/.test(m[1])));

// --- The owner's pages: their own empty page, not indexed ---
for (const path of ['/admin', '/setup', '/tv']) {
  const p = await raw(path);
  check(`${path}: noindex, no landing content`, p.status === 200 && p.text.includes('<meta name="robots" content="noindex"') && !p.text.includes('أقسام اللعبة') && p.text.includes('<div id="root"></div>'), p.status);
}
const privacy = await raw('/privacy');
check('/privacy: its own title and canonical', privacy.text.includes('<title>الخصوصية والشروط · الصندوق</title>') && privacy.text.includes('href="https://albox.fun/privacy"'));
socialOk(privacy.text, '/privacy');
socialOk((await raw('/contact')).text, '/contact');
check('/privacy: its text is in the HTML (readable without the app)', privacy.text.includes('<h1>الخصوصية وشروط الاستخدام</h1>') && privacy.text.includes('ما الذي نحفظه'));
for (const path of ['/no-such-page', '/admin/x', '/join/ABCD']) {
  const nf = await raw(path);
  check(`${path}: a real 404 page, not indexed`, nf.status === 404 && nf.text.includes('الصفحة غير موجودة') && nf.text.includes('<meta name="robots" content="noindex"'), nf.status);
}
const invite = await raw('/?room=ABCD');
check('invite link: served (canonical points to /)', invite.status === 200 && invite.text.includes('href="https://albox.fun/"'));

// --- The guide pages: plain HTML, each with its keyword, its own preview and a way into the game ---
const GUIDES = [
  // path, the keyword in its H1, words of text [min, max], where «play» goes
  ['/how-to-play', 'طريقة لعب لعبة الصندوق', [650, 1000], '/#start'], // the rules without repeated link lists
  ['/sections/general', 'لعبة عشرين سؤال بالعربي', [500, 700], '/?play=general#start'],
  ['/sections/football', 'لعبة تخمين لاعبين كرة القدم', [500, 700], '/?play=football#start'],
  ['/sections/artists', 'لعبة تخمين المشاهير والفنانين', [500, 700], '/?play=artists#start'],
  ['/sections/cities', 'لعبة الدول والعواصم', [500, 700], '/?play=cities#start'],
  ['/sections/cars', 'لعبة تخمين السيارات', [500, 700], '/?play=cars#start'],
  ['/sections/brands', 'لعبة تخمين الماركات', [500, 700], '/?play=brands#start'],
  ['/free-play', 'لعبة أسئلة جماعية بدون حدود', [400, 600], '/?play=free#start'],
  ['/harmony', 'لعبة توافق الأفكار للجمعات', [500, 700], '/?play=harmony#start'],
  ['/tv-guide', 'ألعاب جماعية على شاشة التلفزيون', [400, 600], '/tv'],
  ['/about', 'لعبة الصندوق Albox', [300, 500], '/#start'],
];
const titles = new Set();
const linked = new Set([...internal]);
for (const [path, keyword, [min, max], play] of GUIDES) {
  const g = await raw(path);
  const t = g.text.match(/<title>([^<]*)<\/title>/)?.[1] ?? '';
  const d = g.text.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? '';
  titles.add(t);
  check(`${path}: served, indexable, title ${[...t].length} and description ${[...d].length} characters`, g.status === 200 && !g.text.includes('noindex') && [...t].length >= 50 && [...t].length <= 60 && [...d].length >= 120 && [...d].length <= 155, [g.status, t, d]);
  const canonical = `https://albox.fun${path}`;
  const og = g.text.match(/<meta property="og:image" content="https:\/\/albox\.fun([^"]*)"/)?.[1] ?? '';
  check(`${path}: canonical, og:url and its own preview picture`, g.text.includes(`<link rel="canonical" href="${canonical}"`) && g.text.includes(`<meta property="og:url" content="${canonical}"`) && og.startsWith('/og/') && g.text.includes('<meta property="og:image:alt" content="') && (await raw(og)).status === 200, og);
  const gb = g.text.split('<body>')[1] ?? '';
  const gh1 = [...gb.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => m[1]);
  check(`${path}: one H1 with «${keyword}»`, gh1.length === 1 && gh1[0].includes(keyword), gh1);
  const gld = [...g.text.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const crumbs = gld.find((b) => b['@type'] === 'BreadcrumbList');
  check(`${path}: breadcrumb (structured and on the page)`, crumbs?.itemListElement?.length === 2 && crumbs.itemListElement[1].item === canonical && gb.includes('aria-label="مسار الصفحة"'), crumbs);
  const main = gb.replace(/<footer[\s\S]*<\/footer>/, '');
  const text = main.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/g, ' ');
  const n = text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  check(`${path}: ${n} words of text (${min}–${max})`, n >= min && n <= max, n);
  const links = new Set([...main.matchAll(/<a [^>]*href="(\/[^"]*)"/g)].map((m) => m[1]));
  const toPages = [...links].filter((h) => GUIDES.some(([other]) => other !== path && h === other) || h === '/privacy');
  check(`${path}: links to ${toPages.length} other pages (at least 2) and «play» goes to ${play}`, toPages.length >= 2 && links.has(play.replace(/&/g, '&amp;')), [...links]);
  check(`${path}: in the sitemap and in the home page's footer`, sitemap.text.includes(`<loc>${canonical}</loc>`) && home.text.includes(`href="${path}"`));
  socialOk(g.text, path);
  check(`${path}: a plain page (the game's script is not loaded)`, !g.text.includes('<script type="module"') && g.text.includes('rel="stylesheet"'));
  for (const h of links) linked.add(h);
}
check('the guide pages have different titles', titles.size === GUIDES.length, [...titles]);
// Every page linked from the home page and the guide pages answers 200 (no broken internal link).
const broken = [];
for (const href of linked) {
  const path = href.replace(/&amp;/g, '&').split('#')[0] || '/';
  const r = await fetch(URL_BASE + path, { redirect: 'manual' });
  if (r.status !== 200) broken.push(`${path} ${r.status}`);
}
check(`all ${linked.size} internal links answer 200`, broken.length === 0, broken);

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
const targets = await page.locator('.footer-social a').evaluateAll((as) => as.map((a) => { const r = a.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
check(`the app keeps the ${ACCOUNTS.length} account icons, each at least 44×44`, targets.length === ACCOUNTS.length && targets.every(([w, h]) => w >= 44 && h >= 44), targets);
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
check('/admin opens the panel login (or set-up, when not installed)', (adminUrl === '/admin' || adminUrl === '/setup') && !(await admin.getByText('أقسام اللعبة').count()), adminUrl);
// A guide page in the browser, then its «play» button: the room starts on that section.
const guide = await ctx.newPage();
watch(guide);
await guide.goto(URL_BASE + '/sections/cars');
check('/sections/cars: shows its heading and breadcrumb', await guide.getByRole('heading', { level: 1, name: 'لعبة تخمين السيارات' }).isVisible() && await guide.getByRole('navigation', { name: 'مسار الصفحة' }).isVisible());
if (process.env.E2E_SHOTS) await guide.screenshot({ path: `${process.env.E2E_SHOTS}/seo-guide-cars.png`, fullPage: true });
await guide.getByRole('link', { name: 'العب هذا القسم الآن 🚀' }).first().click();
await guide.getByLabel('اسمك').waitFor();
check('«play» opens the game with the section named', await guide.getByText('ستبدأ الغرفة على «سيارات»').isVisible());
await guide.getByLabel('اسمك').fill('زائر');
await guide.getByRole('button', { name: 'إنشاء غرفة جديدة' }).click();
await guide.locator('[data-testid="section-cars"][aria-checked="true"]').waitFor({ timeout: 15000 }).then(() => true, () => false)
  .then((on) => check('«play»: the new room is on the cars section', on));
const tv = await ctx.newPage();
watch(tv);
await tv.goto(URL_BASE + '/tv');
await tv.getByText('شاشة العرض').first().waitFor();
check('/tv opens the TV screen', true);
check('no page or CSP errors', errors.length === 0, errors);

await browser.close();
console.log(failures ? `E2E seo: ${failures} failed` : 'E2E seo passed');
process.exit(failures ? 1 : 0);
