// Accounts on: sign in by email code, play the free game, then hit the paywall.
// Start the server with REQUIRE_ACCOUNT=true FREE_GAMES=1 and its log in SERVER_LOG, then run this.
const { chromium, devices } = require('playwright');
const { readFileSync } = require('node:fs');

const URL = process.env.E2E_URL ?? 'http://localhost:8787';
const LOG = process.env.SERVER_LOG;
const SHOTS = process.env.E2E_SHOTS;
const codeFor = (email) => {
  const lines = readFileSync(LOG, 'utf8').split('\n').filter((l) => l.includes(`[login code] ${email}:`));
  return lines.at(-1).split(': ').at(-1).trim();
};

(async () => {
  const browser = await chromium.launch();
  const ctx = () => browser.newContext({ ...devices['iPhone 13'], locale: 'ar' });
  const host = await (await ctx()).newPage();
  const guest = await (await ctx()).newPage();
  const step = (m) => console.log('✓', m);

  await host.goto(URL);
  await host.getByLabel('اسمك').fill('سارة');
  await host.getByRole('button', { name: 'إنشاء غرفة جديدة' }).click();
  await host.getByTestId('signin').waitFor();
  await host.getByLabel('البريد الإلكتروني').fill('sara@example.com');
  if (SHOTS) await host.screenshot({ path: `${SHOTS}/13-signin.png` });
  await host.getByRole('button', { name: 'أرسل رمز الدخول' }).click();
  await host.getByLabel('رمز الدخول').waitFor();
  await host.waitForTimeout(300);
  await host.getByLabel('رمز الدخول').fill(codeFor('sara@example.com'));
  await host.getByTestId('signin').getByRole('button', { name: 'دخول', exact: true }).click();
  await host.getByTestId('account-bar').getByText('متبقي 1 من 1').waitFor();
  if (SHOTS) await host.screenshot({ path: `${SHOTS}/14-signed-in.png` });
  step('signed in with emailed code; 1 free game shown');

  await host.getByRole('button', { name: 'إنشاء غرفة جديدة' }).click();
  const code = (await host.getByTestId('room-code').textContent()).trim();
  await guest.goto(`${URL}/?room=${code}`);
  await guest.getByLabel('اسمك').fill('فهد');
  await guest.getByRole('button', { name: 'دخول' }).click();
  await guest.getByRole('button', { name: /أنا جاهز/ }).click();
  await host.getByRole('button', { name: 'ابدأ اللعبة 🚀' }).click();
  await host.getByText('خبّئ شيئاً في صندوقك').waitFor();
  step('guest joined without an account; free game started');

  // Back to home in a fresh tab: the free game is used up
  await host.evaluate(() => localStorage.removeItem('alsundooq:session'));
  await host.goto(URL);
  await host.getByTestId('account-bar').getByText('متبقي 0 من 1').waitFor();
  await host.getByLabel('اسمك').fill('سارة');
  await host.getByRole('button', { name: 'إنشاء غرفة جديدة' }).click();
  await host.getByTestId('paywall').waitFor();
  if (SHOTS) await host.screenshot({ path: `${SHOTS}/15-paywall.png` });
  step('after the free games, creating a room shows the paywall');

  await browser.close();
  console.log('E2E accounts passed');
})().catch((err) => {
  console.error('E2E accounts failed:', err.message);
  process.exit(1);
});
