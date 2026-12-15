// Takes screenshots of every screen during two 4-player rounds.
// Usage: server running on E2E_URL, then  node scripts/screenshots.cjs <out-dir>
const { chromium, devices } = require('playwright');

const URL = process.env.E2E_URL ?? 'http://localhost:8787';
const OUT = process.argv[2] ?? 'screenshots';
const AVATARS = { سارة: 'الغامض', فهد: 'أبو شماغ', نورة: 'المفجوع', خالد: 'الرايق' };

(async () => {
  const browser = await chromium.launch();
  const page = async () => (await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' })).newPage();
  const players = await Promise.all([page(), page(), page(), page()]);
  const [a, b, c, d] = players;
  const shot = async (p, name) => {
    await p.waitForTimeout(900); // let animations settle
    await p.screenshot({ path: `${OUT}/${name}.png` });
    console.log('saved', name);
  };
  const join = async (p, name, url) => {
    await p.goto(url);
    await p.getByLabel('اسمك').fill(name);
    await p.getByTestId('home-avatars').locator('summary').click(); // the characters fold away until opened
    await p.getByRole('button', { name: AVATARS[name] }).click();
  };
  const hide = async (p, typed) => {
    await p.getByLabel('مثلاً: ملعقة، سيارة، قطة…').fill(typed);
    await p.getByRole('button', { name: /خبّئه/ }).click();
    await p.getByTestId('card-slot-0').click(); // power cards are on by default
  };
  const ask = async (p, q) => {
    await p.getByText('دورك!').waitFor();
    await p.getByLabel('سؤالك').fill(q);
    await p.getByRole('button', { name: 'اسأل' }).click();
    await p.getByRole('button', { name: /نعم$/ }).click();
  };
  const pass = (p) => p.getByRole('button', { name: '⏭️ مرّر الدور' }).click();
  const guess = async (p, who, typed) => {
    await p.getByTestId(`box-${who}`).click();
    await p.getByRole('region', { name: `صندوق ${who}` }).getByRole('button', { name: /خمّن هذا الصندوق/ }).click();
    await p.getByLabel('اكتب تخمينك…').fill(typed);
    await p.locator('.picker').getByRole('button', { name: /خمّن/ }).click();
  };

  // Lobby
  await join(a, 'سارة', URL);
  await shot(a, '01-home');
  await a.getByRole('button', { name: 'إنشاء غرفة جديدة' }).click();
  const code = (await a.getByTestId('room-code').textContent()).trim();
  for (const [p, name] of [[b, 'فهد'], [c, 'نورة'], [d, 'خالد']]) {
    await join(p, name, `${URL}/?room=${code}`);
    await p.getByRole('button', { name: 'دخول' }).click();
    await p.getByTestId('room-code').waitFor();
  }
  await b.getByRole('button', { name: /أنا جاهز/ }).click();
  await c.getByRole('button', { name: /أنا جاهز/ }).click();
  await a.getByTestId('ready-count').getByText('جاهز 3 من 4').waitFor();
  await shot(a, '02-lobby-host');
  await d.getByRole('button', { name: /أنا جاهز/ }).click();
  await a.getByRole('button', { name: 'ابدأ اللعبة 🚀' }).click();

  // Hiding (with hard ideas)
  await b.getByText('🔥 تبي تصعّبها؟').waitFor();
  await shot(b, '03-hide-hard-ideas');
  await hide(b, 'خلخال');
  await shot(b, '04-hide-done');
  await hide(a, 'قشر موز');
  await hide(c, 'بنادول');
  await hide(d, 'سلك شاحن');

  // Turn 1
  await a.getByText('دورك!').waitFor();
  await a.getByLabel('سؤالك').fill('يحمل باليد؟');
  await a.getByRole('button', { name: 'اسأل' }).click();
  await a.getByText('هل تقصد:').waitFor();
  await shot(a, '05-question-match');
  await a.getByRole('button', { name: /يُحمل باليد.*نعم/ }).click();
  await c.getByTestId('last-question').waitFor();
  await shot(c, '06-answers-on-boxes');
  await pass(a);
  await ask(b, 'هل هو من صنع الانسان');
  await pass(b);
  await ask(c, 'هل يلبس');
  await pass(c);
  await ask(d, 'هل يعمل بالكهرباء');

  // Full-screen viewer, then swipe to the next box
  await a.getByTestId('box-فهد').click();
  await a.getByTestId('viewer-count').waitFor();
  await shot(a, '07-viewer');
  await a.locator('.viewer-track').evaluate((el) => el.scrollBy({ left: -el.clientWidth, behavior: 'instant' }));
  await shot(a, '08-viewer-swiped');
  await a.getByRole('button', { name: /كل الصناديق/ }).click();
  await pass(d);

  // سارة guesses فهد from the viewer
  await ask(a, 'هل هو معدن');
  await a.getByTestId('box-فهد').click();
  await a.getByRole('region', { name: 'صندوق فهد' }).getByRole('button', { name: /خمّن هذا الصندوق/ }).click();
  await a.getByLabel('اكتب تخمينك…').fill('خلخال');
  await shot(a, '09-guess');
  await a.locator('.picker').getByRole('button', { name: /خمّن/ }).click();
  await c.locator('.box-card.opened').getByText('خلخال').waitFor();
  await shot(c, '10-box-opened');

  // Finish round 1
  await ask(c, 'هل هو دواء');
  await guess(c, 'خالد', 'شاحن');
  await ask(a, 'هل يؤكل');
  await guess(a, 'نورة', 'بنادول');
  await a.getByTestId('winner').waitFor();
  await a.waitForTimeout(3200); // let the toast disappear
  await shot(a, '11-results-round');

  // Round 2 for the overall leaderboard
  await a.getByRole('button', { name: /جولة جديدة/ }).click();
  for (const p of [b, c, d]) await p.getByRole('button', { name: /أنا جاهز/ }).click();
  await a.getByRole('button', { name: 'ابدأ اللعبة 🚀' }).click();
  for (const [p, typed] of [[a, 'كرة تنس'], [b, 'مقص اظافر'], [c, 'ازرار قميص'], [d, 'بذور البطيخ']]) await hide(p, typed);
  await ask(a, 'هل هو للرياضة');
  await guess(a, 'خالد', 'بذور البطيخ');
  await ask(b, 'هل يزرع');
  await guess(b, 'سارة', 'كرة تنس');
  await ask(c, 'هل هو حاد');
  await guess(c, 'فهد', 'مقص اظافر');
  await c.getByTestId('winner').waitFor();
  await c.getByRole('tab', { name: /كل الجولات/ }).click();
  await c.waitForTimeout(3200);
  await shot(c, '12-results-all-rounds');

  await browser.close();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
