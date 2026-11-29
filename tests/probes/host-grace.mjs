// The host loses connection mid-game: after the grace period someone else becomes host.
import { Client } from './wsclient.mjs';
const URL = process.env.E2E_URL ?? 'http://localhost:8787';
const client = async () => new Client();
const call = (s, ev, p = {}) => s.call(ev, p);
const host = await client(); const b = await client(); let st = null; b.on('state:update', (x) => (st = x));
const { code } = await call(host, 'room:create', { name: 'h', avatar: '🦁' });
await call(b, 'room:join', { code, name: 'b', avatar: '🐼' });
await call(host, 'game:start');
await call(host, 'item:hide', { itemId: 'cat' }); await call(b, 'item:hide', { itemId: 'car' });
await call(host, 'card:draw'); await call(b, 'card:draw'); // power cards are on by default
const hostId = st.hostId; host.close();
await new Promise((r) => setTimeout(r, 2000));
console.log(st.hostId === hostId ? 'ok   host keeps the role during a short drop (2s)' : 'BUG  host role moved too early');
await new Promise((r) => setTimeout(r, 20000));
console.log(st.hostId !== hostId ? 'ok   host role passed on after 20s offline' : 'BUG  host role never passed on');
process.exit(0);
