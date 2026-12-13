// «🤖 الاقتراحات» end to end, against a fresh `wrangler dev --local` (after `npm run build`) with
//   --var ADMIN_PASSWORD:test-pass --var ALLOW_TEST_HOOKS:1 --var ROOMS_PER_IP:10000 --var ANTHROPIC_API_BASE:http://localhost:3699
// Players type things / questions the game does not know (hide, guess, free play); a stand-in Claude
// sorts them; the owner approves and rejects in the panel; an approved thing reaches the game.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { Client, sleep, URL_BASE } from './probes/wsclient.mjs';

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ' — ' + JSON.stringify(detail).slice(0, 300) : ''}`); };
const { token } = await (await fetch(`${URL_BASE}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'test-pass' }) })).json();
const admin = (path, init = {}) => fetch(`${URL_BASE}/api/admin${path}`, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } }).then((r) => r.json());
await admin('/settings', { method: 'PUT', body: JSON.stringify({ cardsEnabled: false, freeEnabled: true }) });

// --- A stand-in for Claude: answers each tool from the numbered lines of the prompt ---
const calls = [];
const lines = (text) => [...text.matchAll(/^(\d+)\. (.+?)(?:  \(×\d+\))?$/gm)].map((m) => ({ n: Number(m[1]), text: m[2] }));
const answer = (body) => {
  const tool = body.tools.find((t) => t.name?.startsWith('save_')).name;
  const user = body.messages[0].content;
  calls.push(tool);
  if (tool === 'save_sorting') {
    const groups = [];
    const lst = lines(user);
    const pick = (part) => lst.filter((l) => l.text.includes(part)).map((l) => l.n);
    if (body.system.includes('You review THINGS')) {
      if (pick('بسبوس').length) groups.push({ texts: pick('بسبوس'), decision: 'merge', target_id: 'cat', clean: 'بسبوسة', reason: 'اسم دلع للقطة' });
      const fan = [...pick('مهف'), ...pick('مروحة خوص')];
      if (fan.length) groups.push({ texts: fan, decision: 'new', target_id: '', clean: 'مهفة', reason: 'مروحة يد من الخوص' });
      const rest = lst.map((l) => l.n).filter((n) => !groups.some((g) => g.texts.includes(n)));
      if (rest.length) groups.push({ texts: rest, decision: 'reject', target_id: '', clean: '', reason: 'ليس شيئاً' });
    } else {
      const space = pick('المريخ');
      if (space.length) groups.push({ texts: space, decision: 'new', target_id: '', clean: 'هل يذكرك بكوكب المريخ؟', reason: 'سؤال جديد' });
      const rest = lst.map((l) => l.n).filter((n) => !space.includes(n));
      if (rest.length) groups.push({ texts: rest, decision: 'reject', target_id: '', clean: '', reason: 'غير مفهوم' });
    }
    return { groups };
  }
  if (tool === 'save_things') {
    return { things: lines(user.split('New things:')[1]).map((l) => ({ number: l.n, name: l.text, aliases: l.text === 'مهفة' ? ['مروحة خوص'] : [], icon: '🪭', category: 'متفرقات', yes: ['handheld'], sometimes: [] })) };
  }
  if (tool === 'save_question') return { text: 'هل يذكرك بكوكب المريخ؟', label: 'يذكر بالمريخ', variants: ['يشبه المريخ'], yes: ['phone'], sometimes: ['spoon'] };
  if (tool === 'save_ideas') return { things: [{ name: 'مكحلة', reason: 'شائعة في البيوت' }], questions: [] };
  throw new Error('unknown tool ' + tool);
};
const claude = createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const body = JSON.parse(raw || '{}');
    const input = answer(body);
    res.writeHead(200, { 'content-type': 'application/json', 'request-id': 'req_t' });
    res.end(JSON.stringify({
      id: 'msg', type: 'message', role: 'assistant', model: body.model, stop_reason: 'tool_use', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 },
      content: [{ type: 'tool_use', id: 'toolu_1', name: body.tools.find((t) => t.name?.startsWith('save_')).name, input }],
    }));
  });
});
await new Promise((r) => claude.listen(3699, r));

