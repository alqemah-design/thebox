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
// The TV page shows everything on one screen, whatever its size: nothing cut at the top or bottom.
const tvFits = async (page, where) => {
  for (const [width, height] of [[1920, 1080], [1280, 720], [1024, 576], [960, 540], [1080, 1920], [800, 450]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(400);
    const r = await page.evaluate(() => {
      const m = document.querySelector('main.tv');
      const box = m.getBoundingClientRect();
      const out = [...m.querySelectorAll('*')].filter((e) => {
        const b = e.getBoundingClientRect();
        return b.height > 0 && !e.closest('.reactions') && (b.bottom > box.bottom + 2 || b.top < box.top - 2);
      }).length;
      return { over: m.scrollHeight - m.clientHeight, wide: m.scrollWidth - m.clientWidth, out, fit: getComputedStyle(m).getPropertyValue('--fit') };
    });
    if (r.over > 2 || r.wide > 2 || r.out) throw new Error(`TV ${where} at ${width}×${height} does not fit: ${JSON.stringify(r)}`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/tv-${where}-${width}x${height}.png` });
  }
  await page.setViewportSize({ width: 1280, height: 720 });
};
const noOverflow = async (page, where) => {
  const w = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (w > 1) throw new Error(`${where}: page is ${w}px wider than the screen`);
};

// Home: the logo and every character to pick from (20: 12 men and 8 women)
await p.goto(URL_BASE);
await p.getByRole('img', { name: 'الصندوق' }).first().waitFor();
await p.getByLabel('اسمك').fill('المضيف');
await p.getByTestId('home-avatars').locator('summary').click();
const picks = p.locator('.avatars .avatar img');
if ((await picks.count()) !== 20) throw new Error(`expected 20 picture avatars, got ${await picks.count()}`);
await p.getByRole('button', { name: 'الشيخ' }).click();
await noOverflow(p, 'home');
await shot(p, '70-home-avatars');
step('home shows the logo and 20 picture avatars');

await p.getByRole('button', { name: 'إنشاء غرفة جديدة' }).click();
const code = (await p.getByTestId('room-code').innerText()).trim();

// Two players ask for the host's character (الشيخ): each gets a different, free one.
const bots = [];
const join = async (name, avatar) => {
  const c = new Client();
  c.st = null; c.on('state:update', (st) => (c.st = st));
  const r = await c.call('room:join', { code, name, avatar });
  if (!r.ok) throw new Error(`join failed: ${r.error}`);
  await c.call('player:ready', { ready: true }).catch(() => {});
  bots.push(c);
  return c;
};
await join('لاعب 2', 'box09');
await join('لاعب 3', 'box09');
await sleep(300);
const firstAvatars = bots[1].st.players.map((x) => x.avatar);
if (new Set(firstAvatars).size !== 3) throw new Error(`avatars repeat in the room: ${firstAvatars}`);

// The lobby switcher greys out taken characters, and a free one can be picked.
const sw = p.getByTestId('avatar-switch');
await sw.locator('summary').click();
await sw.locator('button.avatar.taken').nth(1).waitFor();
if ((await sw.locator('button.avatar.taken').count()) !== 2) throw new Error('taken characters not greyed out');
await sw.getByRole('button', { name: 'الرايق', exact: true }).click();
await sw.locator('summary').getByText('الرايق').waitFor();
const refusedSwitch = await bots[0].call('player:avatar', { avatar: 'box04' });
if (refusedSwitch.ok) throw new Error('switched to a taken character');
await noOverflow(p, 'lobby switcher');
await shot(p, '70b-lobby-switcher');
step('no repeated characters: taken ones are reassigned on joining, greyed out and refused when switching');

// 9 more players (some ask for taken characters on purpose)
for (let i = 4; i <= 12; i++) await join(`لاعب ${i}`, i % 3 === 0 ? 'box04' : `box${String(i).padStart(2, '0')}`);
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
await tv.getByText('أو اكتب كود الغرفة بنفسك').click();
await tv.getByLabel('كود الغرفة').fill(code);
await tv.keyboard.press('Enter');
await tv.waitForTimeout(1500);
await shot(tv, '72-tv-lobby-12');
await tvFits(tv, 'lobby');

// Start and hide
await p.getByRole('button', { name: /ابدأ الآن|ابدأ اللعبة/ }).first().click();
await sleep(500);
for (let i = 0; i < 11; i++) {
  await bots[i].call('item:hide', { itemId: ITEMS[i + 1] });
  await bots[i].call('card:draw'); // power cards are on by default
}
const all12 = bots[0].st.players.map((x) => x.avatar);
if (new Set(all12).size !== 12) throw new Error(`12 players should have 12 different characters: ${all12}`);
await p.getByLabel('مثلاً: ملعقة، سيارة، قطة…').fill('قطة');
await p.getByRole('button', { name: /خبّئه/ }).click();
await p.getByTestId('card-slot-0').click();
await p.locator('.boxes.many').waitFor({ timeout: 15000 });
const boxes = await p.locator('.boxes.many > *').count();
if (boxes !== 12) throw new Error(`expected 12 boxes on the board, got ${boxes}`);
await noOverflow(p, 'board');
await shot(p, '73-board-12');
await tv.waitForTimeout(1200);
await shot(tv, '74-tv-board-12');
await tvFits(tv, 'board');
step('the TV fits everything on screen at every size');
step('board shows 12 boxes in the compact layout; TV shows them too');

await browser.close();
for (const c of [...bots, full]) c.ws?.close();
if (errors.length) throw new Error('page errors: ' + errors.join(' | '));
console.log('E2E twelve players passed');
process.exit(0);
