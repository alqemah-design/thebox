// The football tab's AI helper end to end, against a fresh `wrangler dev --local` with
//   --var ADMIN_PASSWORD:test-pass --var ALLOW_TEST_HOOKS:1 --var TEST_AI:mock
//   --var ANTHROPIC_API_BASE:http://localhost:3499 --var ROOMS_PER_IP:10000
// Cloudflare engine: a stand-in for the AI binding (src/worker/testAi.ts). Claude engine: the real
// SDK inside the Worker, talking to a stand-in API started here (pause_turn, strict tool, 401).
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { Client, sleep, URL_BASE } from './probes/wsclient.mjs';

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ' — ' + JSON.stringify(detail).slice(0, 300) : ''}`); };
const { token } = await (await fetch(`${URL_BASE}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'test-pass' }) })).json();
const admin = (path, init = {}) => fetch(`${URL_BASE}/api/admin${path}`, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } }).then((r) => r.json());

// --- A stand-in for the Claude API ---
const claudeRequests = [];
const message = (stop, content) => ({ id: 'msg_t', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: stop, stop_sequence: null, content, usage: { input_tokens: 1, output_tokens: 1 } });
const CLAUDE_FACTS = {
  found: true, name: 'فيكتور جيوكيريس', aliases: ['جيوكيريس', 'غيوكيريس'], born: 1998, nation: 'se', positions: ['fw'], foot: 'R',
  retired_year: 0, coach: false, current_club: 'arsenal', current_league: 'eng',
  clubs: [{ club: 'سبورتينغ لشبونة', league: 'por' }, { club: 'كوفنتري سيتي', league: 'other' }, { club: 'arsenal', league: 'eng' }],
  awards: ['league'], world_cup: false, confidence: 'high', notes: '',
};
const server = createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const body = JSON.parse(raw || '{}');
    claudeRequests.push({ path: req.url, auth: req.headers.authorization ?? req.headers['x-api-key'], beta: req.headers['anthropic-beta'], body });
    const send = (status, value) => { res.writeHead(status, { 'content-type': 'application/json', 'request-id': 'req_t' }); res.end(JSON.stringify(value)); };
    if (String(req.headers.authorization ?? req.headers['x-api-key']).includes('bad')) return send(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
    const tool = body.tools?.find((t) => t.name)?.name;
    if (tool === 'suggest_players') {
      return send(200, message('tool_use', [{ type: 'tool_use', id: 'toolu_s', name: 'suggest_players', input: { players: [
        { name: 'إرلينغ هالاند', nation: 'no', position: 'fw', active: true, why: 'موجود' },
        { name: 'فيكتور جيوكيريس', nation: 'se', position: 'fw', active: true, why: 'هداف' },
      ] } }]));
    }
    // Facts: the first turn pauses during the web search; the second answers with the tool.
    if (body.messages.length === 1) {
      return send(200, message('pause_turn', [
        { type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: { query: 'Viktor Gyökeres club' } },
        { type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: [] },
      ]));
    }
    return send(200, message('tool_use', [{ type: 'tool_use', id: 'toolu_f', name: 'save_player', input: CLAUDE_FACTS }]));
  });
});
await new Promise((r) => server.listen(3499, r));