// --- 1. Players type what the game does not know ---
{
  const A = new Client(); const B = new Client(); const C = new Client();
  const { code } = await A.call('room:create', { name: 'أحمد', avatar: 'box01' });
  await B.call('room:join', { code, name: 'بدر', avatar: 'box02' });
  await C.call('room:join', { code, name: 'سارة', avatar: 'box03' });
  await A.call('game:start');
  await A.call('item:hide', { itemId: 'cat', typed: 'بسبوسه' });
  await B.call('item:hide', { itemId: 'spoon', typed: 'مهفه' });
  await C.call('item:hide', { itemId: 'cat', typed: 'قط' }); // the start of a known name: not collected
  await sleep(500);
  await A.call('room:reset');
  check('free play can be picked', (await A.call('room:section', { section: 'free' })).ok);
  await A.call('game:start');
  await A.call('free:hide', { text: 'مروحة خوص' });
  await B.call('free:hide', { text: 'برج خليفة' });
  await C.call('free:hide', { text: 'ملعقة' }); // a known thing: not collected
  await sleep(800);
  for (const c of [A, B, C]) await c.call('free:ask', { text: 'هل يذكرك بكوكب المريخ' }).catch(() => {});
  await sleep(800);
  A.close(); B.close(); C.close();
}
let r = await admin('/review');
check('typed texts are collected (things and questions)', r.ok && r.terms.item >= 3 && r.terms.question >= 1, r.terms);
check('Claude is off until a key is saved', r.aiReady === false);

