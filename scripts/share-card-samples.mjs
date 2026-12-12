// Draws the result picture (client/src/shareCard.ts) for three sample rounds in a real browser, with
// the real font and pictures, and saves them to docs/screenshots/: share-card-classic.png,
// share-card-tie.png and share-card-harmony.png.  Run: node scripts/share-card-samples.mjs [outDir]
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');

const out = process.argv[2] ?? new URL('../docs/screenshots/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const server = await createServer({ configFile: new URL('../vite.config.ts', import.meta.url).pathname, server: { port: 5199, strictPort: true }, logLevel: 'error' });
await server.listen();

const p = (name, avatar, chest, place) => ({ name, avatar, chest, ...(place ? { place } : {}) });
const SAMPLES = {
  classic: {
    mode: 'classic', icon: '🥄', heroes: [p('نورة', 'box04', 1)],
    line1: 'خبّى «ملعقة»', line2: 'وما أحد كشف صندوقه في 9 أدوار',
    others: [p('خالد', 'box12', 4, 'الثاني'), p('سارة', 'box07', 3, 'الثالث'), p('عبدالرحمن بن عبدالعزيز', 'box02', 2, 'الرابع')],
    dare: 'تقدرون تهزمونه؟',
  },
  tie: {
    mode: 'classic', heroes: [p('فهد', 'box09', 2), p('ريم', 'box05', 3)],
    line1: 'خبّوا «مفتاح» و«قطة»', line2: 'وما أحد كشف صناديقهم في 12 دوراً',
    others: [p('بدر', 'box01', 1, 'الثالث'), p('جود', '🦊', 4, 'الرابع')],
    dare: 'تقدرون تهزمونهم؟',
  },
  harmony: {
    mode: 'harmony', heroes: [p('سارة', 'box07', 1)],
    line1: 'الأكثر تناغماً في الشلة', line2: 'فكّروا مثل بعض في 7 صناديق',
    others: [p('بدر', 'box02', 2, 'الثاني'), p('جود', 'box03', 3, 'الثالث'), p('ناصر', 'box10', 4, 'الرابع')],
    dare: 'تقدرون تهزمونه؟',
  },
};

const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto('http://localhost:5199/share-card-samples');
for (const [name, data] of Object.entries(SAMPLES)) {
  const url = await page.evaluate(async (d) => {
    const m = await import('/src/shareCard.ts');
    const blob = await m.renderShareCard(d);
    return new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
  }, data);
  writeFileSync(`${out}/share-card-${name}.png`, Buffer.from(url.split(',')[1], 'base64'));
  console.log(`saved share-card-${name}.png`);
}
await browser.close();
await server.close();
