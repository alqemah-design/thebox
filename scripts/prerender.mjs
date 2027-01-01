// After `vite build`: make the pages search engines and link previews read without running the app.
//
// - dist/index.html (/) gets the landing page as plain HTML inside #root, and structured data
//   (WebSite, WebApplication, FAQPage). The app replaces #root when it starts, as before.
// - /admin, /setup and /tv get their own copy of the empty page (Cloudflare serves admin.html for
//   /admin), marked noindex, so they neither show the landing page for a moment nor get indexed.
// - /privacy and /contact get their own title and description (their text is in the HTML; the
//   contact form's button waits for the app, which sends the message).
// - /pricing (the subscription page) is written with the default settings; in the browser it is
//   redrawn with the owner's current ones (client/src/Pricing.tsx).
// - The guide pages (client/src/InfoPages.tsx: /how-to-play, /sections/…, /free-play, /harmony,
//   /tv-guide, /about) are written as plain pages with their own title, description, preview
//   picture and breadcrumb, without the game's script.
// - dist/sitemap.xml lists the public pages.
//
// The site address comes from SITE_URL (default https://albox.fun).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const SITE = (process.env.SITE_URL ?? 'https://albox.fun').replace(/\/+$/, '');
// Public facts about the site: the maker, approved prices (empty = left out). The accounts (sameAs)
// come from src/shared/social.ts, the list the footer uses too.
const config = JSON.parse(readFileSync(new URL('../site.config.json', import.meta.url), 'utf8'));
const dist = new URL('../dist/', import.meta.url);
const shell = readFileSync(new URL('index.html', dist), 'utf8');
if (!shell.includes('<div id="root"></div>')) throw new Error('prerender: dist/index.html has no empty #root (already prerendered?)');