// --- 2. The panel: Claude settings, sort, approve and reject ---
const browser = await chromium.launch();
const page = await (await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${URL_BASE}/admin`);
await page.getByPlaceholder('كلمة المرور').fill('test-pass');
await page.getByRole('button', { name: 'دخول' }).click();
await page.getByRole('tab', { name: '🤖 الاقتراحات' }).click();
await page.getByTestId('review').waitFor();
check('the buttons wait for Claude', await page.getByTestId('review-run').isDisabled());
await page.getByRole('button', { name: /إعدادات Claude/ }).click();
await page.getByText('تفعيل Claude', { exact: true }).click();
await page.getByLabel('مفتاح Claude').fill('sk-ant-api03-e2e-key-1234');
await page.getByTestId('ai-save').click();
await page.getByRole('button', { name: /إعدادات Claude \(مفعّل\)/ }).waitFor();
await page.getByTestId('review-run').click();
await page.getByText(/تمت إضافة (\d+ اقتراح|اقتراح واحد|اقتراحان)/).waitFor({ timeout: 30_000 });
check('Claude sorted, then filled in the answers', calls.includes('save_sorting') && calls.includes('save_things') && calls.includes('save_question'), calls);

const newCards = page.getByTestId('review-new').getByTestId('review-card');
const mergeCards = page.getByTestId('review-merge').getByTestId('review-card');
check('a new thing and a new question are listed under «جديد»', (await newCards.count()) === 2, (await newCards.allInnerTexts()).map((t) => t.split('\n').slice(0, 2).join(' | ')));
check('another name of the cat is listed under «دمج»', (await mergeCards.count()) === 1 && /بسبوسة/.test(await mergeCards.first().innerText()) && /القطة|قطة/.test(await mergeCards.first().innerText()), await mergeCards.allInnerTexts());
check('personal / unknown text is left out', !(await page.getByTestId('review').innerText()).includes('برج خليفة'));

// Edit the new thing's name, then approve it.
const fan = newCards.filter({ hasText: 'مهفة' });
await fan.getByRole('button', { name: '✏️ تعديل' }).click();
await page.getByLabel('تعديل «مهفة»').fill('مهفّة خوص');
await page.getByTestId('review-new').getByRole('button', { name: 'حفظ' }).click();
const fan2 = newCards.filter({ hasText: 'مهفّة خوص' });
await fan2.waitFor();
await fan2.getByRole('button', { name: '✅ موافقة' }).click();
await page.getByText('أُضيف «مهفّة خوص» للعبة ✅').waitFor();
// Approve the other name, reject the question.
await mergeCards.first().getByRole('button', { name: '✅ موافقة' }).click();
await page.getByText('أُضيف «بسبوسة» للعبة ✅').waitFor();
await newCards.filter({ hasText: 'المريخ' }).getByRole('button', { name: '❌ رفض' }).click();
await page.getByText('رُفض «هل يذكرك بكوكب المريخ؟»').waitFor();
await page.getByText(/لا توجد اقتراحات للمراجعة/).waitFor({ timeout: 5000 }).catch(() => {});
check('nothing left to review', (await page.getByTestId('review-card').count()) === 0);

const content = await (await fetch(`${URL_BASE}/api/content`)).json();
const added = content.items.find((i) => i.name === 'مهفّة خوص');
check('the approved thing is in the game with its answers', !!added && added.yes.includes('handheld') && !added.section, added);
check('the other name is added to the cat', content.items.find((i) => i.id === 'cat').aliases.includes('بسبوسة'));
check('the rejected question is not added', !content.questions.some((q) => q.text.includes('المريخ')));
const bundle = await (await fetch(`${URL_BASE}/api/content/general`)).json();
const slim = bundle.items?.find((i) => i.name === 'مهفّة خوص');
check('the phone download has it, without answers', !!slim && slim.yes.length === 0, slim);
{
  const A = new Client(); const B = new Client(); const C = new Client();
  const { code } = await A.call('room:create', { name: 'أحمد', avatar: 'box01' });
  await B.call('room:join', { code, name: 'بدر', avatar: 'box02' });
  await C.call('room:join', { code, name: 'سارة', avatar: 'box03' });
  await A.call('game:start');
  check('the approved thing can be hidden in a round', (await A.call('item:hide', { itemId: added.id })).ok);
  A.close(); B.close(); C.close();
}

// --- 3. Ideas from Claude ---
await page.getByTestId('review-generate').click();
await page.getByText(/تمت إضافة اقتراح واحد/).waitFor({ timeout: 30_000 });
check('an idea is suggested with its answers', /مكحلة/.test(await newCards.first().innerText()) && calls.includes('save_ideas'));
await page.getByRole('tab', { name: /مرفوضة/ }).click();
await page.getByText('«هل يذكرك بكوكب المريخ؟»').waitFor();
check('rejected suggestions are kept in their own list', (await page.getByTestId('review-card').count()) === 1);
r = await admin('/review?status=approved');
check('approved suggestions are kept in their own list', r.suggestions.length === 2, r.counts);

// --- 4. A file from an AI outside the panel: instructions, import, a correction, export ---
{
  const before = await (await fetch(`${URL_BASE}/api/content`)).json();
  const spoon = before.items.find((i) => i.id === 'spoon');
  const general = new Set(before.items.filter((i) => !i.section).flatMap((i) => [...i.yes, ...i.sometimes]));
  const extra = before.attributes.map((a) => a.id).find((id) => general.has(id) && !spoon.yes.includes(id) && !spoon.sometimes.includes(id));
  const file = {
    format: 'albox-content-v1',
    items: [
      { name: 'مكنسة قش', aliases: ['مكنسه خوص'], icon: '🧹', category: 'متفرقات', yes: ['handheld', 'no_such_property'], sometimes: [] },
      { name: spoon.name, yes: spoon.yes, sometimes: spoon.sometimes }, // unchanged: skipped
      { yes: ['handheld'] }, // no name: skipped
    ],
    edits: [{ id: 'spoon', yes: [...spoon.yes, extra], sometimes: spoon.sometimes.filter((a) => a !== extra), reason: 'تصحيح تجريبي' }],
    questions: [{ text: 'هل يباع عند العطار؟', variants: ['نلقاه عند العطار'], yes: ['spoon'], sometimes: [] }],
  };
  await page.getByRole('tab', { name: /للمراجعة/ }).click();
  await page.getByText('📥 من ذكاء اصطناعي خارجي (ملف)').click();
  await page.getByLabel('نوع التعليمات').selectOption('review');
  await page.getByTestId('review-copy').click();
  const copied = await Promise.race([
    page.getByText(/نُسخت التعليمات/).waitFor().then(() => 'clipboard'),
    page.getByLabel('نص التعليمات').waitFor().then(() => 'sheet'),
  ]);
  if (copied === 'sheet') {
    const shown = await page.getByLabel('نص التعليمات').inputValue();
    check('the instructions are shown to copy by hand', shown.includes('"edits"'), shown.slice(-300));
    await page.getByRole('button', { name: 'تم' }).click();
  } else check('the instructions are copied', true);

  await page.getByTestId('review-import').click();
  await page.getByLabel('نص الملف').fill('تفضل الملف:\n```json\n' + JSON.stringify(file) + '\n```');
  await page.getByTestId('import-send').click();
  const report = page.getByTestId('import-report');
  await report.waitFor();
  const reportText = await report.innerText();
  check('the import report counts what was added and skipped', /أُضيف 3 للمراجعة/.test(reportText) && /1 تعديل/.test(reportText) && /استُبعد 2/.test(reportText), reportText);
  check('each skipped entry has its reason', /موجود في اللعبة/.test(reportText) && /بلا اسم/.test(reportText), reportText);
  await report.getByRole('button', { name: 'تم' }).click();

  const editCards = page.getByTestId('review-edit').getByTestId('review-card');
  await editCards.first().waitFor();
  const diff = await editCards.first().getByTestId('review-diff').innerText();
  check('a correction shows what changes («لا ← نعم»)', /لا ← نعم/.test(diff), diff);
  check('imported suggestions carry the «مستورد» badge', (await page.getByText('📥 مستورد').count()) === 3);
  await editCards.first().getByRole('button', { name: '✅ موافقة' }).click();
  await page.getByText(`أُضيف «${spoon.name}» للعبة ✅`).waitFor();
  await newCards.filter({ hasText: 'مكنسة قش' }).getByRole('button', { name: '✅ موافقة' }).click();
  await page.getByText('أُضيف «مكنسة قش» للعبة ✅').waitFor();
  await newCards.filter({ hasText: 'العطار' }).getByRole('button', { name: '❌ رفض' }).click();
  await page.getByText('رُفض «هل يباع عند العطار؟»').waitFor();

  const after = await (await fetch(`${URL_BASE}/api/content`)).json();
  const broom = after.items.find((i) => i.name === 'مكنسة قش');
  check('the approved imported thing is in the game (unknown ids dropped)', !!broom && broom.yes.join() === 'handheld' && broom.aliases.includes('مكنسه خوص'), broom);
  check('the approved correction changed the answers', after.items.find((i) => i.id === 'spoon').yes.includes(extra));
  check('the rejected imported question is not added', !after.questions.some((q) => q.text.includes('العطار')));

  // The export, imported back as it is, suggests nothing.
  const exp = await admin('/review/export');
  check('the export has the general things and the property questions', exp.ok && exp.file.items.length > 100 && exp.file.properties.length > 20 && exp.file.items.some((i) => i.name === 'مكنسة قش'));
  const again = await admin('/review/import', { method: 'POST', body: JSON.stringify({ text: JSON.stringify(exp.file) }) });
  check('the export imported back adds nothing', again.ok && again.added.new + again.added.merge + again.added.edit === 0, again);
  const bad = await admin('/review/import', { method: 'POST', body: JSON.stringify({ text: '{"items": [' }) });
  check('a broken file is refused with a reason', bad.ok === false && /JSON/.test(bad.error), bad);
}

// --- 5. New with new: a thing written before a new question is approved asks for that answer ---
{
  const prompt = await admin('/review/prompt?kind=items');
  const ref = Number(/"ref": (\d+)/.exec(prompt.text)?.[1]);
  check('the instructions carry a snapshot number', ref > 0, prompt.text?.slice(-200));
  const file = {
    format: 'albox-content-v1', ref,
    items: [{ name: 'حجر نرد', icon: '🎲', category: 'متفرقات', yes: ['handheld'], sometimes: [] }],
    questions: [{ text: 'هل يستخدم في ألعاب الطاولة؟', label: 'ألعاب الطاولة', yes: ['spoon'], sometimes: [] }],
  };
  const imp = await admin('/review/import', { method: 'POST', body: JSON.stringify({ text: JSON.stringify(file) }) });
  check('the file with its number is imported', imp.ok && imp.added.new === 2 && !imp.warnings.some((w) => w.includes('ref')), imp);
  await page.reload();
  await page.getByRole('tab', { name: '🤖 الاقتراحات' }).click();
  await page.getByTestId('review').waitFor();
  const dice = newCards.filter({ hasText: 'حجر نرد' });
  await dice.waitFor();
  check('nothing is missing before the question is approved', (await dice.getByTestId('review-missing').count()) === 0);
  await newCards.filter({ hasText: 'ألعاب الطاولة' }).getByRole('button', { name: '✅ موافقة' }).click();
  await page.getByText('أُضيف «هل يستخدم في ألعاب الطاولة؟» للعبة ✅').waitFor();
  const missing = dice.getByTestId('review-missing');
  await missing.waitFor();
  check('the thing shows the question it does not know', /هل يستخدم في ألعاب الطاولة؟/.test(await missing.innerText()), await missing.innerText());
  const approve = dice.getByRole('button', { name: '✅ موافقة' });
  check('approval waits for that answer', await approve.isDisabled());
  await missing.getByRole('group', { name: 'هل يستخدم في ألعاب الطاولة؟' }).getByRole('button', { name: 'نعم' }).click();
  await approve.click();
  await page.getByText('أُضيف «حجر نرد» للعبة ✅').waitFor();
  const c = await (await fetch(`${URL_BASE}/api/content`)).json();
  const attr = c.questions.find((q) => q.text === 'هل يستخدم في ألعاب الطاولة؟').attr;
  check('the owner\'s answer is saved with the thing', c.items.find((i) => i.name === 'حجر نرد').yes.includes(attr));
  check('the question kept its own answers', c.items.find((i) => i.id === 'spoon').yes.includes(attr));
}

// --- 6. The other sections: pick «🎤 فنانين», copy its instructions, import names with facts ---
{
  await page.getByText('📥 من ذكاء اصطناعي خارجي (ملف)').click();
  await page.getByRole('radio', { name: /فنانين/ }).click();
  check('the artists section has no kind or export', (await page.getByLabel('نوع التعليمات').count()) === 0 && (await page.getByTestId('review-export').count()) === 0);
  const prompt = await admin('/review/prompt?section=artists');
  check('the artists instructions ask for facts in the game\'s codes', prompt.ok && prompt.text.includes('singer | مطرب') && prompt.text.includes('"section": "artists"'), prompt.text?.slice(-300));
  const file = { format: 'albox-content-v1', section: 'artists', items: [
    { name: 'فنانة الملف', aliases: ['مطربة الملف'], born: 1988, gender: 'f', country: 'ae', roles: ['singer'], start: 2008 },
    { name: 'فنان بلا مهنة', born: 1970, gender: 'm', country: 'sa' },
  ] };
  await page.getByTestId('review-import').click();
  await page.getByText('📥 استيراد ملف · 🎤 فنانين').waitFor();
  await page.getByLabel('نص الملف').fill(JSON.stringify(file));
  await page.getByTestId('import-send').click();
  const report = page.getByTestId('import-report');
  await report.waitFor();
  const reportText = await report.innerText();
  check('the artists file: one added, one skipped with its reason', /أُضيف 1 للمراجعة/.test(reportText) && /المهنة/.test(reportText), reportText);
  await report.getByRole('button', { name: 'تم' }).click();
  const card = newCards.filter({ hasText: 'فنانة الملف' });
  await card.waitFor();
  check('the card says it is an artist', /فنان ·/.test(await card.innerText()), await card.innerText());
  await card.getByRole('button', { name: '✅ موافقة' }).click();
  await page.getByText('أُضيف «فنانة الملف» للعبة ✅').waitFor();
  const c = (await admin('/content')).content;
  const added = c.items.find((i) => i.name === 'فنانة الملف');
  check('the approved artist is in the artists section with her answers', added?.section === 'artists' && added.facts?.country === 'ae' && added.yes.includes('ar_female') && added.aliases.includes('مطربة الملف'), added);
  const wrong = await admin('/review/import', { method: 'POST', body: JSON.stringify({ text: JSON.stringify(file), section: 'football' }) });
  check('an artists file imported as players is refused', wrong.ok === false && /قسم آخر/.test(wrong.error), wrong);
  const wrongGeneral = await admin('/review/import', { method: 'POST', body: JSON.stringify({ text: JSON.stringify(file) }) });
  check('an artists file imported as general things is refused', wrongGeneral.ok === false && /قسم آخر/.test(wrongGeneral.error), wrongGeneral);
}

check('no page errors', errors.length === 0, errors);
await browser.close();
claude.close();
console.log(failures ? `E2E review: ${failures} failed` : 'E2E review passed');
process.exit(failures ? 1 : 0);
