// Real players from Wikidata in the admin panel, end to end, against a fresh `wrangler dev --local`
// (after `npm run build`, which ships client/public/football-pool.json) with
//   --var ADMIN_PASSWORD:test-pass --var ALLOW_TEST_HOOKS:1 --var ROOMS_PER_IP:10000
//   --var WIKIDATA_API_BASE:http://localhost:3599/w/api.php --var ANTHROPIC_API_BASE:http://localhost:3499
// The live «check on Wikidata» talks to a stand-in API started here (a transfer to Al-Fayha), and the
// optional AI check to a stand-in Claude API.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { Client, sleep, URL_BASE } from './probes/wsclient.mjs';

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ' — ' + JSON.stringify(detail).slice(0, 300) : ''}`); };
const { token } = await (await fetch(`${URL_BASE}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'test-pass' }) })).json();
const admin = (path, init = {}) => fetch(`${URL_BASE}/api/admin${path}`, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } }).then((r) => r.json());
const pool = await (await fetch(`${URL_BASE}/football-pool.json`)).json();
check('the Wikidata list is served with the app', pool.players.length > 500 && pool.players.every((p) => /^Q\d+$/.test(p.qid) && p.facts.qid === p.qid), pool.players.length);

// --- A stand-in for the Wikidata API: every player moved from Al-Hilal to Al-Fayha in 2025 ---
const wdCalls = [];
const claim = (id, start, end) => ({ rank: 'normal', mainsnak: { datavalue: { value: { id } } }, qualifiers: { ...(start ? { P580: [{ datavalue: { value: { time: start } } }] } : {}), ...(end ? { P582: [{ datavalue: { value: { time: end } } }] } : {}) } });
const wd = createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  wdCalls.push({ ua: req.headers['user-agent'], params: Object.fromEntries(u.searchParams) });
  const send = (v) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
  const p = u.searchParams;
  if (p.get('action') === 'wbgetentities') {
    return send({ entities: { Q73965: { labels: { ar: { value: 'نادي الهلال' }, en: { value: 'Al Hilal SFC' } } }, Q900: { labels: { ar: { value: 'نادي الفيحاء' }, en: { value: 'Al-Fayha FC' } } } } });
  }
  if (p.get('property') === 'P54') return send({ claims: { P54: [claim('Q73965', '+2015-01-01T00:00:00Z', '+2025-07-01T00:00:00Z'), claim('Q900', '+2025-07-01T00:00:00Z')] } });
  if (p.get('property') === 'P118') return send({ claims: { P118: [claim('Q255633')] } }); // Saudi Pro League
  return send({ claims: {} });
});
await new Promise((r) => wd.listen(3599, r));

// --- A stand-in for Claude (the optional AI check) ---
const claudeCalls = [];
const claude = createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const body = JSON.parse(raw || '{}');
    claudeCalls.push(body);
    const name = /footballer «([^»]+)»/.exec(body.messages[0].content)?.[1] ?? '';
    res.writeHead(200, { 'content-type': 'application/json', 'request-id': 'req_t' });
    res.end(JSON.stringify({
      id: 'msg', type: 'message', role: 'assistant', model: body.model, stop_reason: 'tool_use', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 },
      content: [{ type: 'tool_use', id: 'toolu_1', name: 'save_player', input: {
        found: true, name, aliases: [], born: 1999, nation: 'sa', positions: ['mid'], foot: 'R', retired_year: 0, died_year: 0, coach: false,
        current_club: 'al_nassr', current_league: 'sau', clubs: [{ club: 'al_nassr', league: 'sau' }], awards: [], world_cup: false, confidence: 'medium', notes: 'انتقل مؤخراً',
      } }],
    }));
  });
});
await new Promise((r) => claude.listen(3499, r));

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
const football = async () => (await admin('/content')).content.items.filter((i) => i.section === 'football');
const before = (await football()).length;

await page.goto(`${URL_BASE}/admin`);
await page.getByLabel('كلمة المرور').fill('test-pass');
await page.getByRole('button', { name: 'دخول' }).click();
await page.getByRole('tab', { name: 'كرة القدم' }).click();

// --- 1. The list: real players not in the game, the group furthest below its share first ---
await page.getByRole('button', { name: 'اعرض القائمة' }).click();
const box = page.getByLabel('لاعبون من Wikidata');
const list = box.getByLabel('لاعبون مقترحون');
await list.locator('li[data-testid^="pool-"]').first().waitFor();
check('it starts on the Saudi players (furthest below 30 %)', (await box.getByRole('radio', { name: /سعوديون/ }).getAttribute('aria-checked')) === 'true');
const inGame = new Set((await football()).map((i) => i.name));
const names = await list.locator('li[data-testid^="pool-"] b').allTextContents();
check('only players the game does not have', names.length === 20 && names.every((n) => !inGame.has(n)), names.slice(0, 5));
await box.getByLabel('ابحث في قائمة Wikidata').fill('الهلال');
await page.waitForTimeout(300);
const hilal = await list.locator('li[data-testid^="pool-"]').count();
check('search by club', hilal > 0, hilal);
await box.getByLabel('ابحث في قائمة Wikidata').fill('');
await wide('the Wikidata list');
await shot('wd-list');

