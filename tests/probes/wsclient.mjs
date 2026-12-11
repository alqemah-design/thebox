// Minimal Node client for the Worker protocol, used by the probe scripts.
// Mirrors client/src/socket.ts: POST /api/rooms to create, then one WebSocket per room.
export const URL_BASE = process.env.E2E_URL ?? 'http://localhost:8787';

const HTTP_EVENTS = new Set(['app:config', 'auth:request-code', 'auth:verify', 'auth:logout', 'pay:checkout']);

export async function post(path, body = {}) {
  const res = await fetch(URL_BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return res.json();
}

/** One player's connection (one WebSocket to one room at a time). */
export class Client {
  constructor() {
    this.ws = null;
    this.code = null;
    this.nextId = 1;
    this.pending = new Map();
    this.handlers = new Map();
    this.connected = false;
  }

  on(event, fn) {
    (this.handlers.get(event) ?? this.handlers.set(event, []).get(event)).push(fn);
  }

  open(code) {
    if (this.ws && this.code === code) return this.ready;
    this.ws?.close();
    this.code = code;
    const ws = new WebSocket(`${URL_BASE.replace(/^http/, 'ws')}/ws?code=${code}`);
    this.ws = ws;
    this.ready = new Promise((resolve) => {
      ws.onopen = () => { this.connected = true; resolve(true); };
      ws.onerror = () => resolve(false);
    });
    ws.onmessage = (e) => {
      if (e.data === 'pong') return;
      const msg = JSON.parse(e.data);
      if (msg.id !== undefined) {
        this.pending.get(msg.id)?.(msg.reply);
        this.pending.delete(msg.id);
      } else (this.handlers.get(msg.event) ?? []).forEach((fn) => fn(msg.data));
    };
    ws.onclose = () => {
      this.connected = false;
      this.pending.forEach((r) => r({ ok: false, error: 'closed' }));
      this.pending.clear();
    };
    return this.ready;
  }

  async send(event, payload = {}, timeoutMs = 4000) {
    if (!this.ws || !(await this.ready) || this.ws.readyState !== 1) return { ok: false, error: 'not connected' };
    const id = this.nextId++;
    return new Promise((resolve) => {
      const t = setTimeout(() => { this.pending.delete(id); resolve({ ok: false, error: 'timeout' }); }, timeoutMs);
      this.pending.set(id, (r) => { clearTimeout(t); resolve(r); });
      this.ws.send(JSON.stringify({ id, event, payload }));
    });
  }

  /** Raw frame, for abuse tests. */
  raw(data) {
    this.ws.send(data);
  }

  async call(event, payload = {}) {
    // Guessing or passing waits for the reading pause after the answers (5 s by default).
    if (['guess:skip', 'guess:submit', 'free:guess'].includes(event)) {
      for (let tries = 0; ; tries++) {
        const r = await this.send(event, payload);
        if (r.ok || tries >= 120 || !String(r.error).includes('يقرأ الجميع الإجابات')) return r;
        await new Promise((ok) => setTimeout(ok, 250));
      }
    }
    if (HTTP_EVENTS.has(event)) return post(`/api/rpc/${event}`, payload);
    if (event === 'room:create') {
      const made = await post('/api/rooms', { accountToken: payload.accountToken });
      if (!made.ok) return made;
      await this.open(made.code);
      return this.send('room:create', payload);
    }
    if (['room:join', 'room:rejoin', 'screen:watch'].includes(event)) {
      await this.open(String(payload.code).toUpperCase());
    }
    return this.send(event, payload);
  }

  close() {
    this.ws?.close();
  }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
