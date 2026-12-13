// Drives the Worker with raw clients to check edge cases and abuse. Prints one line per check.
// Run against `wrangler dev` started with --var ROOMS_PER_IP:40 (the flood check expects that limit).
import http from 'node:http';
import { Client, post, sleep, URL_BASE } from './wsclient.mjs';

let failures = 0;
const out = (name, bad, detail) => {
  if (bad) failures++;
  console.log(`${bad ? 'BUG ' : 'ok  '} ${name}${bad && detail ? ' — ' + detail : ''}`);
};
const track = (c) => { c.st = null; c.on('state:update', (s) => (c.st = s)); return c; };

async function room(n) {
  const host = track(new Client());
  const { code } = await host.call('room:create', { name: 'host', avatar: '🦁' });
  const others = [];
  for (let i = 1; i < n; i++) {
    const c = track(new Client());
    await c.call('room:join', { code, name: `p${i}`, avatar: '🐼' });
    others.push(c);
  }
  return { code, host, others, all: [host, ...others] };
}
async function started(n, items = ['cat', 'car', 'spoon', 'pen', 'dog', 'cup', 'key', 'bed']) {
  const r = await room(n);
  await r.host.call('game:start');
  for (let i = 0; i < n; i++) {
    await r.all[i].call('item:hide', { itemId: items[i] });
    await r.all[i].call('card:draw'); // power cards are on by default
  }
  await sleep(2800); // the round starts 2.5 s after the last card is drawn
  return r;
}

// 1. Host leaves mid-game: host role passes on
{
  const r = await started(3);
  await r.host.call('room:leave');
  await sleep(150);
  const st = r.others[0].st;
  out('host leaves mid-game: host role passes on', !st.players.some((p) => p.id === st.hostId && p.connected && !p.left), 'hostId points at a player who left');
}
// 2. Leaver does not keep the turn
{
  const r = await started(3);
  await r.host.call('room:leave');
  await sleep(150);
  const st = r.others[0].st;
  out('leaver does not keep the turn', st.players[st.turnIndex].name === 'host', 'turn stayed with the player who left');
}
// 3. Switching rooms does not leave a connected ghost behind
{
  const a = await room(2);
  const hopper = track(new Client());
  await hopper.call('room:join', { code: a.code, name: 'hopper', avatar: '🦁' });
  await hopper.call('room:create', { name: 'hopper', avatar: '🦁' }); // opens another room, closes the old socket
  await sleep(300);
  const p = a.host.st.players.find((x) => x.name === 'hopper');
  out('switching rooms leaves no connected ghost', p && p.connected, 'old room still shows the player as connected');
}
// 4. Names and avatars are cleaned
{
  const r = await room(1);
  const c = track(new Client());
  await c.call('room:join', { code: r.code, name: 'host', avatar: '🐼' });
  const d = track(new Client());
  await d.call('room:join', { code: r.code, name: '‮evil\u0000', avatar: '<script>' });
  await sleep(150);
  const names = r.host.st.players.map((p) => p.name);
  out('duplicate names made unique', names.filter((n) => n === 'host').length > 1, JSON.stringify(names));
  const p = r.host.st.players.at(-1);
  out('control/bidi chars stripped, unknown avatar replaced', /[‮\u0000]/.test(p.name) || p.avatar === '<script>', JSON.stringify([p.name, p.avatar]));
}
// 5. Oversized message closes the socket
{
  const r = await room(1);
  r.host.raw(JSON.stringify({ id: 1, event: 'question:match', payload: { text: 'x'.repeat(100_000) } }));
  await sleep(400);
  out('oversized message is refused (socket closed)', r.host.connected, `connected=${r.host.connected}`);
}
// 6. Reaction spam is limited
{
  const r = await room(2);
  let got = 0;
  r.others[0].on('reaction', () => got++);
  for (let i = 0; i < 50; i++) r.host.send('reaction', { emoji: '😂' });
  await sleep(800);
  out('reaction spam limited', got > 5, `${got} reactions delivered`);
}
// 7. An offline player's turn is cut short (alarm), and the turn really moves on
{
  const r = await started(3);
  r.host.close();
  await sleep(400);
  const wait = Math.round((r.others[0].st.deadline - Date.now()) / 1000);
  out('offline player\'s turn shortened to ~8s', wait > 10, `${wait}s left`);
  await sleep(9500);
  const st = r.others[0].st;
  out('alarm fires and the turn moves on', st.players[st.turnIndex].name === 'host', `turn ${st.turnNumber}, current ${st.players[st.turnIndex].name}`);
}
// 8. Offline lobby players are not dealt in
{
  const r = await room(3);
  r.others[1].close();
  await sleep(300);
  await r.host.call('game:start');
  await sleep(150);
  out('offline lobby player is not dealt in', r.host.st.players.some((p) => !p.connected), `${r.host.st.players.length} players`);
}
// 9. Turn limit scales with players
{
  const r = await started(8);
  const st = r.host.st;
  out('turn cap scales (8 players → 48)', st.maxTurns !== 48, `${st.maxTurns}`);
}
// 10. Unknown room, junk frames, unknown events
{
  const c = new Client();
  const res = await c.call('room:join', { code: 'ZZZZ', name: 'x', avatar: '🦁' });
  out('unknown room → same Arabic message', res.error !== 'الغرفة غير موجودة، تأكد من الكود', JSON.stringify(res));
  const r = await room(1);
  r.host.raw('{not json');
  const u = await r.host.send('no:such-event');
  out('junk frames ignored; unknown events answered', u.error !== 'طلب غير معروف' || !r.host.connected, JSON.stringify(u));
  const before = await r.host.send('player:ready', { ready: true });
  out('room still works after junk', !before.ok && !before.error, JSON.stringify(before));
}
// 11. Sockets from another website are refused
{
  const status = await new Promise((resolve) => {
    const u = new URL(URL_BASE);
    const req = http.request({ host: u.hostname, port: u.port, path: '/ws?code=ABCD', headers: {
      Connection: 'Upgrade', Upgrade: 'websocket', Origin: 'https://evil.example',
      'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==' } });
    req.on('response', (res) => resolve(res.statusCode));
    req.on('upgrade', () => resolve(101));
    req.on('error', () => resolve(0));
    req.end();
  });
  out('socket from another site refused', status !== 403, `status ${status}`);
}
// 12. Room creation flood is limited per IP (last: uses up this IP's allowance)
{
  let made = 0;
  for (let i = 0; i < 60; i++) if ((await post('/api/rooms', {})).ok) made++;
  out('room creation limited per IP', made >= 60, `${made}/60 rooms created`);
}

console.log(failures ? `${failures} BUG(S)` : 'audit probe passed');
process.exit(failures ? 1 : 0);
