// Takes screenshots of every screen during a 4-player game.
// Usage: server running on E2E_URL, then  node scripts/screenshots.cjs <out-dir>
const { chromium, devices } = require('playwright');

const URL = process.env.E2E_URL ?? 'http://localhost:3101';
const OUT = process.argv[2] ?? 'screenshots';

(async () => {
  const browser = await chromium.launch();
  const page = async () => (await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' })).newPage();
  const players = await Promise.all([page(), page(), page(), page()]);
  const [a, b, c, d] = players;
  const shot = async (p, name) => {
    await p.waitForTimeout(700); // let animations settle
    await p.screenshot({ path: `${OUT}/${name}.png` });
    console.log('saved', name);
  };

  await a.goto(URL);
  await a.getByLabel('اسمك').fill('سارة');
  await shot(a, '01-home');
  await a.getByRole('button', { name: 'إنشاء روم جديد' }).click();
  const code = (await a.getByTestId('room-code').textContent()).trim();
  for (const [p, name] of [[b, 'فهد'], [c, 'نورة'], [d, 'خالد']]) {
    await p.goto(`${URL}/?room=${code}`);
    await p.getByLabel('اسمك').fill(name);
    await p.getByRole('button', { name: 'دخول' }).click();
    await p.getByTestId('room-code').waitFor();
  }
  await a.getByText('خالد').waitFor();
  await shot(a, '02-lobby');
  await a.getByRole('button', { name: 'ابدأ اللعبة' }).click();

  // Hiding: one player types a word that is not in the list to show suggestions
  await b.getByLabel('مثلاً: ملعقة، سيارة، قطة…').fill('كاسة شاي');
  await shot(b, '03-hide-suggestions');
  for (const [p, typed] of [[a, 'جوال'], [b, 'ملعقه'], [c, 'بطيخ'], [d, 'سياره']]) {
    await p.getByLabel('مثلاً: ملعقة، سيارة، قطة…').fill(typed);
    if (p === a) await shot(a, '04-hide-found');
    await p.getByRole('button', { name: /خبّئه/ }).click();
  }

  // Turn 1: سارة types a question, sees the match
  await a.getByText('دورك!').waitFor();
  await shot(a, '05-my-turn');
  await a.getByLabel('سؤالك').fill('يحمل باليد؟');
  await a.getByRole('button', { name: 'اسأل' }).click();
  await a.getByText('هل تقصد:').waitFor();
  await shot(a, '06-question-match');
  await a.getByRole('button', { name: /يُحمل باليد.*نعم/ }).click();
  await c.getByTestId('last-question').waitFor();
  await shot(c, '07-answers-on-boxes');
  await a.getByRole('button', { name: 'تمرير الدور بدون تخمين' }).click();

  // A few more turns to build up the answer history under each box
  const ask = async (p, q) => {
    await p.getByText('دورك!').waitFor();
    await p.getByLabel('سؤالك').fill(q);
    await p.getByRole('button', { name: 'اسأل' }).click();
    await p.getByRole('button', { name: /نعم$/ }).click();
  };
  await ask(b, 'هل يؤكل');
  await b.getByRole('button', { name: 'تمرير الدور بدون تخمين' }).click();
  await ask(c, 'هل له شاشة');

  // نورة guesses سارة's box
  await c.getByTestId('box-سارة').click();
  await c.getByLabel('اكتب تخمينك…').fill('موبايل');
  await shot(c, '08-guess');
  await c.getByRole('button', { name: /خمّن/ }).click();
  await d.locator('.box-card.opened').getByText('جوال').waitFor();
  await shot(d, '09-box-opened');

  // Finish: خالد and فهد get guessed
  await ask(d, 'هل هو فاكهة');
  await d.getByTestId('box-نورة').click();
  await d.getByLabel('اكتب تخمينك…').fill('بطيخ');
  await d.getByRole('button', { name: /خمّن/ }).click();
  await ask(b, 'هل هو كبير');
  await b.getByTestId('box-خالد').click();
  await b.getByLabel('اكتب تخمينك…').fill('سيارة');
  await b.getByRole('button', { name: /خمّن/ }).click();
  await a.getByTestId('winner').waitFor();
  await a.waitForTimeout(3200); // let the toast disappear
  await shot(a, '10-results');

  await browser.close();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
