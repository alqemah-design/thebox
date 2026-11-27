// Admin API, live settings, paid-only features and the TV screen, against a running server.
// Start the server with ADMIN_PASSWORD=test-pass and fresh SETTINGS_FILE / ACCOUNTS_FILE.
import { io } from 'socket.io-client';
import { readFileSync } from 'node:fs';

const URL = process.env.E2E_URL ?? 'http://localhost:3103';
const LOG = process.env.SERVER_LOG;
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ' — ' + detail : ''}`); };
const api = async (path, { method = 'GET', body, token } = {}) => {
  const res = await fetch(`${URL}/api/admin${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, ...(await res.json()) };
};
const client = () => new Promise((res) => { const s = io(URL, { transports: ['websocket'], forceNew: true }); s.on('connect', () => res(s)); });
const call = (s, ev, p = {}) => new Promise((res) => s.timeout(4000).emit(ev, p, (err, r) => res(err ? { ok: false, error: 'timeout' } : r)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- Admin login and auth ---
check('admin API refuses requests without a token', (await api('/overview')).status === 401);
check('wrong password refused', (await api('/login', { method: 'POST', body: { password: 'nope' } })).status === 401);
const { token } = await api('/login', { method: 'POST', body: { password: 'test-pass' } });
check('right password gives a token', !!token);
check('forged token refused', (await api('/overview', { token: 'x'.repeat(43) })).status === 401);
const bad = await fetch(`${URL}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops' });
check('malformed JSON answered cleanly (no stack trace)', bad.status === 400 && !(await bad.text()).includes('at '));
const ov = await api('/overview', { token });
check('overview has settings, live numbers and accounts', ov.ok && ov.settings && ov.live && ov.accounts);
check('invalid settings rejected', (await api('/settings', { method: 'PUT', token, body: { freeMaxPlayers: 50 } })).status === 400);
check('non-https payment link rejected', (await api('/settings', { method: 'PUT', token, body: { paymentUrl: 'javascript:alert(1)' } })).status === 400);

// --- Settings take effect immediately ---
const saved = await api('/settings', { method: 'PUT', token, body: {
  requireAccount: true, freeGames: 2, freeMaxPlayers: 2, hardItemsPaidOnly: true, presenterPaidOnly: true,
  priceLabel: '١٩ ريال شهرياً', paymentUrl: 'https://pay.example.com/box', announcement: 'عرض العيد 🎉' } });
check('settings saved', saved.ok && saved.settings.freeGames === 2);
const host = await client();
const cfg = await call(host, 'app:config');
check('players see the new price, payment link and announcement', cfg.config.priceLabel === '١٩ ريال شهرياً' && cfg.config.announcement === 'عرض العيد 🎉' && cfg.config.freeGames === 2);

// Sign in (code from the server log)
await call(host, 'auth:request-code', { email: 'owner@example.com' });
await sleep(200);
const code = readFileSync(LOG, 'utf8').split('\n').filter((l) => l.includes('[login code] owner@example.com:')).at(-1).split(': ').at(-1).trim();
const { token: acc } = await call(host, 'auth:verify', { email: 'owner@example.com', code });
let st = null; host.on('state:update', (x) => (st = x));
const room = await call(host, 'room:create', { name: 'owner', avatar: '🦁', accountToken: acc });
check('signed-in owner creates a room', room.ok);
await sleep(100);
check('free room perks: 2 players, hard items and TV locked', st.perks.maxPlayers === 2 && st.perks.hardItemsLocked && st.perks.presenterLocked && !st.perks.paid);

const p2 = await client(); await call(p2, 'room:join', { code: room.code, name: 'p2', avatar: '🐼' });
const p3 = await client(); const third = await call(p3, 'room:join', { code: room.code, name: 'p3', avatar: '🐸' });
check('third player blocked in a free 2-player room', !third.ok && third.error.includes('2'));
const tv = await client();
const watchLocked = await call(tv, 'screen:watch', { code: room.code });
check('TV screen blocked for a free room', !watchLocked.ok && watchLocked.code === 'payment_required');
await call(host, 'game:start');
const hard = await call(host, 'item:hide', { itemId: 'anklet' });
check('hard item blocked for a free room', !hard.ok && hard.code === 'payment_required');
check('normal item allowed', (await call(host, 'item:hide', { itemId: 'cat' })).ok);

// --- Granting a subscription unlocks everything live ---
const g = await api('/accounts/grant', { method: 'POST', token, body: { email: 'owner@example.com', days: 30 } });
check('admin grants 30 days', g.ok && g.account.paid);
const watch = await call(tv, 'screen:watch', { code: room.code });
check('TV screen allowed once the owner is subscribed', watch.ok);
let screen = null; tv.on('screen:update', (x) => (screen = x));
check('hard item allowed once subscribed', (await call(p2, 'item:hide', { itemId: 'zipper' })).ok);
await sleep(200);
check('TV screen receives the game', screen && screen.phase === 'asking' && screen.you === '');
check('TV screen never receives hidden items', screen.players.every((p) => p.itemId === null) && !JSON.stringify(screen).includes('"zipper"') && !JSON.stringify(screen).includes('"cat"'));
check('players are told a screen is watching', st.perks.screens === 1);
const list = await api('/accounts?q=owner', { token });
check('accounts list shows the subscriber', list.accounts[0].email === 'owner@example.com' && list.accounts[0].paid);
const live = await api('/overview', { token });
check('live numbers count rooms, players and screens', live.live.rooms >= 1 && live.live.screens === 1 && live.live.gamesStarted >= 1);
check('revoke works', (await api('/accounts/revoke', { method: 'POST', token, body: { email: 'owner@example.com' } })).account.paid === false);

// --- Maintenance ---
await api('/settings', { method: 'PUT', token, body: { maintenance: true, requireAccount: false } });
const m = await call(await client(), 'room:create', { name: 'x', avatar: '🦁' });
check('maintenance blocks new rooms', !m.ok && m.error.includes('صيانة'));
await api('/settings', { method: 'PUT', token, body: { maintenance: false } });
check('logout ends the session', (await api('/logout', { method: 'POST', token })).ok && (await api('/overview', { token })).status === 401);

// --- Login brute force ---
let blocked = false;
for (let i = 0; i < 8; i++) if ((await api('/login', { method: 'POST', body: { password: 'guess' + i } })).status === 429) blocked = true;
check('repeated wrong passwords are blocked', blocked);

console.log(failures ? `${failures} FAILED` : 'admin probe passed');
process.exit(failures ? 1 : 0);
