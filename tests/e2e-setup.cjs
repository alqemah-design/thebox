// First-run set-up wizard against a fresh `wrangler dev` with NO admin password and NO migrations run:
// the Worker creates its tables, /admin sends the owner to /setup, the wizard installs, the panel
// works with the chosen password, the open/sign-up switch and the email tab work.
const { chromium, devices } = require('playwright');

const URL = process.env.E2E_URL ?? 'http://localhost:8787';
const SHOTS = process.env.E2E_SHOTS;
const step = (m) => console.log('✓', m);
const errors = [];
const PASSWORD = 'family-box-2026!';

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && !/fonts\.g|40[0-9]/.test(m.text()) && errors.push(m.text()));
  const shot = async (name) => { if (SHOTS) { await p.waitForTimeout(500); await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); } };
  const noOverflow = async (where) => {
    const w = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (w > 1) throw new Error(`${where}: page is ${w}px wider than the screen`);
  };

  // The game itself works before installation (open to everyone).
  const cfg = await (await p.request.post(`${URL}/api/rpc/app:config`, { data: {} })).json();
  if (!cfg.ok || cfg.config.requireAccount) throw new Error('fresh game should be open');
  step('fresh deploy: tables created automatically, game open');

  // /admin → /setup
  await p.goto(`${URL}/admin`);
  await p.waitForURL('**/setup');
  await p.getByText('أهلاً 👋 لنثبّت اللعبة').waitFor();
  await p.getByText('إنشاء جداول قاعدة البيانات').waitFor();
  if (await p.locator('.setup-checks li.bad').count()) throw new Error('setup checks failed');
  await noOverflow('setup start');
  await shot('50-setup-checks');
  step('/admin redirects to the wizard; automatic checks are green');

  const next = () => p.getByRole('button', { name: /التالي|تخطَّ/ }).click();
  await next();
  // Password step: too short → blocked
  await p.getByLabel('كلمة المرور', { exact: true }).fill('short');
  await p.getByText('10 أحرف على الأقل').or(p.getByText('10 أحرف على الأقل')).first().waitFor();
  if (await p.getByRole('button', { name: 'التالي' }).isEnabled()) throw new Error('short password accepted');
  await p.getByLabel('كلمة المرور', { exact: true }).fill(PASSWORD);
  await p.getByLabel('تأكيد كلمة المرور').fill(PASSWORD);
  await shot('51-setup-password');
  await next();
  // Site step: prefilled URL is http on localhost → empty; fill contact email
  await p.getByLabel('رابط اللعبة').fill('https://albox.fun');
  await p.getByLabel('بريد التواصل').fill('support@albox.fun');
  await next();
  // Mode step: choose sign-up, then skip email → stays open
  await p.getByRole('button', { name: /بالتسجيل بالبريد/ }).click();
  await p.getByLabel('عدد الألعاب المجانية').fill('5');
  await shot('52-setup-mode');
  await next();
  await p.getByText('بريد رموز الدخول').waitFor();
  await shot('53-setup-mail');
  await next(); // skip
  await p.getByText('جاهز للتثبيت').waitFor();
  await p.getByText('لا يوجد بريد، فستبقى اللعبة مفتوحة').waitFor();
  // Back to the mode step and pick "open" (recommended); the email step is skipped automatically
  await p.getByRole('button', { name: 'رجوع' }).click();
  await p.getByRole('button', { name: 'رجوع' }).click();
  await p.getByRole('button', { name: /مفتوحة مجاناً للجميع/ }).click();
  await next();
  await p.getByText('جاهز للتثبيت').waitFor();
  await p.getByText('طريقة اللعب: مفتوحة مجاناً للجميع').waitFor();
  await noOverflow('setup review');
  await shot('54-setup-review');
  await p.getByTestId('install').click();
  await p.getByTestId('setup-done').waitFor();
  await shot('55-setup-done');
  step('wizard: password, site, mode (open), install');

  // A second install is refused, and /setup now says "already installed".
  const again = await (await p.request.post(`${URL}/api/setup/install`, { data: { password: 'another-password-1' } })).json();
  if (again.ok) throw new Error('second install accepted');
  await p.goto(`${URL}/setup`);
  await p.getByText('اللعبة مثبّتة مسبقاً').waitFor();
  step('installing twice is refused');

  // The panel opens straight away (the wizard signed us in), with settings saved.
  await p.goto(`${URL}/admin`);
  const mode = p.getByTestId('game-mode');
  await mode.getByText('اللعبة مفتوحة مجاناً للجميع').waitFor();
  await noOverflow('admin overview');
  await shot('56-admin-mode-open');
  // Switching to sign-up without email is blocked with a pointer to the email tab.
  await mode.getByRole('button', { name: /تفعيل التسجيل/ }).click();
  await mode.getByText('اربط البريد أولاً').waitFor();
  step('mode card: sign-up blocked until email is connected');

  // Email tab: save Resend settings, test send fails clearly (no real key in tests).
  await p.getByRole('tab', { name: 'البريد والأمان' }).click();
  await p.getByLabel('مزوّد البريد').selectOption('resend');
  await p.getByLabel('مفتاح Resend').fill('re_test_key_123456');
  await p.getByRole('button', { name: 'حفظ البريد' }).click();
  await p.getByText('تم الحفظ. جرّب الإرسال').waitFor();
  await p.getByLabel('بريد التجربة').fill('owner@example.com');
  await p.getByRole('button', { name: /أرسل رسالة تجريبية/ }).click();
  await p.locator('.inline-form .hint').filter({ hasText: /❌|✅/ }).waitFor({ timeout: 20_000 });
  await shot('57-admin-mail');
  step('email tab saves the key (masked) and reports the test send result');

  // Now sign-up can be turned on, and back off.
  await p.getByRole('tab', { name: 'نظرة عامة' }).click();
  let confirmText = '';
  p.once('dialog', (d) => { confirmText = d.message(); d.accept(); });
  await mode.getByRole('button', { name: /تفعيل التسجيل/ }).click();
  await mode.getByText('إنشاء الغرفة يحتاج تسجيلاً').waitFor({ timeout: 15_000 });
  if (!/تفاصيل تسجيل الدخول/.test(confirmText) || !/حساب المراجعين/.test(confirmText)) throw new Error(`no store reminder in the confirm: ${confirmText}`);
  const cfg2 = await (await p.request.post(`${URL}/api/rpc/app:config`, { data: {} })).json();
  if (!cfg2.config.requireAccount) throw new Error('sign-up not on');
  await mode.getByRole('button', { name: /فتح اللعبة للجميع/ }).click();
  await mode.getByText('اللعبة مفتوحة مجاناً للجميع').waitFor({ timeout: 15_000 });
  await mode.getByRole('button', { name: 'الخيارات' }).click();
  await p.getByTestId('store-signin-hint').filter({ hasText: 'تفاصيل تسجيل الدخول' }).waitFor();
  await p.getByRole('tab', { name: 'نظرة عامة' }).click();
  step('one-click switch between open and sign-up, with the stores reminder');

  // Change password, then log in with the new one.
  await p.getByRole('tab', { name: 'البريد والأمان' }).click();
  await p.getByLabel('كلمة المرور الحالية').fill(PASSWORD);
  await p.getByLabel('كلمة المرور الجديدة', { exact: true }).fill('new-family-box-2026');
  await p.getByLabel('تأكيد كلمة المرور الجديدة').fill('new-family-box-2026');
  await p.getByRole('button', { name: 'تغيير كلمة المرور' }).click();
  await p.getByText('تم تغيير كلمة المرور').waitFor();
  await p.getByRole('button', { name: 'خروج' }).click();
  await p.getByPlaceholder('كلمة المرور').fill(PASSWORD);
  await p.getByRole('button', { name: 'دخول' }).click();
  await p.getByText('كلمة المرور غير صحيحة').waitFor();
  await p.getByPlaceholder('كلمة المرور').fill('new-family-box-2026');
  await p.getByRole('button', { name: 'دخول' }).click();
  await p.getByRole('button', { name: 'خروج' }).waitFor();
  step('password change: old refused, new accepted');

  await browser.close();
  if (errors.length) throw new Error('page errors: ' + errors.join(' | '));
  console.log('E2E setup passed');
})().catch((e) => {
  console.error('✗', e.message);
  process.exit(1);
});
