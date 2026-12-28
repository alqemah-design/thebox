// Every logo file the site and the apps use, made from the masters in assets/brand/ (the purple box
// with «؟»). Run after `npm run build` (the link previews take each page's H1 from dist/):
//   node scripts/make-brand.cjs
// Then, for the phone apps' own icons and splash screens:
//   npx @capacitor/assets@3 generate --iconBackgroundColor '#f8eedc' --splashBackgroundColor '#1d1438' --ios --android
// (One splash for light and dark: both are the purple, so no «-dark» copies are made.)
//
// The closed box is the logo; the open box is only for happy moments (the win screen, a box opening).
// White versions go on purple, the normal ones on light backgrounds.
//
// The players' chests (client/public/chests/c01–c12 closed, o01–o12 open) come from the masters in
// assets/brand/chests/ (chest-<colour>-<closed|open>.webp, 512 px), in the order of CHESTS below: the
// first players get the colours that are easiest to tell apart.
//
// The game modes' pictures (client/public/modes/<mode>-144/-288.webp, on the home page's «طرق اللعب»
// cards and the lobby's mode choice) come from assets/brand/modes/<mode>.webp (768 px, already square).
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const MASTER = path.join(ROOT, 'assets', 'brand');
const PUB = path.join(ROOT, 'client', 'public');
const DIST = path.join(ROOT, 'dist');
const PURPLE = '#1d1438';
// The phone apps' icons sit on cream: the dark purple read as black on the home screen.
const CREAM = '#f8eedc';