const vite = await createServer({ configFile: new URL('../vite.config.ts', import.meta.url).pathname, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } });
// React 18 warns about fetchPriority (it is fine in HTML, where attribute names ignore case).
const consoleError = console.error;
console.error = (...args) => (args.join(' ').includes('fetchPriority') ? undefined : consoleError(...args));
let landing;
let other;
let info;
let social;
let pricing;
let lookData;
try {
  const { LandingHero, LandingSections, FAQ } = await vite.ssrLoadModule('/src/Landing.tsx');
  social = (await vite.ssrLoadModule(fileURLToPath(new URL('../src/shared/social.ts', import.meta.url)))).activeSocial().map((a) => a.url);
  // The privacy page and the «not found» page as plain HTML too (search engines read them without the app).
  const { PrivacyPage } = await vite.ssrLoadModule('/src/Privacy.tsx');
  const { NotFoundPage } = await vite.ssrLoadModule('/src/NotFound.tsx');
  const { ContactPage } = await vite.ssrLoadModule('/src/Contact.tsx');
  // The subscription page with the default settings; the browser redraws it with the owner's own.
  const { PricingView, PRICING_TITLE, PRICING_DESC } = await vite.ssrLoadModule('/src/Pricing.tsx');
  const { DEFAULTS, publicTiers, packOnSale } = await vite.ssrLoadModule(fileURLToPath(new URL('../src/server/settingsCore.ts', import.meta.url)));
  const { publicOffer } = await vite.ssrLoadModule(fileURLToPath(new URL('../src/server/plans.ts', import.meta.url)));
  const { sectionPlayable } = await vite.ssrLoadModule(fileURLToPath(new URL('../src/shared/content.ts', import.meta.url)));
  const { MAX_PLAYERS } = await vite.ssrLoadModule(fileURLToPath(new URL('../src/shared/gameEngine.ts', import.meta.url)));
  const lookMod = await vite.ssrLoadModule(fileURLToPath(new URL('../src/shared/look.ts', import.meta.url)));
  lookData = {
    seasons: [...lookMod.SEASONS],
    themes: [...lookMod.THEMES],
    scene: Object.entries(lookMod.SEASON_INFO).filter(([, v]) => v.scene).map(([k]) => k),
    decor: Object.fromEntries(Object.entries(lookMod.SEASON_INFO).map(([k, v]) => [k, v.decor ?? []])),
    dark: Object.entries(lookMod.THEME_INFO).filter(([, v]) => v.darkOnly).map(([k]) => k),
  };
  const offer = publicOffer(DEFAULTS);
  pricing = {
    title: PRICING_TITLE,
    desc: PRICING_DESC,
    markup: renderToStaticMarkup(h(PricingView, { tiers: publicTiers(DEFAULTS, sectionPlayable, MAX_PLAYERS), offer: { ...offer, packs: offer.packs.filter((x) => packOnSale(DEFAULTS, x.section)) } })),
  };
  other = {
    privacy: renderToStaticMarkup(h(PrivacyPage)),
    notFound: renderToStaticMarkup(h(NotFoundPage)),
    // Sending needs the app: the button stays disabled until it starts (no plain form submission).
    contact: renderToStaticMarkup(h(ContactPage)).replace(/<button /g, '<button disabled="" '),
  };
  // The guide pages (how to play, one per section, free play, harmony, TV, about): plain HTML only.
  const { INFO_PAGES, InfoPageView, GUIDE_PATHS } = await vite.ssrLoadModule('/src/InfoPages.tsx');
  info = INFO_PAGES.map((p) => ({ ...p, markup: renderToStaticMarkup(h(InfoPageView, { page: p })) }));
  // The same list the Node server and _headers use, and the lengths search engines show in full.
  if (info.map((p) => p.path).join() !== GUIDE_PATHS.join()) throw new Error('prerender: InfoPages.tsx and src/shared/guidePages.ts list different pages');
  for (const p of info) {
    const t = [...p.title].length, d = [...p.description].length;
    if (t < 50 || t > 60) throw new Error(`prerender: ${p.path} title is ${t} characters (50–60)`);
    if (d < 120 || d > 155) throw new Error(`prerender: ${p.path} description is ${d} characters (120–155)`);
  }
  const noop = () => {};
  // Inside the same wrapper the app renders (div.app), so the page does not move when the app starts.
  const markup = renderToStaticMarkup(h('div', { className: 'app' },
    h('main', { className: 'screen home landing' },
      h(LandingHero, { onStart: noop, onTour: noop }),
      // Where the app puts the name and code fields: kept the same height so nothing jumps.
      h('section', { id: 'start', className: 'start-card start-placeholder', 'aria-hidden': true }),
      h(LandingSections, { onStart: noop, onTour: noop }))),
  );
  // Buttons need the app: disabled until it starts (links such as /tv and /privacy work at once).
  landing = { markup: markup.replace(/<button /g, '<button disabled="" '), faq: FAQ };
} finally {
  console.error = consoleError;
  await vite.close();
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const jsonld = (data) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
const description = shell.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? '';

// The game itself as an Organization, with its accounts. On every indexed page; the other entities
// point to it by @id (publisher).
const ORG_ID = `${SITE}/#organization`;
const organization = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  '@id': ORG_ID,
  name: 'لعبة الصندوق',
  alternateName: config.alternateName,
  url: SITE,
  logo: { '@type': 'ImageObject', url: `${SITE}/brand/box-closed-512.webp`, width: 512, height: 512 },
  ...(social.length ? { sameAs: social } : {}),
};
// Prices only once the owner has approved them in site.config.json: a lone «free» offer would be
// wrong while paid plans exist (src/server/plans.ts), so with none listed there is no offers field.
const offers = config.offers.map((o) => ({ '@type': 'Offer', name: o.name, price: String(o.price), priceCurrency: o.currency ?? 'SAR', url: `${SITE}/` }));
const structured = [
  {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: config.name,
    alternateName: ['لعبة الصندوق', config.alternateName],
    url: `${SITE}/`,
    inLanguage: 'ar',
    publisher: { '@id': ORG_ID },
  },
  organization,
  {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: config.name,
    alternateName: 'لعبة الصندوق',
    url: `${SITE}/`,
    description,
    image: `${SITE}/icons/og.jpg`,
    screenshot: [
      { '@type': 'ImageObject', url: `${SITE}/icons/og.jpg`, width: 1200, height: 630, caption: 'لعبة الصندوق: صناديق اللاعبين والأسئلة' },
    ],
    ...(config.maker ? { creator: { '@type': 'Organization', name: config.maker } } : {}),
    applicationCategory: 'GameApplication',
    genre: ['لعبة جماعية', 'لعبة أسئلة', 'لعبة عائلية'],
    operatingSystem: 'Web, Android, iOS',
    browserRequirements: 'يعمل في أي متصفح حديث',
    inLanguage: 'ar',
    isAccessibleForFree: true,
    publisher: { '@id': ORG_ID },
    ...(offers.length ? { offers } : {}),
  },
  {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: landing.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
  },
];

