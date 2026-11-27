// End-to-end: 3 players in separate browsers play a full game.
// Run with the production server up:  npm run build && PORT=3101 npm start  then  node tests/e2e.cjs
const { chromium, devices } = require('playwright');

const URL = process.env.E2E_URL ?? 'http://localhost:3101';
const SHOTS = process.env.E2E_SHOTS;

(async () => {
  const browser = await chromium.launch();
  const page = async () => (await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' })).newPage();
  const [a, b, c] = await Promise.all([page(), page(), page()]);
  const all = [a, b, c];
  const step = (msg) => console.log('✓', msg);

  // Lobby
  await a.goto(URL);
  await a.getByLabel('اسمك').fill('سارة');
  await a.getByRole('button', { name: 'إنشاء روم جديد' }).click();
  const code = (await a.getByTestId('room-code').textContent()).trim();
  step(`room created: ${code}`);
  for (const [p, name] of [[b, 'فهد'], [c, 'نورة']]) {
    await p.goto(`${URL}/?room=${code}`);
    await p.getByLabel('اسمك').fill(name);
    await p.getByRole('button', { name: 'دخول' }).click();
    await p.getByTestId('room-code').waitFor();
  }
  await a.getByRole('button', { name: 'ابدأ اللعبة' }).click();
  step('3 players joined, game started');

  // Hiding: typed with spelling variants, matched to the item list
  for (const [p, typed] of [[a, 'ملعقه'], [b, 'سياره'], [c, 'بسه']]) {
    await p.getByLabel('مثلاً: ملعقة، سيارة، قطة…').fill(typed);
    await p.getByRole('button', { name: /خبّئه/ }).click();
  }
  await a.getByText('دورك!').waitFor();
  step('items hidden, سارة starts');
  if (SHOTS) await a.screenshot({ path: `${SHOTS}/1-turn.png` });

  // Turn 1: سارة asks in her own words and guesses فهد's box
  await a.getByLabel('سؤالك').fill('هل هو معدن؟');
  await a.getByRole('button', { name: 'اسأل' }).click();
  await a.getByRole('button', { name: /هل هو مصنوع من المعدن.*نعم/ }).click();
  for (const p of all) await p.getByTestId('last-question').getByText('هل هو مصنوع من المعدن؟').waitFor();
  const bubbles = await b.locator('.answer-bubble').allTextContents();
  if (bubbles.length !== 3) throw new Error(`expected 3 answer bubbles, got ${bubbles}`);
  step(`answers shown above every box: ${bubbles.join(' | ')}`);
  if (SHOTS) await b.screenshot({ path: `${SHOTS}/2-answers.png` });

  await a.getByTestId('box-فهد').click();
  await a.getByLabel('اكتب تخمينك…').fill('سيارة');
  await a.getByRole('button', { name: /خمّن/ }).click();
  await c.locator('.box-card.opened').getByText('سيارة').waitFor();
  step('correct guess: فهد eliminated');

  // Turn 2: نورة
  await c.getByText('دورك!').waitFor();
  await c.getByLabel('سؤالك').fill('هل يوجد في المطبخ');
  await c.getByRole('button', { name: 'اسأل' }).click();
  await c.getByRole('button', { name: /نعم$/ }).click();
  await c.getByTestId('box-سارة').click();
  await c.getByLabel('اكتب تخمينك…').fill('معلقة');
  await c.getByRole('button', { name: /خمّن/ }).click();

  for (const p of all) await p.getByTestId('winner').getByText(/نورة/).waitFor();
  step('نورة wins: last closed box');
  if (SHOTS) await a.screenshot({ path: `${SHOTS}/3-results.png` });

  await browser.close();
  console.log('E2E passed');
})().catch((err) => {
  console.error('E2E failed:', err.message);
  process.exit(1);
});
