// After `vite build`: make the pages search engines and link previews read without running the app.
//
// - dist/index.html (/) gets the landing page as plain HTML inside #root, and structured data
//   (WebSite, WebApplication, FAQPage). The app replaces #root when it starts, as before.
// - /admin, /setup and /tv get their own copy of the empty page (Cloudflare serves admin.html for
//   /admin), marked noindex, so they neither show the landing page for a moment nor get indexed.
// - /privacy gets its own title and description.
// - dist/sitemap.xml lists the public pages.
//
// The site address comes from SITE_URL (default https://albox.fun).
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const SITE = (process.env.SITE_URL ?? 'https://albox.fun').replace(/\/+$/, '');
// Public facts about the site: accounts (sameAs), contact email, approved prices (empty = left out).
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
try {
  const { LandingHero, LandingSections, FAQ } = await vite.ssrLoadModule('/src/Landing.tsx');
  // The privacy page and the «not found» page as plain HTML too (search engines read them without the app).
  const { PrivacyPage } = await vite.ssrLoadModule('/src/Privacy.tsx');
  const { NotFoundPage } = await vite.ssrLoadModule('/src/NotFound.tsx');
  other = { privacy: renderToStaticMarkup(h(PrivacyPage)), notFound: renderToStaticMarkup(h(NotFoundPage)) };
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

const ORG_ID = `${SITE}/#organization`;
const organization = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  '@id': ORG_ID,
  name: config.name,
  alternateName: config.alternateName,
  url: `${SITE}/`,
  logo: { '@type': 'ImageObject', url: `${SITE}/brand/logo-512.webp`, width: 512, height: 512 },
  ...(config.email ? { email: config.email } : {}),
  ...(config.sameAs.length ? { sameAs: config.sameAs } : {}),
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
const home = page(shell, { ld: structured.map(jsonld).join('\n    ') }).replace('<div id="root"></div>', `<div id="root">${landing.markup}</div>`);
write('index.html', home);
write('admin.html', page(shell, { title: 'لوحة التحكم · الصندوق', noindex: true }));
write('setup.html', page(shell, { title: 'تثبيت الصندوق', noindex: true }));
write('tv.html', page(shell, { title: 'شاشة العرض · الصندوق', noindex: true }));
write('privacy.html', page(shell, {
  title: 'الخصوصية والشروط · الصندوق',
  desc: 'ما تحفظه لعبة الصندوق وما لا تحفظه، وشروط الاستخدام والاشتراك، وطريقة التواصل.',
  path: '/privacy',
}).replace('<div id="root"></div>', `<div id="root">${other.privacy}</div>`));
// Served by Cloudflare (and the Node server) with status 404 for any address that is not a page.
write('404.html', page(shell, { title: 'الصفحة غير موجودة · الصندوق', noindex: true }).replace('<div id="root"></div>', `<div id="root">${other.notFound}</div>`));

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
  { path: '/privacy', files: ['client/src/Privacy.tsx'], freq: 'monthly', priority: '0.3' },
];
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemap.map((u) => `  <url><loc>${SITE}${u.path}</loc><lastmod>${lastChange(u.files)}</lastmod><changefreq>${u.freq}</changefreq><priority>${u.priority}</priority></url>`).join('\n')}
</urlset>
`);
console.log(`prerender: / (${Math.round(landing.markup.length / 1024)} KB of landing HTML, ${landing.faq.length} FAQ), /admin /setup /tv /privacy, sitemap.xml`);
