// Renders client/public/icons/icon.svg to the PNG sizes phones need.  Run: node scripts/make-icons.cjs
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '..', 'client', 'public', 'icons');
const svg = readFileSync(path.join(dir, 'icon.svg'), 'utf8');
// [file, size, padding%]: maskable icons keep the art inside the central safe zone.
const targets = [['icon-192.png', 192, 0], ['icon-512.png', 512, 0], ['maskable-512.png', 512, 12], ['apple-touch-icon.png', 180, 0]];

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [file, size, pad] of targets) {
    await page.setViewportSize({ width: size, height: size });
    const inner = Math.round(size * (1 - (2 * pad) / 100));
    await page.setContent(`<html><body style="margin:0;background:#1d1438;display:grid;place-items:center;width:${size}px;height:${size}px">
      <div style="width:${inner}px;height:${inner}px">${svg.replace('<svg ', `<svg width="${inner}" height="${inner}" `)}</div></body></html>`);
    await page.screenshot({ path: path.join(dir, file), omitBackground: false });
    console.log('wrote', file);
  }
  await browser.close();
})();
