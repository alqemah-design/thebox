// Landing page, TV button and guided tour, against wrangler dev.
const { chromium, devices } = require('playwright');

const URL = process.env.E2E_URL ?? 'http://localhost:8787';
const SHOTS = process.env.E2E_SHOTS;
const step = (m) => console.log('✓', m);
const errors = [];

(async () => {
  const browser = await chromium.launch();
  // A "real visitor": automated browsers skip the automatic tour, so pretend we are not one.
  const visitor = async (opts = devices['iPhone 13']) => {
    const ctx = await browser.newContext({ ...opts, locale: 'ar' });
    await ctx.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }));
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => m.type() === 'error' && !/fonts\.g/.test(m.text()) && errors.push(m.text()));
    return p;
  };
  const shot = async (p, name, full = false) => { if (SHOTS) { await p.waitForTimeout(700); await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: full }); } };

  // ---- First visit: the tour opens by itself ----
  const p = await visitor();
  await p.goto(URL);
  const tour = p.getByTestId('tour');
  await tour.waitFor();
  await tour.getByRole('heading', { name: 'أهلاً في الصندوق!' }).waitFor();
  await shot(p, '30-tour-1');
  for (const title of ['خبّئ شيئاً', 'اسأل بكلامك', 'خمّن واكشف', 'آخر صندوق يفوز']) {
    await tour.getByRole('button', { name: 'التالي' }).click();
    await tour.getByRole('heading', { name: title }).waitFor();
    if (title === 'خمّن واكشف') await shot(p, '31-tour-4');
  }
  await tour.getByRole('button', { name: /يلا نلعب/ }).click();
  await tour.waitFor({ state: 'detached' });
  await p.waitForTimeout(700);
  if (!(await p.evaluate(() => document.activeElement?.getAttribute('autocomplete') === 'nickname'))) throw new Error('name field not focused after the tour');
  step('first visit: 5-step tour opens by itself; "يلا نلعب" closes it and puts you in the name field');

  await p.reload();
  await p.getByRole('button', { name: 'ابدأ اللعب الآن 🚀' }).first().waitFor();
  if (await p.getByTestId('tour').count()) throw new Error('tour shown again after it was seen');
  step('tour does not come back on the next visit');

  // ---- Landing page ----
  await p.evaluate(() => window.scrollTo(0, 0));
  await shot(p, '32-landing-top');
  await shot(p, '33-landing-full', true);
  for (const h of ['كيف تلعب لعبة الصندوق؟', 'طرق اللعب', 'أقسام اللعبة', 'ليش الصندوق؟', 'متى تلعبها؟', 'جاهزين للسهرة؟']) await p.getByRole('heading', { name: h }).waitFor();
  await p.getByRole('button', { name: 'ابدأ اللعب الآن 🚀' }).first().click();
  await p.waitForTimeout(800);
  if (!(await p.evaluate(() => document.activeElement?.getAttribute('autocomplete') === 'nickname'))) throw new Error('"start" does not focus the name field');
  step('landing: hero, how to play, modes, features, final call; "ابدأ" jumps to the start card');

  // Tour button replays the tour; Escape closes; arrow keys move
  await p.getByRole('button', { name: '🎬 جولة تعريفية' }).first().click();
  await p.getByTestId('tour').getByRole('heading', { name: 'أهلاً في الصندوق!' }).waitFor();
  await p.keyboard.press('ArrowLeft');
  await p.getByTestId('tour').getByRole('heading', { name: 'خبّئ شيئاً' }).waitFor();
  await p.keyboard.press('Escape');
  await p.getByTestId('tour').waitFor({ state: 'detached' });
  step('"جولة تعريفية" replays the tour; arrow keys and Escape work');

  // TV buttons (hero and start card) go to the TV screen
  const tvButtons = p.getByRole('link', { name: /اعرض على التلفزيون/ });
  if ((await tvButtons.count()) < 2) throw new Error('missing TV buttons');
  await tvButtons.first().click();
  await p.waitForURL(/\/tv$/);
  await p.getByRole('heading', { name: 'شاشة العرض' }).waitFor();
  step('TV button on the home page opens the TV screen');

  // ---- Sizes ----
  for (const w of [320, 375, 768, 1280]) {
    await p.goto(URL);
    await p.setViewportSize({ width: w, height: 800 });
    await p.getByRole('heading', { name: 'كيف تلعب لعبة الصندوق؟' }).waitFor();
    const o = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (o > 1) throw new Error(`landing scrolls sideways by ${o}px at ${w}px`);
  }
  await p.setViewportSize({ width: 1280, height: 800 });
  await shot(p, '34-landing-desktop');
  step('no sideways scrolling at 320/375/768/1280px');

  // ---- Invite link: straight to joining, no landing, no tour ----
  const q = await visitor();
  await q.goto(`${URL}/?room=ABCD`);
  await q.getByText('أنت مدعو للعب!').waitFor();
  if (await q.getByTestId('tour').count()) throw new Error('tour shown on an invite link');
  if (await q.getByRole('heading', { name: 'كيف تلعب لعبة الصندوق؟' }).count()) throw new Error('landing shown on an invite link');
  await shot(q, '35-invite');
  step('invite link: goes straight to joining (no landing, no tour)');

  // ---- The release number in the footer: "version" in package.json, on the home page and in the static pages' HTML ----
  const release = require('../package.json').version;
  const shown = (await p.getByTestId('app-release').innerText()).trim();
  if (shown !== `النسخة ${release}`) throw new Error(`footer release: ${shown}`);
  for (const path of ['/', '/privacy', '/about']) {
    const html = await (await fetch(`${URL}${path}`)).text();
    if (!html.includes(`>${release}</span>`)) throw new Error(`release ${release} missing in the footer of ${path}`);
  }
  step(`footer shows «النسخة ${release}» (home page and static pages)`);

  if (errors.length) throw new Error('page errors:\n' + errors.join('\n'));
  step('no page errors');
  await browser.close();
  console.log('E2E landing passed');
})().catch((err) => {
  console.error('E2E landing failed:', err.message);
  process.exit(1);
});