const page = (html, { title, desc, path, noindex = false, ld = '' }) => {
  let out = html.replace('<!--seo:jsonld-->', ld);
  if (title) out = out.replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`);
  if (desc) out = out.replace(/(<meta name="description" content=")[^"]*(")/, `$1${esc(desc)}$2`);
  if (path !== undefined) {
    out = out.replace(/(<link rel="canonical" href=")[^"]*(")/, `$1${SITE}${path}$2`).replace(/(<meta property="og:url" content=")[^"]*(")/, `$1${SITE}${path}$2`);
  }
  if (noindex) out = out.replace(/<link rel="canonical"[^>]*>\s*/, '').replace('<meta charset="UTF-8" />', '<meta charset="UTF-8" />\n    <meta name="robots" content="noindex" />');
  return out;
};

const write = (name, html) => writeFileSync(new URL(name, dist), html);

// The guide pages run no game script, so this small one dresses them like the game: the owner's season
// or base theme and the visitor's day/night choice (remembered by the game on this device, then checked
// with the server's /api/look), and the theme's scene behind the page (as in a game: 'inside').
const lookJs = `(function () {
  var D = ${JSON.stringify(lookData)};
  var has = function (list, v) { return list.indexOf(v) >= 0; };
  var get = function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } };
  var look; try { look = JSON.parse(get('alsundooq:look') || '{}') || {}; } catch (e) { look = {}; }
  var root = document.documentElement;
  var season = function () {
    var p = (get('alsundooq:look-preview') || '').split(':');
    if (p[0] === 'season' && has(D.seasons, p[1]) && p[1] !== 'none') return p[1];
    if (p[0] === 'theme' && has(D.themes, p[1])) return 'none';
    return has(D.seasons, look.season) ? look.season : 'none';
  };
  var theme = function () {
    var p = (get('alsundooq:look-preview') || '').split(':');
    if (season() !== 'none') return 'classic';
    if (p[0] === 'theme' && has(D.themes, p[1])) return p[1];
    return has(D.themes, look.theme) ? look.theme : 'classic';
  };
  var scene = function (s, t) {
    if (s === 'none' && (t === 'emerald' || t === 'najd')) return '<div class="theme-scene bx-scene" data-scene="' + t + '" data-where="inside" aria-hidden="true"><i class="bx-side left"></i><i class="bx-side right"></i><i class="bx-air"></i></div>';
    if (s === 'none' && t === 'lagoon') return '<div class="theme-scene lagoon-scene" data-scene="lagoon" data-where="inside" aria-hidden="true"><div class="scene-art"><i class="scene-glow"></i><i class="scene-cubes left"></i><i class="scene-cubes right"></i></div></div>';
    if (s === 'none') return '';
    if (has(D.scene, s)) return '<div class="season-scene" data-scene="' + s + '" data-where="inside" aria-hidden="true"><i class="scene-sky start"></i><i class="scene-sky end"></i><i class="scene-line start"></i><i class="scene-line end"></i></div>';
    return '<div class="season-decor" aria-hidden="true">' + (D.decor[s] || []).map(function (e) { return '<span>' + e + '</span>'; }).join('') + '</div>';
  };
  var drawn = null;
  var draw = function () {
    var app = document.querySelector('#root > .app');
    if (!app) return;
    var html = scene(season(), theme());
    if (html === drawn) return;
    var old = document.getElementById('look-scene');
    if (old) old.remove();
    drawn = html;
    if (!html) return;
    var box = document.createElement('div');
    box.id = 'look-scene';
    box.innerHTML = html;
    app.insertBefore(box, app.firstChild);
  };
  var apply = function () {
    var s = season(), t = theme();
    var mode = get('alsundooq:mode');
    var forced = s !== 'none' ? has(D.scene, s) : has(D.dark, t);
    var dark = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    root.dataset.mode = forced ? 'dark' : mode === 'light' || mode === 'dark' ? mode : dark && !dark.matches ? 'light' : 'dark';
    if (s !== 'none') root.dataset.season = s; else delete root.dataset.season;
    if (t !== 'classic') root.dataset.theme = t; else delete root.dataset.theme;
    var css = getComputedStyle(root);
    var bar = (css.getPropertyValue('--bar') || css.getPropertyValue('--bg2')).trim();
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta && bar) meta.setAttribute('content', bar);
    draw();
  };
  apply();
  document.addEventListener('DOMContentLoaded', draw);
  if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', apply);
  addEventListener('storage', function (e) { if (e.key && e.key.indexOf('alsundooq:') === 0) { try { look = JSON.parse(get('alsundooq:look') || '{}') || {}; } catch (x) { look = {}; } apply(); } });
  fetch('/api/look').then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    if (!d || !d.look) return;
    var next = Object.assign({}, look, { season: d.look.season, theme: d.look.theme });
    if (next.season === look.season && next.theme === look.theme) return;
    look = next;
    try { localStorage.setItem('alsundooq:look', JSON.stringify(look)); } catch (e) { /* storage unavailable */ }
    apply();
  }).catch(function () {});
})();
`;
const lookVersion = createHash('sha256').update(lookJs).digest('hex').slice(0, 10);
write('look.js', lookJs);
const home = page(shell, { ld: structured.map(jsonld).join('\n    ') }).replace('<div id="root"></div>', `<div id="root">${landing.markup}</div>`);
write('index.html', home);
write('admin.html', page(shell, { title: 'لوحة التحكم · الصندوق', noindex: true }));
write('setup.html', page(shell, { title: 'تثبيت الصندوق', noindex: true }));
write('tv.html', page(shell, { title: 'شاشة العرض · الصندوق', noindex: true }));
write('privacy.html', page(shell, {
  title: 'الخصوصية والشروط · الصندوق',
  desc: 'ما تحفظه لعبة الصندوق وما لا تحفظه، وشروط الاستخدام والاشتراك، وطريقة التواصل.',
  path: '/privacy',
  ld: jsonld(organization),
}).replace('<div id="root"></div>', `<div id="root">${other.privacy}</div>`));
write('contact.html', page(shell, {
  title: 'راسلنا · الصندوق',
  desc: 'راسل فريق لعبة الصندوق: اقتراح لسؤال أو قسم جديد، أو مشكلة في اللعب، أو سؤال عن الاشتراك، أو طلب حذف حسابك وبياناتك.',
  path: '/contact',
  ld: jsonld(organization),
}).replace('<div id="root"></div>', `<div id="root">${other.contact}</div>`));
// Served by Cloudflare (and the Node server) with status 404 for any address that is not a page.
write('404.html', page(shell, { title: 'الصفحة غير موجودة · الصندوق', noindex: true }).replace('<div id="root"></div>', `<div id="root">${other.notFound}</div>`));

// The guide pages: their own title, description, link preview and breadcrumb. They are plain pages
// without the game's script (their links lead into the game), so nothing replaces them and the
// browser downloads only the stylesheet, the font and the pictures.
const setMeta = (html, attr, key, value) => html.replace(new RegExp(`(<meta ${attr}="${key}" content=")[^"]*(")`), `$1${esc(value)}$2`);
let pricingHtml = page(shell, {
  title: pricing.title,
  desc: pricing.desc,
  path: '/pricing',
  ld: [organization, {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'الرئيسية', item: `${SITE}/` },
      { '@type': 'ListItem', position: 2, name: 'الاشتراك', item: `${SITE}/pricing` },
    ],
  }].map(jsonld).join('\n    '),
}).replace('<div id="root"></div>', `<div id="root">${pricing.markup}</div>`);
// Its own link preview text (the home page's picture).
for (const [attr, key, value] of [['property', 'og:title', pricing.title], ['property', 'og:description', pricing.desc], ['name', 'twitter:title', pricing.title], ['name', 'twitter:description', pricing.desc]]) {
  pricingHtml = setMeta(pricingHtml, attr, key, value);
}
write('pricing.html', pricingHtml);
for (const p of info) {
  const crumbs = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'الرئيسية', item: `${SITE}/` },
      { '@type': 'ListItem', position: 2, name: p.crumb, item: `${SITE}${p.path}` },
    ],
  };
  const webPage = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: p.title,
    description: p.description,
    url: `${SITE}${p.path}`,
    inLanguage: 'ar',
    image: `${SITE}${p.og}`,
    isPartOf: { '@type': 'WebSite', name: config.name, url: `${SITE}/` },
    publisher: { '@id': ORG_ID },
  };
  let html = page(shell, { title: p.title, desc: p.description, path: p.path, ld: [organization, crumbs, webPage].map(jsonld).join('\n    ') });
  for (const [attr, key, value] of [
    ['property', 'og:type', 'article'],
    ['property', 'og:title', p.title],
    ['property', 'og:description', p.description],
    ['property', 'og:image', `${SITE}${p.og}`],
    ['property', 'og:image:alt', p.ogAlt],
    ['name', 'twitter:title', p.title],
    ['name', 'twitter:description', p.description],
    ['name', 'twitter:image', `${SITE}${p.og}`],
    ['name', 'twitter:image:alt', p.ogAlt],
  ]) html = setMeta(html, attr, key, value);
  html = html
    .replace(/\s*<script type="module"[^>]*><\/script>/, '')
    .replace(/\s*<link rel="modulepreload"[^>]*>/g, '')
    .replace(/\s*<link rel="preload" as="image"[^>]*>/, '')
    .replace('<div id="root"></div>', `<div id="root">${p.markup}</div>`)
    // After the stylesheet, so the page is dressed before its first paint.
    .replace('</head>', `  <script src="/look.js?v=${lookVersion}"></script>\n  </head>`);
  const file = `${p.path.slice(1)}.html`;
  mkdirSync(new URL(file.replace(/[^/]*$/, ''), dist), { recursive: true });
  write(file, html);
}

