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
await page.getByText(/تمت إضافة \d+ اقتراحاً/).waitFor({ timeout: 30_000 });
check('Claude sorted, then filled in the answers', calls.includes('save_sorting') && calls.includes('save_things') && calls.includes('save_question'), calls);

const newCards = page.getByTestId('review-new').getByTestId('review-card');
const mergeCards = page.getByTestId('review-merge').getByTestId('review-card');
check('a new thing and a new question are listed under «جديد»', (await newCards.count()) === 2, await newCards.allInnerTexts());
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
await page.getByText(/تمت إضافة 1 اقتراحاً/).waitFor({ timeout: 30_000 });
check('an idea is suggested with its answers', /مكحلة/.test(await newCards.first().innerText()) && calls.includes('save_ideas'));
await page.getByRole('tab', { name: /مرفوضة/ }).click();
await page.getByText('«هل يذكرك بكوكب المريخ؟»').waitFor();
check('rejected suggestions are kept in their own list', (await page.getByTestId('review-card').count()) === 1);
r = await admin('/review?status=approved');
check('approved suggestions are kept in their own list', r.suggestions.length === 2, r.counts);

check('no page errors', errors.length === 0, errors);
await browser.close();
claude.close();
console.log(failures ? `E2E review: ${failures} failed` : 'E2E review passed');
process.exit(failures ? 1 : 0);
