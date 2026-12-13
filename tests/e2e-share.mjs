// The results screen's share picture and the guests' «افتح غرفتك الخاصة», against wrangler dev with
// ADMIN_PASSWORD=test-pass on a fresh database. Rounds are played by socket players; then phones open
// the same seats (their saved session) to see the results as the host and as a guest.
import { createRequire } from 'node:module';
import { Client, sleep, URL_BASE } from './probes/wsclient.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ' — ' + JSON.stringify(detail).slice(0, 300) : ''}`); };
const until = async (what, fn, ms = 20_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await sleep(150); }
  throw new Error(`timed out waiting for ${what}`);
};
const admin = async (path, token) => (await fetch(`${URL_BASE}/api/admin${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })).json();
const login = await (await fetch(`${URL_BASE}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'test-pass' }) })).json();
check('admin login', !!login.token);
const events = async () => (await admin('/stats?days=1', login.token)).events ?? {};
const before = await events();

const mk = () => { const c = new Client(); c.st = null; c.on('state:update', (x) => (c.st = x)); return c; };
const errors = [];
const browser = await chromium.launch();

/** A phone that opens the seat of `session` ({ code, token }). `share` fakes a phone that can share files. */
async function phone(session, { share = false } = {}) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'ar', acceptDownloads: true });
  await ctx.addInitScript(([s, canShare]) => {
    // Only on the first page: a later page (e.g. after «افتح غرفتك الخاصة») keeps what the app saved.
    if (!sessionStorage.getItem('e2e:seeded')) {
      sessionStorage.setItem('e2e:seeded', '1');
      localStorage.setItem('alsundooq:session', JSON.stringify(s));
    }
    localStorage.setItem('alsundooq:tour-seen', '1');
    if (canShare) {
      navigator.canShare = (d) => !!d?.files?.length;
      navigator.share = async (d) => { window.__shared = { name: d.files[0].name, type: d.files[0].type, size: d.files[0].size, text: d.text }; };
    } else {
      // Like most desktop browsers: no file sharing, so the picture is saved instead.
      navigator.canShare = undefined;
    }
  }, [session, share]);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await p.goto(URL_BASE + '/');
  return p;
}

/** The preview picture is the real card: 1080×1920. */
const previewSize = (p) => p.locator('.share-preview').evaluate((img) => (img.complete ? [img.naturalWidth, img.naturalHeight] : [0, 0]));

// ---------------- A classic round: سارة (host) and خالد are opened, بدر (guest) wins ----------------
const A = mk(), B = mk(), C = mk();
const { code, token: tokenA } = await A.call('room:create', { name: 'سارة', avatar: 'box01' });
const { token: tokenB } = await B.call('room:join', { code, name: 'بدر', avatar: 'box02' });
await C.call('room:join', { code, name: 'خالد', avatar: 'box03' });
await until('3 players', () => A.st?.players.length === 3);
await A.call('game:start');
const items = { [A.st.you]: 'cat', [B.st.you]: 'car', [C.st.you]: 'spoon' };
for (const c of [A, B, C]) { await c.call('item:hide', { itemId: items[c.st.you] }); await c.call('card:draw'); }
await until('the round to start', () => A.st.phase === 'asking', 15_000);
const byId = { [A.st.you]: A, [B.st.you]: B, [C.st.you]: C };
const keep = B.st.you; // بدر stays hidden
const QUESTIONS = ['q_living', 'q_animal', 'q_pet', 'q_dangerous', 'q_fur', 'q_eggs', 'q_legs', 'q_flies', 'q_metal', 'q_eat', 'q_big', 'q_wheels'];
for (let turn = 0; turn < 12 && A.st.phase !== 'finished'; turn++) {
  const s = A.st;
  const me = s.players[s.turnIndex].id;
  const c = byId[me];
  const target = s.players.find((p) => p.id !== me && p.id !== keep && !p.eliminated && !p.left) ?? s.players.find((p) => p.id !== me && !p.eliminated);
  const asked = await c.call('question:confirm', { questionId: QUESTIONS[turn], typed: '' });
  const guessed = await c.call('guess:submit', { targetId: target.id, itemId: items[target.id] });
  if (!asked.ok || !guessed.ok) throw new Error(`turn ${turn + 1}: ${asked.error ?? ''} ${guessed.error ?? ''}`);
  await until('the next turn or the results', () => A.st.phase === 'finished' || A.st.turnNumber !== s.turnNumber, 15_000);
}
await until('classic results', () => A.st.phase === 'finished');
check('بدر (a guest) won the classic round', A.st.winnerIds.length === 1 && A.st.winnerIds[0] === keep, A.st.winnerIds);