// Each page's last change: the newest commit touching its source files (today when git has none,
// e.g. a build from a downloaded copy or files not yet committed).
const today = new Date().toISOString().slice(0, 10);
const lastChange = (files) => {
  try {
    const dates = files.map((f) => execFileSync('git', ['log', '-1', '--format=%cs', '--', f], { cwd: new URL('..', import.meta.url), encoding: 'utf8' }).trim()).filter(Boolean);
    return dates.sort().at(-1) ?? today;
  } catch {
    return today;
  }
};
const sitemap = [
  { path: '/', files: ['client/src/Landing.tsx', 'client/index.html', 'content'], freq: 'weekly', priority: '1.0' },
  ...info.map((p) => ({ path: p.path, files: p.files, freq: 'monthly', priority: p.path.startsWith('/sections/') ? '0.7' : '0.8' })),
  { path: '/pricing', files: ['client/src/Pricing.tsx', 'src/shared/pricing.ts'], freq: 'monthly', priority: '0.6' },
  { path: '/contact', files: ['client/src/Contact.tsx'], freq: 'yearly', priority: '0.3' },
  { path: '/privacy', files: ['client/src/Privacy.tsx'], freq: 'monthly', priority: '0.3' },
];
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemap.map((u) => `  <url><loc>${SITE}${u.path}</loc><lastmod>${lastChange(u.files)}</lastmod><changefreq>${u.freq}</changefreq><priority>${u.priority}</priority></url>`).join('\n')}
</urlset>
`);
console.log(`prerender: / (${Math.round(landing.markup.length / 1024)} KB of landing HTML, ${landing.faq.length} FAQ), /admin /setup /tv /privacy /contact /pricing, ${info.length} guide pages, sitemap.xml`);
