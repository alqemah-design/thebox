// A player who drops out of the lobby frees their seat after about a minute.
import { Client } from './wsclient.mjs';
const URL = process.env.E2E_URL ?? 'http://localhost:8787';
const client = async () => new Client();
const call = (s, ev, p = {}) => s.call(ev, p);
const host = await client(); let st = null; host.on('state:update', (x) => (st = x));
const { code } = await call(host, 'room:create', { name: 'h', avatar: '🦁' });
const b = await client(); await call(b, 'room:join', { code, name: 'b', avatar: '🐼' });
b.close();
await new Promise((r) => setTimeout(r, 1000));
console.log(st.players.length === 2 && !st.players[1].connected ? 'ok   offline player still listed right after dropping' : 'BUG  dropped too early');
await new Promise((r) => setTimeout(r, 61000));
console.log(st.players.length === 1 ? 'ok   seat freed after a minute offline' : 'BUG  offline player still in the lobby');
process.exit(0);
