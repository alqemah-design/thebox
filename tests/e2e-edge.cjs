// Edge cases in real browsers: reload, leave, kick, keyboard, screen sizes, console errors, headers.
const { chromium, devices } = require('playwright');

const URL = process.env.E2E_URL ?? 'http://localhost:8787';
const step = (m) => console.log('✓', m);
const errors = [];

(async () => {
  const browser = await chromium.launch();
  const page = async (opts = devices['iPhone 13']) => {
    const p = await (await browser.newContext({ ...opts, locale: 'ar' })).newPage();
    p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('dialog', (d) => d.accept());
    return p;
  };
  const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  const join = async (p, name, code) => {
    await p.goto(code ? `${URL}/?room=${code}` : URL);
    await p.getByLabel('اسمك').fill(name);
    await p.getByRole('button', { name: code ? 'دخول' : 'إنشاء غرفة جديدة' }).click();
    await p.getByTestId('room-code').waitFor();
    return (await p.getByTestId('room-code').textContent()).trim();
  };

  // Security headers
  const res = await fetch(URL);
  for (const h of ['content-security-policy', 'x-content-type-options', 'x-frame-options', 'referrer-policy']) {
    if (!res.headers.get(h)) throw new Error(`missing header ${h}`);
  }
  if (res.headers.get('x-powered-by')) throw new Error('x-powered-by leaks');
  step('security headers present');

  // Kick in the lobby
  const a = await page(), b = await page(), c = await page(), d = await page();
  const code = await join(a, 'سارة');
  await join(b, 'فهد', code);
  await join(c, 'نورة', code);
  await join(d, 'مزعج', code);
  await a.getByRole('button', { name: 'إخراج مزعج' }).click();
  await d.getByText('أخرجك المضيف من الغرفة').waitFor();
  await a.getByText('مزعج').waitFor({ state: 'detached' });
  step('host removes a player from the lobby; the player is told');

  // Small screens: no sideways scrolling on any screen
  const widths = [320, 375, 768, 1280];
  const check = async (label) => {
    for (const w of widths) {
      await a.setViewportSize({ width: w, height: 800 });
      const o = await overflow(a);
      if (o > 1) throw new Error(`${label}: page scrolls sideways by ${o}px at ${w}px`);
    }
    await a.setViewportSize({ width: 390, height: 844 });
  };
  await check('lobby');
  for (const p of [b, c]) await p.getByRole('button', { name: /أنا جاهز/ }).click();
  await a.getByRole('button', { name: 'ابدأ اللعبة 🚀' }).click();
  await a.getByText('🔥 تبي تصعّبها؟').waitFor();
  await check('hide');
  for (const [p, t] of [[a, 'قلم'], [b, 'خلخال'], [c, 'بنادول']]) {
    await p.getByLabel('مثلاً: ملعقة، سيارة، قطة…').fill(t);
    await p.getByRole('button', { name: /خبّئه/ }).click();
    await p.getByTestId('card-slot-0').click(); // power cards are on by default
  }
  await a.getByText('دورك!').waitFor();
  await check('game');
  step('no sideways scrolling at 320/375/768/1280px (lobby, hide, game)');

  // Reload mid-game: the player is back in the same seat
  await b.reload();
  await b.getByText('دور', { exact: false }).first().waitFor();
  await b.getByTestId('box-فهد').waitFor();
  const mine = await b.locator('.mine').textContent();
  if (!mine.includes('خلخال')) throw new Error('rejoin lost my item');
  step('reload mid-game returns the player to their seat with their item');

  // Keyboard in the viewer
  await a.getByLabel('سؤالك').fill('هل يلبس');
  await a.getByRole('button', { name: 'اسأل' }).click();
  await a.getByRole('button', { name: /نعم$/ }).click();
  await c.getByTestId('box-سارة').click();
  await c.getByTestId('viewer-count').getByText('1 / 3').waitFor();
  await c.keyboard.press('ArrowLeft');
  await c.getByTestId('viewer-count').getByText('2 / 3').waitFor();
  await c.keyboard.press('Escape');
  await c.locator('.viewer').waitFor({ state: 'detached' });
  await a.setViewportSize({ width: 320, height: 640 });
  await a.getByTestId('box-فهد').click();
  if ((await overflow(a)) > 1) throw new Error('viewer scrolls sideways at 320px');
  await a.keyboard.press('Escape');
  await a.setViewportSize({ width: 390, height: 844 });
  step('viewer: arrow keys move between boxes, Escape closes, fits 320px');

  // Leave mid-game with the button: the others carry on
  await a.getByRole('button', { name: '⏭️ مرّر الدور' }).click();
  await b.getByText('دورك!').waitFor();
  await b.getByRole('button', { name: 'خروج من الجولة' }).click();
  await b.getByLabel('اسمك').waitFor();
  await c.getByText('دورك!').waitFor();
  await c.locator('.box-card.opened').getByText('خلخال').waitFor();
  step('a player who leaves mid-turn is out, their box opens, play moves on at once');

  // Finish: نورة guesses سارة
  await c.getByLabel('سؤالك').fill('هل هو للدراسة');
  await c.getByRole('button', { name: 'اسأل' }).click();
  await c.getByRole('button', { name: /نعم$/ }).click();
  await c.getByTestId('box-سارة').click();
  await c.getByRole('region', { name: 'صندوق سارة' }).getByRole('button', { name: /خمّن هذا الصندوق/ }).click();
  await c.getByLabel('اكتب تخمينك…').fill('قلم');
  await c.locator('.picker').getByRole('button', { name: /خمّن/ }).click();
  await c.getByTestId('winner').getByText(/نورة/).waitFor();
  await c.getByTestId('game-stats').getByText('خارج الجولة').waitFor();
  await check('results');
  step('results list the player who left; results fit all widths');

  // Host left the room at results: role passes on
  await a.getByRole('button', { name: 'خروج' }).click();
  await c.getByRole('button', { name: /جولة جديدة/ }).waitFor();
  step('host leaves at the results: another player becomes host');

  const real = errors.filter((e) => !/fonts\.(googleapis|gstatic)/.test(e));
  if (real.length) throw new Error('console errors:\n' + real.join('\n'));
  step('no console or page errors (CSP does not block the app)');

  await browser.close();
  console.log('E2E edge passed');
})().catch((err) => {
  console.error('E2E edge failed:', err.message);
  process.exit(1);
});