// --- 2. Add two at once, and one after reviewing it ---
const rows = list.locator('li[data-testid^="pool-"]');
const qids = [];
for (let i = 0; i < 2; i++) {
  qids.push((await rows.nth(i).getAttribute('data-testid')).replace('pool-', ''));
  await rows.nth(i).getByRole('checkbox').check();
}
await box.getByRole('button', { name: /أضف المختارين \(2\)/ }).click();
await page.getByText('✅ أُضيف 2 لاعباً من Wikidata').waitFor();
let items = await football();
const added = qids.map((q) => items.find((i) => i.facts?.qid === q));
check('both are saved with their Wikidata item, today\'s check date and answers', added.every((i) => i && /^\d{4}-\d{2}$/.test(i.facts.checked) && i.yes.includes(`fb_nat_${i.facts.nation}`)), added.map((i) => i?.name));
const third = list.locator('li[data-testid^="pool-"]').first();
const thirdName = await third.locator('b').textContent();
await third.getByRole('button', { name: '👀 راجِع' }).click();
await page.getByRole('heading', { name: `مراجعة ${thirdName}` }).waitFor();
check('the review form is filled from Wikidata', (await page.getByLabel('اسم اللاعب').inputValue()) === thirdName);
await wide('the review form');
await shot('wd-review');
await page.getByTestId('player-save').click();
await page.getByText(`✅ أُضيف «${thirdName}»`).waitFor();
items = await football();
check('three players added', items.length === before + 3, items.length - before);

// --- 3. Check one on Wikidata after a transfer, and apply it ---
await sleep(500);
const target = added[0];
await page.getByLabel('ابحث عن لاعب').fill(target.name);
await page.getByRole('button', { name: `تعديل ${target.name}` }).click();
await page.getByRole('button', { name: '🔄 تحقق من Wikidata' }).click();
const result = page.getByLabel('نتيجة Wikidata');
await result.waitFor();
check('the live check shows the new club', (await result.textContent()).includes('يلعب الآن في الفيحاء (منذ 2025)'), await result.textContent());
check('it asked Wikidata politely: small requests, identified', wdCalls.length >= 3 && wdCalls.every((c) => /TheBoxGame/.test(c.ua) && c.params.maxlag === '5') && !wdCalls.some((c) => c.params.props === 'claims'), wdCalls.map((c) => c.params.action));
await result.getByRole('button', { name: 'طبّق على النموذج' }).click();
check('the form shows the new club', (await page.getByLabel('اسم النادي الحالي').inputValue()) === 'الفيحاء');
await shot('wd-check');
await page.getByTestId('player-save').click();
await page.getByText(`✅ حُفظ «${target.name}»`).waitFor();
const moved = (await football()).find((i) => i.id === target.id);
check('saved: the new club, its league, the old club kept in the career', moved.facts.club === 'الفيحاء' && moved.facts.league === 'sau' && moved.yes.includes('fb_lgnow_sau') && moved.facts.clubs.includes('الفيحاء'), moved.facts);

// --- 4. The optional AI check (Claude): off until a key is saved ---
await page.getByLabel('ابحث عن لاعب').fill(target.name);
await page.getByRole('button', { name: `تعديل ${target.name}` }).click();
check('no AI button while the AI check is off', (await page.getByRole('button', { name: '🤖 تحقق بالذكاء الاصطناعي' }).count()) === 0);
await page.getByRole('button', { name: 'إلغاء' }).click();
await page.getByRole('button', { name: 'التحقق بالذكاء الاصطناعي' }).click();
await page.getByText('تفعيل Claude', { exact: true }).click();
await page.getByLabel('مفتاح Claude').fill('sk-ant-api03-e2e-key-1234');
await page.getByTestId('ai-save').click();
await page.getByRole('button', { name: /التحقق بالذكاء الاصطناعي \(مفعّل\)/ }).waitFor();
await page.getByLabel('ابحث عن لاعب').fill(target.name);
await page.getByRole('button', { name: `تعديل ${target.name}` }).click();
await page.getByRole('button', { name: '🤖 تحقق بالذكاء الاصطناعي' }).click();
await page.getByLabel('ملاحظات للمراجعة').waitFor();
check('the AI check fills the form for review (web search on)', (await page.getByLabel('النادي الحالي').inputValue()) === 'al_nassr' && claudeCalls[0]?.tools?.[0]?.type === 'web_search_20260209', claudeCalls.length);
await page.getByRole('button', { name: 'إلغاء' }).click();
await admin('/settings', { method: 'PUT', body: JSON.stringify({ footballAiEngine: 'none', claudeApiKey: null }) });

// --- 5. An added player can be hidden in a round ---
await sleep(1200);
{
  const A = new Client(); const B = new Client();
  const { code } = await A.call('room:create', { name: 'أحمد', avatar: 'box01' });
  await B.call('room:join', { code, name: 'بدر', avatar: 'box02' });
  await A.call('room:section', { section: 'football' });
  await A.call('game:start');
  check('a player from Wikidata can be hidden in a round', (await A.call('item:hide', { itemId: added[1].id })).ok);
  A.close(); B.close();
}

check('no page errors', errors.length === 0, errors);
await browser.close();
wd.close();
claude.close();
console.log(failures ? `E2E football Wikidata: ${failures} failed` : 'E2E football Wikidata passed');
process.exit(failures ? 1 : 0);