const browser = await chromium.launch();
const page = await (await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('dialog', (d) => d.accept());
const shot = async (name) => { if (process.env.E2E_SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png`, fullPage: true }); } };
const wide = async (where) => {
  const w = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(`${where} fits the phone`, w <= 1, w);
};

await page.goto(`${URL_BASE}/admin`);
await page.getByLabel('كلمة المرور').fill('test-pass');
await page.getByRole('button', { name: 'دخول' }).click();
await page.getByRole('tab', { name: 'كرة القدم' }).click();
const helper = page.getByLabel('الإضافة بالذكاء الاصطناعي');
await helper.waitFor();
check('the helper uses the free Cloudflare engine by default', (await helper.textContent()).includes('Cloudflare (مجاني)'));
check('it starts on the group furthest below its target (Saudi)', (await helper.getByRole('radio', { name: /سعوديون/ }).getAttribute('aria-checked')) === 'true');

// --- 1. Suggest Saudi names (Cloudflare engine) ---
await helper.getByLabel('ملاحظة للذكاء الاصطناعي').fill('لاعبو دوري روشن الحاليون');
await helper.getByRole('button', { name: '✨ اقترح أسماء' }).click();
const names = helper.getByLabel('الأسماء المقترحة');
await names.waitFor();
const listed = await names.locator('b').allTextContents();
check('suggests only new Saudi names, once each', JSON.stringify(listed) === JSON.stringify(['مصعب الجوير', 'مروان الصحفي', 'يوسف الثنيان']), listed);
await wide('suggestions');
await shot('ai-suggest');

// --- 2. Fetch the facts of the picked ones ---
await helper.getByLabel('اختيار مروان الصحفي').uncheck();
await helper.getByRole('button', { name: /اجلب معلومات المختارين \(2\)/ }).click();
await helper.getByTestId('draft-مصعب الجوير').waitFor();
await helper.getByTestId('draft-يوسف الثنيان').waitFor();
const retiredDraft = await helper.getByTestId('draft-يوسف الثنيان').textContent();
check('a draft shows the facts and what to check', retiredDraft.includes('معتزل 2000') && retiredDraft.includes('ثقة متوسطة') && retiredDraft.includes('تأكد من سنة الاعتزال'), retiredDraft);
await wide('drafts');
await shot('ai-drafts');

// --- 3. Approve one directly; review the other in the form, then save ---
await helper.getByTestId('draft-مصعب الجوير').getByRole('button', { name: '✔ اعتمد' }).click();
await helper.getByText('✔ أُضيف إلى اللعبة').first().waitFor();
await helper.getByTestId('draft-يوسف الثنيان').getByRole('button', { name: '👀 راجِع' }).click();
await page.getByRole('heading', { name: 'مراجعة يوسف الثنيان' }).waitFor();
check('the review form is filled', (await page.getByLabel('اسم اللاعب').inputValue()) === 'يوسف الثنيان' && (await page.getByLabel('سنة الاعتزال').inputValue()) === '2000');
check('the AI notes are shown above the form', (await page.getByLabel('ملاحظات الذكاء الاصطناعي').textContent()).includes('تأكد من سنة الاعتزال'));
await page.getByLabel('سنة الاعتزال').fill('1999'); // the owner corrects a fact
await shot('ai-review');
await page.getByTestId('player-save').click();
await page.getByText('✅ أُضيف «يوسف الثنيان»').waitFor();
let content = (await admin('/content')).content;
const jowair = content.items.find((i) => i.name === 'مصعب الجوير');
const thunayan = content.items.find((i) => i.name === 'يوسف الثنيان');
check('the approved player is saved with mapped clubs and answers', jowair?.facts.club === 'al_shabab' && jowair.facts.clubs.join() === 'al_hilal,al_shabab' && jowair.yes.includes('fb_now_al_shabab'), jowair?.facts);
check('the reviewed player keeps the owner\'s correction', thunayan?.facts.retired === 1999 && !thunayan.facts.club && thunayan.yes.includes('fb_club_al_hilal'), thunayan?.facts);

// The new player can be hidden in a football round.
await sleep(1200);
{
  const A = new Client(); const B = new Client();
  const { code } = await A.call('room:create', { name: 'أحمد', avatar: 'box01' });
  await B.call('room:join', { code, name: 'بدر', avatar: 'box02' });
  await A.call('room:section', { section: 'football' });
  await A.call('game:start');
  check('an AI-added player can be hidden in a round', (await A.call('item:hide', { itemId: jowair.id })).ok);
  A.close(); B.close();
}

// --- 4. «Fill with AI» in the add form; a name already in the game ---
await page.getByRole('button', { name: '➕ أضف لاعباً' }).click();
await page.getByLabel('اسم اللاعب').fill('سالم');
await page.getByRole('button', { name: '🤖 املأ المعلومات بالذكاء الاصطناعي' }).click();
await page.getByText('«سالم الدوسري» موجود في اللعبة').waitFor();
check('the add form refuses a player already in the game', true);
await page.getByLabel('اسم اللاعب').fill('مروان الصحفي');
await page.getByRole('button', { name: '🤖 املأ المعلومات بالذكاء الاصطناعي' }).click();
await page.getByLabel('ملاحظات الذكاء الاصطناعي').waitFor();
check('the form is filled from the AI, with an unknown club as a name', (await page.getByLabel('اسم النادي الحالي').inputValue()) === 'بيرشوت' && (await page.getByLabel('ملاحظات الذكاء الاصطناعي').textContent()).includes('«بيرشوت» ليس في قائمة الأندية'));
await page.getByRole('button', { name: 'إلغاء' }).click();

// --- 5. An engine error is explained ---
const failed = await admin('/football/ai/facts', { method: 'POST', body: JSON.stringify({ name: 'عطل' }) });
check('an engine failure is explained', !failed.ok && failed.error.includes('محرك Cloudflare لم يرد'), failed);
const unknown = await admin('/football/ai/facts', { method: 'POST', body: JSON.stringify({ name: 'لاعب مجهول' }) });
check('an unknown player is refused with the reason', !unknown.ok && unknown.error.includes('لم يتعرّف'), unknown);

// --- 6. Switch to Claude (key saved masked), suggest and fetch through the real SDK ---
await helper.getByRole('button', { name: 'إعدادات المحرك' }).click();
await page.getByRole('radio', { name: /Claude/ }).click();
await page.getByLabel('مفتاح Claude').fill('sk-ant-api03-e2e-test-key-1234');
await shot('ai-engine');
await page.getByTestId('engine-save').click();
await helper.getByText('⚙️ Claude').waitFor();
const s = (await admin('/overview')).settings;
check('the key is stored, and shown masked', s.footballAiEngine === 'claude' && s.hasClaudeKey && s.claudeApiKey.includes('••••') && !s.claudeApiKey.includes('e2e-test'), s.claudeApiKey);
await helper.getByRole('radio', { name: /عالميون/ }).click();
await helper.getByRole('button', { name: '✨ اقترح أسماء' }).click();
await names.getByText('فيكتور جيوكيريس').waitFor();
check('a close spelling of a player in the game is marked and not picked',
  (await names.locator('b').allTextContents()).join() === 'إرلينغ هالاند,فيكتور جيوكيريس' && (await names.textContent()).includes('قد يكون موجوداً باسم «إيرلينغ هالاند»') && !(await helper.getByLabel('اختيار إرلينغ هالاند').isChecked()));
await helper.getByRole('button', { name: /اجلب معلومات المختارين \(1\)/ }).click();
await helper.getByTestId('draft-فيكتور جيوكيريس').waitFor();
const facts = claudeRequests.filter((r) => r.body.tools?.some((t) => t.name === 'save_player'));
check('Claude searched the web, the paused turn was continued, and the answer came from the strict tool',
  facts.length === 2 && facts[0].body.tools[0].type === 'web_search_20260209' && facts[0].body.tools[1].strict === true && facts[1].body.messages.length === 2, facts.map((r) => r.body.messages.length));
check('Claude requests carry the key, the model, and the refusal fallback',
  facts[0].auth.includes('sk-ant-api03-e2e-test-key-1234') && facts[0].body.model === 'claude-opus-5-5' && facts[0].body.fallbacks === 'default' && String(facts[0].beta).includes('server-side-fallback-2026-07-01'), { auth: facts[0]?.auth?.slice(0, 12), beta: facts[0]?.beta });
check('the prompt names today\'s date', facts[0].body.messages[0].content.includes(`Today is ${new Date().toISOString().slice(0, 10)}`));
await helper.getByTestId('draft-فيكتور جيوكيريس').getByRole('button', { name: '✔ اعتمد' }).click();
await helper.getByText('✔ أُضيف إلى اللعبة').first().waitFor();
content = (await admin('/content')).content;
const gyokeres = content.items.find((i) => i.name === 'فيكتور جيوكيريس');
check('Claude\'s player is saved: known clubs by id, others by name', gyokeres?.facts.club === 'arsenal' && gyokeres.facts.clubs.join() === 'sporting,كوفنتري سيتي,arsenal' && gyokeres.icon === '🇸🇪', gyokeres?.facts);

// --- 7. A wrong key is explained ---
await admin('/settings', { method: 'PUT', body: JSON.stringify({ claudeApiKey: 'sk-ant-bad-key' }) });
const bad = await admin('/football/ai/suggest', { method: 'POST', body: JSON.stringify({ group: 'arab' }) });
check('a wrong Claude key is explained', !bad.ok && bad.error.includes('مفتاح Claude غير صحيح'), bad);
await admin('/settings', { method: 'PUT', body: JSON.stringify({ footballAiEngine: 'workers', claudeApiKey: null }) });

check('no page errors', errors.length === 0, errors);
await browser.close();
server.close();
console.log(failures ? `E2E football AI: ${failures} failed` : 'E2E football AI passed');
process.exit(failures ? 1 : 0);
