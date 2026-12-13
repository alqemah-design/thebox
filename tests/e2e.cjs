// End-to-end: 3 players in separate browsers play a full game.
// Run with the production server up:  npm run build && PORT=3101 npm start  then  node tests/e2e.cjs
const { chromium, devices } = require('playwright');

const URL = process.env.E2E_URL ?? 'http://localhost:8787';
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
  await a.getByRole('button', { name: 'إنشاء غرفة جديدة' }).click();
  const code = (await a.getByTestId('room-code').textContent()).trim();
  step(`room created: ${code}`);
  for (const [p, name] of [[b, 'فهد'], [c, 'نورة']]) {
    await p.goto(`${URL}/?room=${code}`);
    await p.getByLabel('اسمك').fill(name);
    await p.getByRole('button', { name: 'دخول' }).click();
    await p.getByTestId('room-code').waitFor();
  }
  await b.getByRole('button', { name: /أنا جاهز/ }).click();
  await a.getByTestId('ready-count').getByText('جاهز 2 من 3').waitFor();
  for (const p of [a, c]) { // «ابدأ» and «أنا جاهز» stay on screen, in the bar at the bottom
    const bar = await p.getByTestId('lobby-actions').boundingBox();
    if (!bar || bar.y < 0 || bar.y + bar.height > p.viewportSize().height + 1) throw new Error('lobby buttons off screen: ' + JSON.stringify(bar));
  }
  await a.getByRole('button', { name: /ابدأ الآن/ }).click(); // host chooses not to wait for نورة
  step('3 players joined, host started before everyone was ready');

  // Hiding: typed with spelling variants, matched to the item list
  for (const [p, typed] of [[a, 'ملعقه'], [b, 'سياره'], [c, 'بسه']]) {
    await p.getByLabel('مثلاً: ملعقة، سيارة، قطة…').fill(typed);
    await p.getByRole('button', { name: /خبّئه/ }).click();
    await p.getByTestId('card-slot-0').click(); // power cards are on by default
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
  await a.getByRole('region', { name: 'صندوق فهد' }).getByRole('button', { name: /خمّن هذا الصندوق/ }).click();
  await a.getByLabel('اكتب تخمينك…').fill('سيارة');
  await a.locator('.picker').getByRole('button', { name: /خمّن/ }).click();
  await c.locator('.box-card.opened').getByText('سيارة').waitFor();
  step('correct guess: فهد eliminated');

  // Turn 2: نورة
  await c.getByText('دورك!').waitFor();
  await c.getByLabel('سؤالك').fill('هل يوجد في المطبخ');
  await c.getByRole('button', { name: 'اسأل' }).click();
  await c.getByRole('button', { name: /نعم$/ }).click();
  await c.getByTestId('box-سارة').click();
  await c.getByRole('region', { name: 'صندوق سارة' }).getByRole('button', { name: /خمّن هذا الصندوق/ }).click();
  await c.getByLabel('اكتب تخمينك…').fill('معلقة');
  await c.locator('.picker').getByRole('button', { name: /خمّن/ }).click();

  for (const p of all) await p.getByTestId('winner').getByText(/نورة/).waitFor();
  await a.getByTestId('game-stats').getByText('كشفه: سارة (الدور 1)').waitFor();
  await a.waitForTimeout(1600);
  if (await a.locator('.toast').count()) throw new Error('a floating message covers the results: ' + (await a.locator('.toast').allTextContents()).join(' | '));
  step('نورة wins: last closed box; per-game stats shown');

  // Full-screen box viewer: open, swipe, back
  await a.getByRole('button', { name: /جولة جديدة/ }).click();
  for (const p of [b, c]) await p.getByRole('button', { name: /أنا جاهز/ }).click();
  await a.getByRole('button', { name: 'ابدأ اللعبة 🚀' }).click();
  for (const [p, typed] of [[a, 'قلم'], [b, 'خلخال'], [c, 'بنادول']]) {
    await p.getByLabel('مثلاً: ملعقة، سيارة، قطة…').fill(typed);
    await p.getByRole('button', { name: /خبّئه/ }).click();
    await p.getByTestId('card-slot-0').click(); // power cards are on by default
  }
  await a.getByLabel('سؤالك').fill('هل له علاقة بالعلاج');
  await a.getByRole('button', { name: 'اسأل' }).click();
  await a.getByRole('button', { name: /نعم$/ }).click();
  await b.getByTestId('box-نورة').click();
  await b.getByTestId('viewer-count').getByText('3 / 3').waitFor();
  const track = b.locator('.viewer-track');
  await track.evaluate((el) => el.scrollBy({ left: el.clientWidth, behavior: 'instant' })); // swipe
  await b.getByTestId('viewer-count').getByText('2 / 3').waitFor();
  await b.getByRole('button', { name: /كل الصناديق/ }).click();
  await b.locator('.viewer').waitFor({ state: 'detached' });
  step('box viewer opens full screen, swipes between boxes, back returns to grid');

  await a.getByRole('button', { name: '⏭️ مرّر الدور' }).click();
  await b.getByLabel('سؤالك').fill('هل يلبس');
  await b.getByRole('button', { name: 'اسأل' }).click();
  await b.getByRole('button', { name: /نعم$/ }).click();
  await b.getByTestId('box-نورة').click();
  await b.getByRole('region', { name: 'صندوق نورة' }).getByRole('button', { name: /خمّن هذا الصندوق/ }).click();
  await b.getByLabel('اكتب تخمينك…').fill('بنادول');
  await b.locator('.picker').getByRole('button', { name: /خمّن/ }).click();
  await c.getByText('دورك!').waitFor({ state: 'detached' }).catch(() => {});
  await a.getByText('دورك!').waitFor();
  await a.getByLabel('سؤالك').fill('هل هو معدن');
  await a.getByRole('button', { name: 'اسأل' }).click();
  await a.getByRole('button', { name: /نعم$/ }).click();
  await a.getByTestId('box-فهد').click();
  await a.getByRole('region', { name: 'صندوق فهد' }).getByRole('button', { name: /خمّن هذا الصندوق/ }).click();
  await a.getByLabel('اكتب تخمينك…').fill('خلخال');
  await a.locator('.picker').getByRole('button', { name: /خمّن/ }).click();
  await a.getByRole('tab', { name: /كل الجولات \(2\)/ }).click();
  await a.getByTestId('series-stats').waitFor();
  step('second round finished; all-rounds leaderboard shown');
  if (SHOTS) await a.screenshot({ path: `${SHOTS}/3-results.png` });

  await browser.close();
  console.log('E2E passed');
})().catch((err) => {
  console.error('E2E failed:', err.message);
  process.exit(1);
});
