// Drives the server with raw socket clients to check edge cases and abuse. Prints one line per check.
import { io } from 'socket.io-client';

const URL = process.env.E2E_URL ?? 'http://localhost:3101';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const client = () => new Promise((res) => { const s = io(URL, { transports: ['websocket'], forceNew: true }); s.on('connect', () => res(s)); });
const call = (s, ev, p = {}) => new Promise((res) => s.timeout(4000).emit(ev, p, (err, r) => res(err ? { ok: false, error: 'timeout' } : r)));
const lastState = (s) => { s._st = null; s.on('state:update', (st) => (s._st = st)); return s; };
const out = (name, bad, detail) => console.log(`${bad ? 'BUG ' : 'ok  '} ${name}${bad && detail ? ' — ' + detail : ''}`);

async function room(n) {
  const host = lastState(await client());
  const { code } = await call(host, 'room:create', { name: 'host', avatar: '🦁' });
  const others = [];
  for (let i = 1; i < n; i++) { const c = lastState(await client()); await call(c, 'room:join', { code, name: `p${i}`, avatar: '🐼' }); others.push(c); }
  return { code, host, others, all: [host, ...others] };
}
async function started(n, items = ['cat', 'car', 'spoon', 'pen']) {
  const r = await room(n);
  await call(r.host, 'game:start');
  for (let i = 0; i < n; i++) await call(r.all[i], 'item:hide', { itemId: items[i] });
  await sleep(100);
  return r;
}

// 1. Host leaves mid-game: can anyone still start a new round at the end?
{
  const r = await started(3);
  await call(r.host, 'room:leave');
  await sleep(100);
  const st = r.others[0]._st;
  const hostGone = !st.players.some((p) => p.id === st.hostId && p.connected);
  out('host leaves mid-game: host role passes on', hostGone, `hostId still points at a player who left`);
}
// 2. Player leaves mid-game: does the game keep giving them turns?
{
  const r = await started(3);
  await call(r.host, 'room:leave'); // host is current player
  await sleep(100);
  const st = r.others[0]._st;
  const cur = st.players[st.turnIndex];
  out('leaver still holds the turn', cur.name === 'host', `turn stays with the player who left (${cur.name}) until the 45s timer`);
}
// 3. Room creation flood
{
  const s = await client(); let made = 0;
  for (let i = 0; i < 200; i++) if ((await call(s, 'room:create', { name: 'x', avatar: '🦁' })).ok) made++;
  out('one connection can create unlimited rooms', made >= 200, `${made}/200 rooms created by one connection`);
  s.close();
}
// 4. One socket in many rooms: old player is never marked offline
{
  const a = await room(2);
  const s = lastState(await client());
  await call(s, 'room:join', { code: a.code, name: 'hopper', avatar: '🦁' });
  await call(s, 'room:create', { name: 'hopper', avatar: '🦁' });
  await sleep(100);
  const st = a.host._st; const hopper = st.players.find((p) => p.name === 'hopper');
  out('switching rooms leaves a ghost player behind', hopper && hopper.connected, 'old room still shows the player as connected');
}
// 5. Duplicate names and bidi/control characters in names
{
  const r = await room(1);
  const c = lastState(await client());
  await call(c, 'room:join', { code: r.code, name: 'host', avatar: '🐼' });
  const d = lastState(await client());
  await call(d, 'room:join', { code: r.code, name: '‮evil\u0000', avatar: '<script>' });
  await sleep(100);
  const names = r.host._st.players.map((p) => p.name);
  out('duplicate names allowed', names.filter((n) => n === 'host').length > 1, JSON.stringify(names));
  const p = r.host._st.players.at(-1);
  out('control/bidi chars and arbitrary avatar accepted', /[‮\u0000]/.test(p.name) || p.avatar === '<script>', JSON.stringify([p.name, p.avatar]));
}
// 6. Oversized payload
{
  const s = await client();
  const res = await call(s, 'question:match', { text: 'x'.repeat(900_000) });
  out('accepts ~1MB messages', res.error !== 'timeout' || s.connected, `connected=${s.connected}`);
  s.close();
}
// 7. Reaction spam is broadcast to everyone
{
  const r = await room(2); let got = 0; r.others[0].on('reaction', () => got++);
  for (let i = 0; i < 100; i++) r.host.emit('reaction', { emoji: '😂' });
  await sleep(500);
  out('reaction spam not limited', got >= 100, `${got} reactions delivered`);
}
// 8. Disconnected current player: how long does everyone wait?
{
  const r = await started(3);
  const before = r.others[0]._st.deadline;
  r.host.close();
  await sleep(300);
  const st = r.others[0]._st;
  const wait = Math.round((st.deadline - Date.now()) / 1000);
  out('turn of an offline player waits the full timer', wait > 30, `${wait}s left on an offline player's turn`);
}
// 9. Offline players in the lobby still get dealt into the game
{
  const r = await room(3);
  r.others[1].close();
  await sleep(200);
  await call(r.host, 'game:start');
  await sleep(100);
  const st = r.host._st;
  out('offline lobby player is dealt into the game', st.players.some((p) => !p.connected), `${st.players.length} players incl. offline`);
}
// 10. Turn limit with 8 players
{
  const r = await started(8, ['cat', 'car', 'spoon', 'pen', 'dog', 'cup', 'key', 'bed']);
  const st = r.host._st;
  const turnsEach = st.maxTurns / st.players.length;
  out('turn cap too short for 8 players', turnsEach < 4, `${st.maxTurns} turns = ${turnsEach} per player before a forced draw`);
}
process.exit(0);
