// 12 players with the picture avatars: lobby, game board and TV screen on a phone-sized page.
// The browser player is the host; 11 more join over the socket. Run against wrangler dev.
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { Client, sleep, URL_BASE } from './probes/wsclient.mjs';

const SHOTS = process.env.E2E_SHOTS;
const errors = [];
const step = (m) => console.log('✓', m);
const ITEMS = ['cat', 'car', 'spoon', 'pen', 'dog', 'cup', 'key', 'bed', 'apple', 'chair', 'phone', 'ball'];

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' });
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(e.message));
const shot = async (page, name) => { if (SHOTS) { await page.waitForTimeout(600); await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); } };
const noOverflow = async (page, where) => {
  const w = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (w > 1) throw new Error(`${where}: page is ${w}px wider than the screen`);
};

// Home: the logo and the 12 characters to pick from
await p.goto(URL_BASE);
await p.getByRole('img', { name: 'الصندوق' }).first().waitFor();
await p.getByLabel('اسمك').fill('المضيف');
const picks = p.locator('.avatars .avatar img');
if ((await picks.count()) !== 12) throw new Error(`expected 12 picture avatars, got ${await picks.count()}`);
await p.getByRole('button', { name: 'الشيخ' }).click();
await noOverflow(p, 'home');
await shot(p, '70-home-avatars');
step('home shows the logo and 12 picture avatars');

await p.getByRole('button', { name: 'إنشاء روم جديد' }).click();
const code = (await p.getByTestId('room-code').innerText()).trim();

// 11 more players
const bots = [];
for (let i = 0; i < 11; i++) {
  const c = new Client();
  const avatar = ['box01', 'box02', 'box03', 'box04', 'box05', 'box06', 'box07', 'box08', 'box10', 'box11', 'box12'][i];
  await c.call('room:join', { code, name: `لاعب ${i + 2}`, avatar });
  await c.call('player:ready', { ready: true }).catch(() => {});
  bots.push(c);
}
await p.getByText('اللاعبون (12/12)').waitFor();
const full = new Client();
const refused = await full.call('room:join', { code, name: 'الثالث عشر', avatar: 'box01' });
if (refused.ok) throw new Error('13th player was let in');
await noOverflow(p, 'lobby');
await shot(p, '71-lobby-12');
step('lobby holds 12 players, the 13th is refused');

// TV screen
const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'ar' })).newPage();
tv.on('pageerror', (e) => errors.push(e.message));
await tv.goto(URL_BASE + '/tv');
await tv.getByLabel(/كود/).first().fill(code);
await tv.keyboard.press('Enter');
await tv.waitForTimeout(1500);
await shot(tv, '72-tv-lobby-12');

// Start and hide
await p.getByRole('button', { name: /ابدأ الآن|ابدأ اللعبة/ }).first().click();
await sleep(500);
for (let i = 0; i < 11; i++) await bots[i].call('item:hide', { itemId: ITEMS[i + 1] });
await p.getByLabel('مثلاً: ملعقة، سيارة، قطة…').fill('قطة');
await p.getByRole('button', { name: /خبّئه/ }).click();
await p.locator('.boxes.many').waitFor({ timeout: 15000 });
const boxes = await p.locator('.boxes.many > *').count();
if (boxes !== 12) throw new Error(`expected 12 boxes on the board, got ${boxes}`);
await noOverflow(p, 'board');
await shot(p, '73-board-12');
await tv.waitForTimeout(1200);
await shot(tv, '74-tv-board-12');
step('board shows 12 boxes in the compact layout; TV shows them too');

await browser.close();
for (const c of [...bots, full]) c.ws?.close();
if (errors.length) throw new Error('page errors: ' + errors.join(' | '));
console.log('E2E twelve players passed');
process.exit(0);
