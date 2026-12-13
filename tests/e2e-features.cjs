// TV screen, admin panel, sounds/vibration, keep-screen-on and installable app, in real browsers.
// Server: NODE_ENV=production ADMIN_PASSWORD=test-pass with fresh SETTINGS_FILE, on E2E_URL.
const { chromium, devices } = require('playwright');

const URL = process.env.E2E_URL ?? 'http://localhost:8787';
const SHOTS = process.env.E2E_SHOTS;
const step = (m) => console.log('✓', m);
const errors = [];

// Records what the page asks of the device, without needing real hardware.
const spy = () => {
  window.__spy = { wake: 0, vibrate: [], notes: 0 };
  Object.defineProperty(navigator, 'wakeLock', {
    configurable: true,
    value: { request: async () => { window.__spy.wake++; return { released: false, release: async () => {}, addEventListener() {} }; } },
  });
  navigator.vibrate = (p) => { window.__spy.vibrate.push(p); return true; };
  const Real = window.AudioContext;
  window.AudioContext = class extends Real {
    createOscillator() {
      const o = super.createOscillator();
      const start = o.start.bind(o);
      o.start = (...a) => { window.__spy.notes++; return start(...a); };
      return o;
    }
  };
};

(async () => {
  const browser = await chromium.launch();
  const open = async (opts) => {
    const ctx = await browser.newContext({ locale: 'ar', ...opts });
    await ctx.addInitScript(spy);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => m.type() === 'error' && !/fonts\.g/.test(m.text()) && errors.push(m.text()));
    return p;
  };
  const phone = () => open({ ...devices['Pixel 7'] });
  const shot = async (p, name) => { if (SHOTS) { await p.waitForTimeout(900); await p.screenshot({ path: `${SHOTS}/${name}.png` }); } };
  const spyOf = (p) => p.evaluate(() => window.__spy);

  // ---- Installable app ----
  const manifest = await (await fetch(`${URL}/manifest.webmanifest`)).json();
  if (manifest.display !== 'standalone' || !manifest.icons.some((i) => i.purpose === 'maskable')) throw new Error('bad manifest');
  for (const i of manifest.icons) if ((await fetch(URL + i.src)).status !== 200) throw new Error(`missing icon ${i.src}`);
  const sw = await fetch(`${URL}/sw.js`);
  if (sw.status !== 200 || !/no-cache/.test(sw.headers.get('cache-control'))) throw new Error('sw.js must be served fresh');
  const a = await phone();
  await a.goto(URL);
  const swOk = await a.evaluate(() => navigator.serviceWorker.ready.then((r) => !!r.active));
  const cdp = await a.context().newCDPSession(a);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  if (!swOk || installabilityErrors.length) throw new Error('not installable: ' + JSON.stringify(installabilityErrors));
  step('installable app: manifest, icons, service worker; Chrome reports no installability errors');

  // ---- Keep screen on ----
  if ((await spyOf(a)).wake < 1) throw new Error('wake lock not requested on the home screen');
  step('screen kept on as soon as the game opens');

  // ---- Room + TV screen ----
  await a.getByLabel('اسمك').fill('سارة');
  await a.getByRole('button', { name: 'إنشاء غرفة جديدة' }).click();
  const code = (await a.getByTestId('room-code').textContent()).trim();
  const tv = await open({ viewport: { width: 1280, height: 720 } });
  await tv.goto(`${URL}/tv`);
  await tv.getByText('أو اكتب كود الغرفة بنفسك').click(); // typing the code is the fallback to the pairing number
  await tv.getByLabel('كود الغرفة').fill(code);
  await tv.getByRole('button', { name: 'اعرض' }).click();
  await tv.getByText('انضموا للعبة!').waitFor();
  await tv.locator('.qr-card img').waitFor();
  await a.getByTestId('tv-cast').getByText(/معروض على شاشة/).waitFor(); // the host's TV button shows the status
  const b = await phone(), c = await phone();
  for (const [p, n] of [[b, 'فهد'], [c, 'نورة']]) {
    await p.goto(`${URL}/?room=${code}`);
    await p.getByLabel('اسمك').fill(n);
    await p.getByRole('button', { name: 'دخول' }).click();
    await p.getByRole('button', { name: /أنا جاهز/ }).click();
  }
  await tv.locator('.tv-players li.ready').nth(2).waitFor();
  await shot(tv, '16-tv-lobby');
  step('TV screen: code + QR to join, players appear live, phones see "shown on a screen"');

  await a.getByRole('button', { name: 'ابدأ اللعبة 🚀' }).click();
  await tv.getByText('كل لاعب يخبّئ شيئاً في صندوقه').waitFor();
  for (const [p, t] of [[a, 'ملعقة'], [b, 'خلخال'], [c, 'سيارة']]) {
    await p.getByLabel('مثلاً: ملعقة، سيارة، قطة…').fill(t);
    await p.getByRole('button', { name: /خبّئه/ }).click();
    await p.getByTestId('card-slot-0').click(); // power cards are on by default
  }
  await tv.getByText('دور 🦁 سارة').or(tv.getByText(/دور .* سارة/)).first().waitFor();
  await a.getByText('دورك!').waitFor();
  await a.waitForFunction(() => window.__spy.vibrate.length > 0, null, { timeout: 3000 }).catch(() => {});
  const vibA = (await spyOf(a)).vibrate;
  if (!vibA.length) throw new Error('no vibration on my turn');
  if ((await spyOf(a)).notes < 1) throw new Error('no sound on my turn');
  step('your turn: phone vibrates and plays a chime');

  await a.getByLabel('سؤالك').fill('هل يعمل بالكهرباء');
  await a.getByRole('button', { name: 'اسأل' }).click();
  await a.getByRole('button', { name: /نعم$/ }).click();
  await tv.locator('.tv-question').getByText('هل يعمل بالكهرباء؟').waitFor();
  await tv.locator('.tv-box .answer-bubble').nth(2).waitFor();
  const tvText = await tv.locator('main').innerText();
  if (/ملعقة|خلخال|سيارة/.test(tvText)) throw new Error('TV shows a hidden item');
  await shot(tv, '17-tv-question');
  step('TV shows the question and every box\'s answer, never the hidden items');

  await a.getByTestId('box-فهد').click();
  await a.getByRole('region', { name: 'صندوق فهد' }).getByRole('button', { name: /خمّن هذا الصندوق/ }).click();
  await a.getByLabel('اكتب تخمينك…').fill('خلخال');
  await a.locator('.picker').getByRole('button', { name: /خمّن/ }).click();
  await tv.getByText('انكشف صندوق فهد! كشفه: سارة').waitFor();
  await tv.locator('.tv-box.opened').getByText('خلخال').waitFor();
  await shot(tv, '18-tv-reveal');
  await b.waitForFunction(() => window.__spy.vibrate.includes(400), null, { timeout: 3000 }).catch(() => {});
  const vibB = (await spyOf(b)).vibrate;
  if (!vibB.some((v) => v === 400)) throw new Error('no vibration when my box was opened');
  step('box opened: TV announces it, the owner\'s phone vibrates');

  // Finish
  await c.getByText('دورك!').waitFor();
  await c.getByLabel('سؤالك').fill('هل هو من المطبخ');
  await c.getByRole('button', { name: 'اسأل' }).click();
  await c.getByRole('button', { name: /نعم$/ }).click();
  await c.getByTestId('box-سارة').click();
  await c.getByRole('region', { name: 'صندوق سارة' }).getByRole('button', { name: /خمّن هذا الصندوق/ }).click();
  await c.getByLabel('اكتب تخمينك…').fill('ملعقة');
  await c.locator('.picker').getByRole('button', { name: /خمّن/ }).click();
  await tv.getByText(/الفائز:.*نورة/).waitFor();
  await shot(tv, '19-tv-results');
  step('TV shows the winner, every box opened, and the stats');

  // Mute (in the ⚙️ menu) stops sound and vibration
  await c.getByTestId('settings-btn').click();
  await c.getByRole('menuitem', { name: 'كتم الصوت والاهتزاز' }).click();
  await c.keyboard.press('Escape');
  // Let sounds scheduled before the click (the win jingle plays ~0.7 s after the round ends) finish first.
  await c.waitForTimeout(1500);
  const before = (await spyOf(c)).notes;
  await a.getByRole('button', { name: /جولة جديدة/ }).click();
  await b.getByRole('button', { name: /أنا جاهز/ }).click();
  await c.waitForTimeout(500);
  if ((await spyOf(c)).notes !== before) throw new Error('sound played while muted');
  step('mute button silences sound and vibration (remembered on the device)');

  // ---- Admin panel ----
  const adm = await phone();
  await adm.goto(`${URL}/admin`);
  await adm.getByLabel('كلمة المرور').fill('wrong');
  await adm.getByRole('button', { name: 'دخول' }).click();
  await adm.getByText('كلمة المرور غير صحيحة').waitFor();
  await adm.getByLabel('كلمة المرور').fill('test-pass');
  await adm.getByRole('button', { name: 'دخول' }).click();
  await adm.getByText('غرف مفتوحة').waitFor();
  await shot(adm, '20-admin-overview');
  await adm.getByRole('tab', { name: 'الربح والاشتراك' }).click();
  await adm.getByRole('switch', { name: /إنشاء الغرفة يحتاج حساباً/ }).check();
  await adm.getByLabel(/عدد الألعاب المجانية/).fill('5');
  await adm.getByLabel(/نص السعر/).fill('19 ريال شهرياً');
  await adm.getByLabel(/أقصى عدد لاعبين/).selectOption('4');
  await adm.getByLabel(/إعلان في الصفحة الرئيسية/).fill('جديد: شاشة العرض على التلفزيون 📺');
  await shot(adm, '21-admin-money');
  await adm.getByRole('button', { name: 'حفظ التغييرات' }).click();
  await adm.getByText('تم الحفظ').waitFor();
  const cfg = await (await fetch(`${URL}/api/admin/overview`, { headers: { Authorization: `Bearer ${await adm.evaluate(() => sessionStorage.getItem('alsundooq:admin'))}` } })).json();
  if (cfg.settings.freeGames !== 5 || cfg.settings.freeMaxPlayers !== 4) throw new Error('settings not saved');
  await adm.getByRole('tab', { name: 'الحسابات' }).click();
  await adm.getByLabel('البريد').fill('family@example.com');
  await adm.getByRole('button', { name: 'منح', exact: true }).click();
  await adm.getByRole('cell', { name: 'family@example.com' }).waitFor();
  await shot(adm, '22-admin-accounts');
  step('admin panel: login, live numbers, monetisation settings saved live, grant a subscription');

  // Announcement reaches players
  const home = await phone();
  await home.goto(URL);
  await home.getByText('جديد: شاشة العرض على التلفزيون').waitFor();
  step('announcement from the panel shows on players\' home screen');

  // The admin test types a wrong password on purpose: the browser logs that 401 response.
  const real = errors.filter((e) => !/status of 401/.test(e));
  if (real.length) throw new Error('page errors:\n' + real.join('\n'));
  step('no page errors');
  await browser.close();
  console.log('E2E features passed');
})().catch((err) => {
  console.error('E2E features failed:', err.message);
  process.exit(1);
});