// The host's phone: share opens the share sheet with the picture and the link.
const host = await phone({ code, token: tokenA }, { share: true });
await host.getByTestId('share-result').waitFor();
await until('the host\'s picture', async () => (await previewSize(host))[0] > 0);
check('host: the preview is the 1080×1920 picture', (await previewSize(host)).join('×') === '1080×1920', await previewSize(host));
check('host: «جولة جديدة» and no guest button', (await host.getByRole('button', { name: /جولة جديدة/ }).isVisible()) && (await host.getByTestId('guest-cta').count()) === 0);
await host.getByRole('button', { name: /شارك النتيجة/ }).click();
await until('the share sheet', () => host.evaluate(() => !!window.__shared));
const shared = await host.evaluate(() => window.__shared);
check('host: shares a PNG file and the link with ?ref=share', shared.name === 'albox-result.png' && shared.type === 'image/png' && shared.size > 50_000 && shared.text.includes('https://albox.fun/?ref=share'), shared);
check('host: no horizontal scroll on the results', await host.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
await host.screenshot({ path: process.env.E2E_SHOTS ? `${process.env.E2E_SHOTS}/share-host.png` : '/dev/null', fullPage: true }).catch(() => {});

// The guest's phone (the winner): no file sharing, so the picture is saved; and «افتح غرفتك الخاصة».
const guest = await phone({ code, token: tokenB });
await guest.getByTestId('guest-cta').waitFor();
const order = await guest.evaluate(() => {
  const cta = document.querySelector('[data-testid="guest-cta"]');
  const wait = [...document.querySelectorAll('p')].find((p) => p.textContent.includes('بانتظار المضيف'));
  return !!cta && !!wait && !!(cta.compareDocumentPosition(wait) & Node.DOCUMENT_POSITION_FOLLOWING);
});
check('guest: «افتح غرفتك الخاصة» above «بانتظار المضيف»', order);
check('guest: no «جولة جديدة»', (await guest.getByRole('button', { name: /جولة جديدة/ }).count()) === 0);
await until('the guest\'s picture', async () => (await previewSize(guest))[0] > 0);
const download = guest.waitForEvent('download');
await guest.getByRole('button', { name: /شارك النتيجة/ }).click();
const file = await download;
const bytes = await (await import('node:fs/promises')).readFile(await file.path());
const png = bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? [bytes.readUInt32BE(16), bytes.readUInt32BE(20)] : null;
check('guest: the picture is saved (PNG, 1080×1920)', file.suggestedFilename() === 'albox-result.png' && png?.join('×') === '1080×1920', png);
check('guest: «تم حفظ الصورة، نزّلها في الستوري»', await guest.getByText('تم حفظ الصورة، نزّلها في الستوري').first().isVisible());
if (process.env.E2E_SHOTS) await guest.screenshot({ path: `${process.env.E2E_SHOTS}/share-guest.png`, fullPage: true });

// «افتح غرفتك الخاصة»: leaves the room and goes to the start card (no tour), then makes a room.
// The front page is prerendered (it has #start before the app runs): wait for the new page and the app.
await Promise.all([guest.waitForURL(/\?ref=guest/, { waitUntil: 'commit' }), guest.getByTestId('guest-cta').click()]);
await guest.getByPlaceholder('مثلاً: أبو فهد').waitFor();
await until('the address cleaned', async () => new URL(guest.url()).search === '');
await until('the guest to leave the room', () => A.st.players.find((p) => p.id === keep)?.left === true || !A.st.players.some((p) => p.id === keep));
check('guest: back home without the tour, address cleaned', (await guest.getByTestId('tour').count()) === 0 && new URL(guest.url()).search === '');
await guest.getByPlaceholder('مثلاً: أبو فهد').fill('بدر');
await guest.getByRole('button', { name: 'إنشاء غرفة جديدة' }).click();
await guest.getByText('غرفة الانتظار').waitFor();
await until('the room in the address', async () => /\?room=[A-Z]{4}/.test(guest.url())).catch(() => {});
check('guest: opened a room of their own', /\?room=[A-Z]{4}/.test(guest.url()), guest.url());

// ---------------- A harmony round: the guest sees the button too ----------------
const H = mk(), G = mk(), J = mk();
const { code: hcode, token: tokenG0 } = await H.call('room:create', { name: 'نورة', avatar: 'box04' });
const { token: tokenG } = await G.call('room:join', { code: hcode, name: 'فهد', avatar: 'box05' });
await J.call('room:join', { code: hcode, name: 'ريم', avatar: 'box06' });
await until('3 players', () => H.st?.players.length === 3);
await H.call('room:mode', { mode: 'harmony' });
await H.call('harmony:count', { count: 5 });
await H.call('game:start');
for (let box = 0; box < 5; box++) {
  await until(`box ${box + 1}`, () => H.st.phase === 'writing' && H.st.harmony.box === box);
  await H.call('harmony:write', { text: `كبسة ${box}` });
  await G.call('harmony:write', { text: `كبسة ${box}` });
  await J.call('harmony:write', { text: `برجر ${box}` });
}
await until('the reveal', () => H.st.phase === 'revealing');
for (let i = 0; i < 8 && H.st.phase !== 'finished'; i++) { await H.call('harmony:next'); await sleep(300); }
await until('harmony results', () => H.st.phase === 'finished');
const hguest = await phone({ code: hcode, token: tokenG });
await hguest.getByTestId('harmony-ranking').waitFor();
await hguest.getByTestId('guest-cta').waitFor();
await until('the harmony picture', async () => (await previewSize(hguest))[0] > 0);
check('harmony guest: share picture and «افتح غرفتك الخاصة»', (await previewSize(hguest)).join('×') === '1080×1920');
const hhost = await phone({ code: hcode, token: tokenG0 });
await hhost.getByTestId('harmony-ranking').waitFor();
await hhost.getByTestId('share-result').waitFor();
check('harmony host: share and «جولة جديدة», no guest button', (await hhost.getByRole('button', { name: /جولة جديدة/ }).isVisible()) && (await hhost.getByTestId('guest-cta').count()) === 0);

// ---------------- The owner's numbers ----------------
await sleep(1500);
const after = await events();
const delta = (k) => (after[k] ?? 0) - (before[k] ?? 0);
check('counted: share opened 2, done 2', delta('share_opened') === 2 && delta('share_done') === 2, after);
check('counted: 2 guests saw the button, 1 pressed it, 1 room from a guest', delta('guest_seen') === 2 && delta('guest_cta') === 1 && delta('room_created:guest') === 1, after);
const panel = await browser.newPage();
await panel.goto(URL_BASE + '/admin');
await panel.fill('input[type="password"]', 'test-pass');
await panel.keyboard.press('Enter');
await panel.getByRole('tab', { name: 'الإحصائيات' }).click();
await panel.getByTestId('share-stats').waitFor();
const card = await panel.getByTestId('share-stats').textContent();
check('admin: the sharing card shows the rates', card.includes('نسبة المشاركة') && card.includes('ضيوف فتحوا غرفة') && card.includes('50%'), card);

await browser.close();
for (const c of [A, B, C, H, G, J]) c.ws?.close();
check('no errors in the pages', errors.length === 0, errors);
console.log(failures ? `${failures} FAILED` : 'E2E share passed');
process.exit(failures ? 1 : 0);