const dataUrl = (file, type) => `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;
const master = (name) => dataUrl(path.join(MASTER, `${name}.webp`), 'image/webp');
const font = (file) => dataUrl(path.join(PUB, 'fonts', file), 'font/woff2');

/** A box master trimmed of empty edges and centred on a square (transparent) canvas, as WebP. */
async function squareWebp(page, name, size, out, quality = 0.88) {
  const url = await page.evaluate(async ({ src, size, quality }) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const s = Math.min(size / img.width, size / img.height);
    const w = Math.round(img.width * s), h = Math.round(img.height * s);
    const c = document.createElement('canvas');
    c.width = size; c.height = size;
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
    return c.toDataURL('image/webp', quality);
  }, { src: master(name), size, quality });
  fs.writeFileSync(out, Buffer.from(url.split(',')[1], 'base64'));
}

/** A logo master scaled to a width (keeping its shape), as WebP. */
async function widthWebp(page, name, width, out, quality = 0.88) {
  const url = await page.evaluate(async ({ src, width, quality }) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const h = Math.round((img.height * width) / img.width);
    const c = document.createElement('canvas');
    c.width = width; c.height = h;
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, width, h);
    return c.toDataURL('image/webp', quality);
  }, { src: master(name), width, quality });
  fs.writeFileSync(out, Buffer.from(url.split(',')[1], 'base64'));
}

/** The closed box on a square, `pad` (share of the side) on every edge; no background = transparent. */
async function iconPng(page, size, pad, background, out) {
  await page.setViewportSize({ width: size, height: size });
  const inner = Math.round(size * (1 - 2 * pad));
  await page.setContent(`<html><body style="margin:0;width:${size}px;height:${size}px;display:grid;place-items:center;background:${background ?? 'transparent'}">
    <img src="${master('albox-icon-closed')}" style="width:${inner}px;height:${inner}px;object-fit:contain"></body></html>`);
  await page.locator('img').evaluate((i) => i.decode());
  return page.screenshot({ path: out, omitBackground: !background, type: 'png' });
}

/** favicon.ico holding PNG images (16, 32, 48). */
function writeIco(pngs, out) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(size >= 256 ? 0 : size, e); head.writeUInt8(size >= 256 ? 0 : size, e + 1);
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(data.length, e + 8); head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  fs.writeFileSync(out, Buffer.concat([head, ...pngs.map((p) => p.data)]));
}

/** A link preview (1200×630): the page's title, and the white logo (with Albox.fun) on purple. */
async function ogImage(page, { title, sub, badge }, out) {
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.setContent(`<html dir="rtl"><head><style>
    @font-face { font-family: Baloo; src: url(${font('baloo-bhaijaan-2-arabic-700.woff2')}) format('woff2'); font-weight: 700; }
    @font-face { font-family: Baloo; src: url(${font('baloo-bhaijaan-2-latin-700.woff2')}) format('woff2'); font-weight: 700; unicode-range: U+0000-00FF; }
    @font-face { font-family: Cairo; src: url(${font('cairo-arabic.woff2')}) format('woff2'); font-weight: 400 800; }
    @font-face { font-family: Cairo; src: url(${font('cairo-latin.woff2')}) format('woff2'); font-weight: 400 800; unicode-range: U+0000-00FF; }
    body { margin: 0; width: 1200px; height: 630px; overflow: hidden; background: radial-gradient(circle at 25% 30%, #4b2a8f, ${PURPLE} 70%); color: #fff;
      display: grid; grid-template-columns: 1fr 470px; align-items: center; gap: 30px; padding: 0 70px; box-sizing: border-box; font-family: Cairo; }
    h1 { font-family: Baloo; font-weight: 700; font-size: 74px; line-height: 1.15; margin: 0 0 18px; color: #ffc02e; }
    p { font-size: 34px; margin: 0 0 26px; line-height: 1.5; }
    .logo { position: relative; justify-self: center; }
    .logo img.main { width: 430px; display: block; }
    .badge { position: absolute; top: -10px; left: -30px; width: 150px; height: 150px; border-radius: 26px; box-shadow: 0 10px 30px #0008; }
  </style></head><body>
    <div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>
    <div class="logo"><img class="main" src="${master('albox-logo-vertical-white')}">${badge ? `<img class="badge" src="${dataUrl(path.join(PUB, 'sections', `${badge}.webp`), 'image/webp')}">` : ''}</div>
  </body></html>`);
  await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())]));
  await page.screenshot({ path: out, type: 'jpeg', quality: 86 });
}

// The chest colours, in player order (theme 0 is c01/o01).
const CHESTS = ['purple', 'red', 'blue', 'green', 'yellow', 'orange', 'pink', 'teal', 'lime', 'navy', 'brown', 'black'];

/**
 * One chest colour, closed and open, each on a 256×240 transparent canvas (the shape the game draws
 * it in). Both are cut to the same box (the area either one covers), so the chest does not move or
 * change size when it opens. The art fits in the middle 206×204 and stands 16 px above the bottom
 * edge, like the first chests, so the shadow, the avatar tag and the revealed item stay in place.
 */
async function chestPair(page, colour, n, out, quality = 0.85) {
  const src = (state) => dataUrl(path.join(MASTER, 'chests', `chest-${colour}-${state}.webp`), 'image/webp');
  const urls = await page.evaluate(async ({ closed, open, quality }) => {
    const load = async (s) => { const i = new Image(); i.src = s; await i.decode(); return i; };
    const imgs = [await load(closed), await load(open)];
    // The area with any visible pixel in either picture.
    let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
    for (const img of imgs) {
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
        if (d[(y * c.width + x) * 4 + 3] > 8) {
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
    }
    const W = 256, H = 240, FIT_W = 206, FIT_H = 204, FLOOR = 224, bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    const s = Math.min(FIT_W / bw, FIT_H / bh), w = Math.round(bw * s), h = Math.round(bh * s);
    return imgs.map((img) => {
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, x0, y0, bw, bh, Math.round((W - w) / 2), FLOOR - h, w, h);
      return c.toDataURL('image/webp', quality);
    });
  }, { closed: src('closed'), open: src('open'), quality });
  const nn = String(n).padStart(2, '0');
  fs.writeFileSync(path.join(out, `c${nn}.webp`), Buffer.from(urls[0].split(',')[1], 'base64'));
  fs.writeFileSync(path.join(out, `o${nn}.webp`), Buffer.from(urls[1].split(',')[1], 'base64'));
}

/** A page's H1 from the built site. */
function h1Of(route) {
  const file = [path.join(DIST, route, 'index.html'), path.join(DIST, `${route}.html`)].find((f) => fs.existsSync(f));
  if (!file) throw new Error(`build the site first (npm run build): no ${route}`);
  const m = fs.readFileSync(file, 'utf8').split('<body>')[1].match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
  return m[1].replace(/<[^>]+>/g, '').trim();
}

const OG = [
  ['/how-to-play', 'how-to-play', 'خبّئ، اسأل، خمّن', null],
  ['/sections/general', 'general', 'خمّن الشيء المخبّأ في الصندوق', 'general'],
  ['/sections/football', 'football', 'من هو اللاعب في الصندوق؟', 'football'],
  ['/sections/artists', 'artists', 'من هو الفنان في الصندوق؟', 'artists'],
  ['/sections/cities', 'cities', 'أي عاصمة في الصندوق؟', 'cities'],
  ['/sections/cars', 'cars', 'أي سيارة في الصندوق؟', 'cars'],
  ['/sections/brands', 'brands', 'أي ماركة في الصندوق؟', 'brands'],
  ['/free-play', 'free-play', 'اكتبوا أي شيء، وجاوبوا بأنفسكم', 'free'],
  ['/harmony', 'harmony', 'مين أفكاره تشبه أفكارك؟', null],
  ['/tv-guide', 'tv-guide', 'الكل يشوف، والكل يلعب من جواله', null],
  ['/about', 'about', 'لعبة جماعية للعائلة والأصدقاء', null],
];

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent('<html><body></body></html>');
  const brand = path.join(PUB, 'brand');

  // The site's logo files.
  for (const s of [128, 256, 400, 512]) await squareWebp(page, 'albox-icon-closed', s, path.join(brand, `box-closed-${s}.webp`));
  for (const s of [256, 512]) await squareWebp(page, 'albox-icon-open', s, path.join(brand, `box-open-${s}.webp`));
  // The white logo with the name, for the result picture (always on purple). On the pages the name
  // next to the box is live text, so it takes the colour of the light or dark look by itself.
  await widthWebp(page, 'albox-logo-horizontal-white', 720, path.join(brand, 'logo-horizontal-white-720.webp'));

  // The players' chests.
  for (const [i, colour] of CHESTS.entries()) await chestPair(page, colour, i + 1, path.join(PUB, 'chests'));

  // The game modes' pictures.
  fs.mkdirSync(path.join(PUB, 'modes'), { recursive: true });
  for (const id of ['classic', 'challenge', 'harmony']) for (const s of [144, 288]) await squareWebp(page, `modes/${id}`, s, path.join(PUB, 'modes', `${id}-${s}.webp`), 0.8);

  // Browser and home-screen icons: the closed box, no text, on the game's purple.
  const icons = path.join(PUB, 'icons');
  const ico = [];
  for (const s of [16, 32, 48]) ico.push({ size: s, data: await iconPng(page, s, 0.02, null, path.join(icons, `favicon-${s}.png`)) });
  writeIco(ico, path.join(PUB, 'favicon.ico'));
  for (const s of [16, 32]) fs.rmSync(path.join(icons, `favicon-${s}.png`));
  await iconPng(page, 180, 0.12, PURPLE, path.join(icons, 'apple-touch-icon.png'));
  await iconPng(page, 192, 0.1, PURPLE, path.join(icons, 'icon-192.png'));
  await iconPng(page, 512, 0.1, PURPLE, path.join(icons, 'icon-512.png'));
  // Maskable: the art inside the central safe circle (80% across).
  await iconPng(page, 512, 0.2, PURPLE, path.join(icons, 'maskable-512.png'));

  // The phone apps' sources (@capacitor/assets): iOS 1024 with no transparency; Android adaptive
  // (the box as foreground inside the 66/108 safe zone, cream background); splash screens (purple).
  const assets = path.join(ROOT, 'assets');
  await iconPng(page, 1024, 0.14, CREAM, path.join(assets, 'icon-only.png'));
  // Android shows the middle 72 of the icon's 108 units, cut to a circle (or another shape): the box
  // fills 64% of that middle and stays inside the 66-unit safe circle.
  await iconPng(page, 1024, 0.18, null, path.join(assets, 'icon-foreground.png'));
  await page.setViewportSize({ width: 1024, height: 1024 });
  await page.setContent(`<html><body style="margin:0;background:${CREAM}"></body></html>`);
  await page.screenshot({ path: path.join(assets, 'icon-background.png') });
  await iconPng(page, 2732, 0.39, PURPLE, path.join(assets, 'splash.png'));

  // Link previews.
  await ogImage(page, { title: 'لعبة جماعية للعائلة والأصدقاء', sub: 'خبّئ شيئاً في صندوقك، واكشف صناديق الآخرين!' }, path.join(icons, 'og.jpg'));
  for (const [route, file, sub, badge] of OG) await ogImage(page, { title: h1Of(route), sub, badge }, path.join(PUB, 'og', `${file}.jpg`));

  await browser.close();
  console.log('brand files written');
})();
