// Admin panel: content (items, questions, avatars), timers, live rooms, question log and app updates,
// checked end to end in the game. Run against a fresh `wrangler dev --var ADMIN_PASSWORD:test-pass`.
// Needs DIST_VERSION_FILE (dist/version.json) and RESTART_CMD (restart wrangler keeping its state).
const { execSync } = require('node:child_process');
const { readFileSync, writeFileSync } = require('node:fs');
const { chromium, devices } = require('playwright');

const URL = process.env.E2E_URL ?? 'http://localhost:8787';
const SHOTS = process.env.E2E_SHOTS;
const step = (m) => console.log('✓', m);
const errors = [];

(async () => {
  const browser = await chromium.launch();
  const open = async (opts = devices['Pixel 7']) => {
    const p = await (await browser.newContext({ ...opts, locale: 'ar' })).newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('dialog', (d) => d.accept());
    return p;
  };
  const shot = async (p, name) => { if (SHOTS) { await p.waitForTimeout(600); await p.screenshot({ path: `${SHOTS}/${name}.png` }); } };
  const saveContent = async (adm) => {
    await adm.getByRole('button', { name: 'حفظ ونشر للاعبين' }).click();
    await adm.getByText(/حُفظ المحتوى \(النسخة \d+\)/).waitFor();
  };

  const adm = await open();
  await adm.goto(`${URL}/admin`);
  await adm.getByLabel('كلمة المرور').fill('test-pass');
  await adm.getByRole('button', { name: 'دخول' }).click();
  await adm.getByRole('tab', { name: 'المحتوى' }).click();
  await adm.getByRole('list', { name: 'الأشياء' }).waitFor();

  // ---- Content saved before the latest corrections: the panel offers to merge them ----
  if (await adm.getByTestId('content-fixes').count()) throw new Error('fixes banner shown for built-in content');
  const old = await adm.evaluate(async () => {
    const token = sessionStorage.getItem('alsundooq:admin');
    const h = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
    const { content } = await (await fetch('/api/admin/content', { headers: h })).json();
    delete content.baseRevision; // as saved by an older version
    const brush = content.items.find((i) => i.id === 'toothbrush');
    brush.yes = brush.yes.filter((a) => a !== 'home'); // the old, wrong answer
    // as before the new questions existed
    for (const gone of ['green', 'horns']) {
      content.questions = content.questions.filter((q) => q.attr !== gone);
      content.attributes = content.attributes.filter((a) => a.id !== gone);
      for (const i of content.items) { i.yes = i.yes.filter((a) => a !== gone); i.sometimes = i.sometimes.filter((a) => a !== gone); }
    }
    return (await fetch('/api/admin/content', { method: 'PUT', headers: h, body: JSON.stringify({ content }) })).json();
  });
  if (!old.ok) throw new Error('could not save old-style content: ' + JSON.stringify(old));
  await adm.reload();
  await adm.getByRole('tab', { name: 'المحتوى' }).click();
  await adm.getByTestId('content-fixes').waitFor();
  await adm.getByTestId('content-fixes').getByRole('button', { name: 'دمج التحديثات' }).click();
  await adm.getByText(/أُضيف سؤالان وحُدّثت إجابات (\d+ )?(شيء|شيئاً|أشياء|شيئان)/).waitFor();
  await saveContent(adm);
  await adm.getByTestId('content-fixes').waitFor({ state: 'detached' });
  const merged = await (await adm.request.get(`${URL}/api/content`)).json();
  if (!merged.items.find((i) => i.id === 'toothbrush').yes.includes('home')) throw new Error('correction not merged');
  if (!merged.questions.some((q) => q.attr === 'green') || !merged.items.find((i) => i.id === 'cucumber').yes.includes('green')
    || !merged.items.find((i) => i.id === 'cow').yes.includes('horns')) {
    throw new Error('new question not merged');
  }
  step('saved content older than the corrections: banner, merge, save, banner gone');

  // ---- Add an item with its icon and answers ----
  await adm.getByRole('button', { name: '+ إضافة شيء' }).click();
  const sheet = adm.getByRole('dialog');
  await sheet.getByLabel('الأيقونة').fill('🎸');
  await sheet.getByLabel('الاسم').fill('ربابة');
  await sheet.getByLabel('أسماء أخرى').fill('ربابه، آلة الربابة');
  await sheet.getByLabel('التصنيف', { exact: true }).fill('متفرقات');
  await sheet.getByLabel('بحث في الأسئلة').fill('صنع');
  await sheet.getByRole('radiogroup', { name: 'صنعه الإنسان' }).getByRole('radio', { name: 'نعم' }).click();
  await sheet.getByLabel('بحث في الأسئلة').fill('صوت');
  await sheet.getByRole('radiogroup', { name: 'يصدر صوتاً' }).getByRole('radio', { name: 'نعم' }).click();
  await sheet.getByLabel('بحث في الأسئلة').fill('');
  await shot(adm, '36-admin-item-edit');
  await sheet.getByRole('button', { name: 'تم' }).click();
  await adm.getByRole('button', { name: 'تعديل ربابة', exact: true }).waitFor();
  step('add an item: icon, name, other names, category, answers');

  // ---- Edit an icon, archive an item ----
  await adm.getByLabel('بحث في الأشياء').fill('ملعقة');
  await adm.getByRole('button', { name: 'تعديل ملعقة', exact: true }).click();
  await adm.getByRole('dialog').getByLabel('الأيقونة').fill('🍴');
  await adm.getByRole('dialog').getByRole('button', { name: 'تم' }).click();
  await adm.getByLabel('بحث في الأشياء').fill('قطة');
  await adm.getByRole('button', { name: 'تعديل قطة', exact: true }).click();
  await adm.getByRole('dialog').getByRole('button', { name: 'حذف' }).click();
  await adm.getByRole('button', { name: 'تعديل قطة', exact: true }).waitFor({ state: 'detached' });
  await adm.getByLabel('عرض المحذوفة').check();
  await adm.getByRole('button', { name: 'تعديل قطة', exact: true }).waitFor();
  await adm.getByLabel('عرض المحذوفة').uncheck();
  await adm.getByLabel('بحث في الأشياء').fill('');
  step('edit an icon; delete (archive) an item, visible under "show deleted"');

  // ---- Add a question with its answers ----
  await adm.getByRole('tab', { name: /^الأسئلة \(/ }).click();
  await adm.getByRole('button', { name: '+ إضافة سؤال' }).click();
  const qs = adm.getByRole('dialog');
  await qs.getByLabel('نص السؤال').fill('هل له أوتار؟');
  await qs.getByLabel('اسم مختصر').fill('أوتار');
  await qs.getByLabel('صياغات بديلة').fill('اوتار\nفيه اوتار\nله وتر');
  await qs.getByLabel('بحث عن شيء').fill('ربابة');
  await qs.getByRole('radiogroup', { name: 'ربابة', exact: true }).getByRole('radio', { name: 'نعم' }).click();
  await shot(adm, '37-admin-question-edit');
  await qs.getByRole('button', { name: 'تم' }).click();
  await adm.getByRole('button', { name: 'تعديل هل له أوتار؟' }).waitFor();
  step('add a question: text, short label, other wordings, and each item\'s answer');

  // ---- Avatars ----
  await adm.getByRole('tab', { name: 'أيقونات اللاعبين' }).click();
  await adm.getByLabel('الأيقونة').fill('🐫');
  await adm.getByRole('button', { name: 'إضافة', exact: true }).click();
  await adm.getByRole('button', { name: 'حذف أبو عضلات' }).click();
  await saveContent(adm);
  await shot(adm, '38-admin-content-saved');
  step('player avatars: add 🐫, remove the "strong box" picture; content saved and published');

  // A broken change is refused with a clear reason
  await adm.getByRole('tab', { name: /الأشياء المخفية/ }).click();
  await adm.getByRole('button', { name: '+ إضافة شيء' }).click();
  await adm.getByRole('dialog').getByLabel('الاسم').fill('ربابة');
  await adm.getByRole('dialog').getByRole('button', { name: 'تم' }).click();
  await adm.getByText(/الاسم «رباب[ةه]» مستخدم في/).waitFor();
  if (await adm.getByRole('button', { name: 'حفظ ونشر للاعبين' }).isEnabled()) throw new Error('save allowed with errors');
  await adm.getByRole('button', { name: 'تراجع عن التعديلات' }).click();
  step('mistakes (a duplicate name) block saving and are explained');

  // ---- Timers ----
  await adm.getByRole('tab', { name: 'المؤقتات' }).click();
  await adm.getByLabel('وقت الإخفاء').fill('20');
  await adm.getByLabel('وقت كتابة السؤال').fill('15');
  await adm.getByRole('button', { name: 'حفظ المؤقتات' }).click();
  await adm.getByText('تم الحفظ: يُطبَّق').waitFor();
  step('timers saved (hiding 20 s, asking 15 s)');

  // ---- The game uses all of it ----
  const a = await open(), b = await open();
  await a.goto(URL);
  await a.getByTestId('home-avatars').locator('summary').click(); // the characters fold away until opened
  await a.getByRole('button', { name: '🐫' }).waitFor();
  if (await a.getByRole('button', { name: 'أبو عضلات', exact: true }).count()) throw new Error('removed avatar still offered');
  await a.getByLabel('اسمك').fill('سارة');
  await a.getByRole('button', { name: '🐫' }).click();
  await a.getByRole('button', { name: 'إنشاء غرفة جديدة' }).click();
  const code = (await a.getByTestId('room-code').textContent()).trim();
  await b.goto(`${URL}/?room=${code}`);
  await b.getByLabel('اسمك').fill('فهد');
  await b.getByRole('button', { name: 'دخول' }).click();
  await b.getByRole('button', { name: /أنا جاهز/ }).click();
  await a.getByRole('button', { name: 'ابدأ اللعبة 🚀' }).click();
  const hideSecs = Number((await a.locator('.timer').textContent()).replace(/\D/g, ''));
  if (hideSecs > 20) throw new Error(`hiding timer is ${hideSecs}s, expected ≤ 20`);
  await a.getByLabel('مثلاً: ملعقة، سيارة، قطة…').fill('ربابة');
  await a.getByRole('button', { name: /🎸 ربابة.*خبّئه/ }).waitFor();
  await a.getByRole('button', { name: /خبّئه/ }).click();
  await b.getByLabel('مثلاً: ملعقة، سيارة، قطة…').fill('قطة');
  if (await b.getByRole('button', { name: /قطة.*خبّئه/ }).count()) throw new Error('archived item still offered');
  await b.getByLabel('مثلاً: ملعقة، سيارة، قطة…').fill('ملعقة');
  await b.getByRole('button', { name: /🍴 ملعقة.*خبّئه/ }).click();
  step(`the game uses it: new avatar, hiding timer ${hideSecs}s, new item 🎸 ربابة, new icon 🍴, deleted قطة gone`);

  await a.getByText('دورك!').waitFor();
  const askSecs = Number((await a.locator('.timer').textContent()).replace(/\D/g, ''));
  if (askSecs > 15) throw new Error(`asking timer is ${askSecs}s, expected ≤ 15`);
  await a.getByLabel('سؤالك').fill('فيه اوتار؟');
  await a.getByRole('button', { name: 'اسأل' }).click();
  await a.getByRole('button', { name: /هل له أوتار؟.*نعم/ }).click();
  await b.locator('.answer-bubble').first().waitFor();
  await b.getByText('أوتار').first().waitFor();
  step(`new question understood from "فيه اوتار؟" and answered on the boxes (asking timer ${askSecs}s)`);

  // ---- Question log → add as a wording ----
  // "فيه اوتار؟" is already a wording, so it is not logged; type one that is not, then add it
  await a.getByRole('button', { name: '⏭️ مرّر الدور' }).click();
  await b.getByText('دورك!').waitFor();
  await b.getByLabel('سؤالك').fill('ممكن نلقاه في المزرعه');
  await b.getByRole('button', { name: 'اسأل' }).click();
  await b.getByRole('button', { name: /هل نجده في المزرعة؟/ }).click();
  await adm.getByRole('tab', { name: 'الغرف' }).click();
  await adm.getByRole('tab', { name: 'سجل الأسئلة' }).click();
  const row = adm.getByRole('row', { name: /ممكن نلقاه في المزرعه/ });
  await row.waitFor();
  if (await adm.getByRole('cell', { name: 'فيه اوتار؟' }).count()) throw new Error('a known wording was logged');
  step('question log keeps only new wordings');
  await row.getByRole('button', { name: 'أضف كصياغة' }).click();
  await adm.getByText(/أُضيفت «ممكن نلقاه في المزرعه» كصياغة/).waitFor();
  await row.getByText('✓ معروفة').waitFor();
  await shot(adm, '39-admin-question-log');
  step('a typed phrase is added as a new wording with one tap');

  // ---- Live rooms: close a room ----
  await adm.getByRole('tab', { name: 'الغرف' }).click();
  await adm.getByRole('cell', { name: code }).waitFor();
  await shot(adm, '40-admin-rooms');
  await adm.getByRole('row', { name: new RegExp(code) }).getByRole('button', { name: 'إغلاق' }).click();
  await a.getByText('أغلق المشرف هذه الغرفة').waitFor();
  await b.getByLabel('اسمك').waitFor();
  step('closing a room from the panel sends everyone back home with a message');

  // ---- App updates ----
  await adm.getByRole('tab', { name: 'التحديثات' }).click();
  await adm.getByTestId('current-version').waitFor();
  await shot(adm, '41-admin-updates');
  // No update method configured yet: the panel says how to enable one-click updates.
  await adm.getByText('لتفعيل التحديث بضغطة').or(adm.getByText('تعذّر')).first().waitFor();

  // Pretend a new version was deployed: change the served version and restart the Worker
  const vf = process.env.DIST_VERSION_FILE;
  const original = readFileSync(vf, 'utf8');
  writeFileSync(vf, JSON.stringify({ ...JSON.parse(original), version: 'newer-version' }));
  execSync(process.env.RESTART_CMD, { stdio: 'inherit', shell: '/bin/bash' });
  try {
    const p = await open();
    await p.goto(URL);
    await p.evaluate(() => { window.__marker = 1; });
    await p.getByTestId('update-banner').waitFor();
    step('a newer deployed version shows "نسخة جديدة متاحة" on players\' devices');

    await adm.reload();
    await adm.getByRole('tab', { name: 'التحديثات' }).click();
    await adm.getByRole('button', { name: /إجبار كل الأجهزة على التحديث/ }).click();
    await adm.getByText('الإجبار مفعّل لهذه النسخة').waitFor();
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await p.waitForFunction(() => !window.__marker, null, { timeout: 15_000 });
    await p.getByTestId('update-banner').waitFor();
    await p.waitForTimeout(3000);
    step('force update: devices reload once by themselves (no reload loop)');
    await adm.getByRole('button', { name: 'إلغاء الإجبار' }).click();
  } finally {
    writeFileSync(vf, original);
  }

  if (errors.length) throw new Error('page errors:\n' + errors.join('\n'));
  step('no page errors');
  await browser.close();
  console.log('E2E admin content passed');
})().catch((err) => {
  console.error('E2E admin content failed:', err.message);
  process.exit(1);
});
