// Cloudflare-specific checks in real browsers against `wrangler dev`:
//  - two tabs of one player: closing one does not mark them offline
//  - a phase timeout fires from the Durable Object alarm (hiding → random items)
//  - the room survives restarting wrangler dev (state in Durable Object storage)
// Needs RESTART_CMD: a shell command that restarts wrangler dev with the SAME --persist-to dir.
const { execSync } = require('node:child_process');
const { chromium, devices } = require('playwright');

const URL = process.env.E2E_URL ?? 'http://localhost:8787';
const RESTART = process.env.RESTART_CMD;
const step = (m) => console.log('✓', m);

(async () => {
  const browser = await chromium.launch();
  const ctxA = await browser.newContext({ ...devices['Pixel 7'], locale: 'ar' });
  const page = async () => (await browser.newContext({ ...devices['Pixel 7'], locale: 'ar' })).newPage();
  const a1 = await ctxA.newPage();
  const b = await page(), c = await page();

  await a1.goto(URL);
  await a1.getByLabel('اسمك').fill('سارة');
  await a1.getByRole('button', { name: 'إنشاء روم جديد' }).click();
  const code = (await a1.getByTestId('room-code').textContent()).trim();
  for (const [p, n] of [[b, 'فهد'], [c, 'نورة']]) {
    await p.goto(`${URL}/?room=${code}`);
    await p.getByLabel('اسمك').fill(n);
    await p.getByRole('button', { name: 'دخول' }).click();
    await p.getByTestId('room-code').waitFor();
  }

  // ---- Two tabs of the same player (same browser = same saved session) ----
  const a2 = await ctxA.newPage();
  await a2.goto(URL);
  await a2.getByTestId('room-code').waitFor(); // rejoined the same seat automatically
  await a1.close();
  await b.waitForTimeout(1500);
  if (await b.locator('.player-list li.offline').count()) throw new Error('closing one tab marked the player offline');
  step('two tabs: closing one keeps the player online');
  await a2.close();
  await b.locator('.player-list li.offline').getByText('سارة').waitFor();
  step('closing the last tab marks the player offline');

  // سارة comes back (reload restores the seat from the saved session)
  const a = await ctxA.newPage();
  await a.goto(URL);
  await a.getByTestId('room-code').waitFor();
  await b.locator('.player-list li.offline').waitFor({ state: 'detached' });

  // ---- Hiding phase times out after 60 s: players who did not choose get a random item ----
  await b.getByRole('button', { name: /أنا جاهز/ }).click();
  await c.getByRole('button', { name: /أنا جاهز/ }).click();
  await a.getByRole('button', { name: 'ابدأ اللعبة 🚀' }).click();
  await a.getByLabel('مثلاً: ملعقة، سيارة، قطة…').fill('ملعقة');
  await a.getByRole('button', { name: /خبّئه/ }).click();
  await b.getByText(/دور|دورك/).first().waitFor({ timeout: 75_000 });
  const mineB = (await b.locator('.mine').textContent()) ?? '';
  if (!mineB.includes('صندوقك:')) throw new Error('no random item after timeout');
  step(`hiding timed out via the alarm; فهد got a random item (${mineB.replace('صندوقك:', '').trim()})`);

  // Play one question so there is state worth keeping
  await a.getByText('دورك!').waitFor();
  await a.getByLabel('سؤالك').fill('هل هو معدن');
  await a.getByRole('button', { name: 'اسأل' }).click();
  await a.getByRole('button', { name: /نعم$/ }).click();
  await c.getByTestId('last-question').waitFor();
  const before = await c.locator('.chips').first().innerText();

  // ---- Restart wrangler dev: the room is kept in Durable Object storage ----
  if (!RESTART) throw new Error('set RESTART_CMD');
  execSync(RESTART, { stdio: 'inherit', shell: '/bin/bash' });
  await c.getByText('جارٍ إعادة الاتصال…').waitFor({ state: 'detached', timeout: 60_000 });
  await c.getByTestId('box-سارة').waitFor();
  const after = await c.locator('.chips').first().innerText();
  if (after !== before) throw new Error(`answers changed after restart: ${before} → ${after}`);
  const mineA = await a.locator('.mine').textContent();
  if (!mineA.includes('ملعقة')) throw new Error('سارة lost her item after restart');
  step('wrangler dev restarted: everyone reconnects to the same seats, answers and items kept');

  // Keep playing after the restart
  await a.getByRole('button', { name: 'تمرير الدور بدون تخمين' }).click();
  await b.getByText('دورك!').waitFor();
  await b.getByLabel('سؤالك').fill('هل يؤكل');
  await b.getByRole('button', { name: 'اسأل' }).click();
  await b.getByRole('button', { name: /نعم$/ }).click();
  await a.getByTestId('last-question').getByText('هل يؤكل؟').waitFor();
  step('play continues normally after the restart');

  await browser.close();
  console.log('E2E cloudflare passed');
})().catch((err) => {
  console.error('E2E cloudflare failed:', err.message);
  process.exit(1);
});
