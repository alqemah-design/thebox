// Connection to the game server (Cloudflare Worker + one Durable Object per room).
// Keeps the same small API the screens already use with Socket.IO:
//   socket.on / socket.off / socket.connected, and call(event, payload) → Promise<AckResult>.
// Room events travel over a native WebSocket to /ws?code=XXXX; account and payment events
// (which belong to no room) go over HTTP to /api/rpc/<event>.

export type AckResult<T = {}> = ({ ok: true } & T) | { ok: false; error: string; code?: string };

const TIMEOUT_MS = 8000;
const LOST = 'انقطع الاتصال، حاول مرة أخرى';
const PING_MS = 25_000;
/** Events that do not belong to a room. */
const HTTP_EVENTS = new Set(['app:config', 'auth:request-code', 'auth:verify', 'auth:logout', 'pay:checkout', 'pay:coupon', 'gift:redeem', 'contact:send']);
/** Events that open (or switch to) the room named in their payload. */
const ROOM_OPENERS = new Set(['room:join', 'room:rejoin', 'screen:watch']);

type Handler = (data?: any) => void;

class GameSocket {
  /** False only while a room connection has dropped and is reconnecting (shows the banner). */
  connected = true;
  private handlers = new Map<string, Set<Handler>>();
  private ws: WebSocket | null = null;
  private code: string | null = null;
  private opened: Promise<boolean> | null = null;
  private nextId = 1;
  private pending = new Map<number, (r: AckResult<any>) => void>();
  private retries = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  /** This tab holds a player seat in the current room (used to leave it when switching rooms). */
  seated = false;

  on(event: string, fn: Handler) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event)!.add(fn);
    return this;
  }

  off(event: string, fn: Handler) {
    this.handlers.get(event)?.delete(fn);
    return this;
  }

  private emit(event: string, data?: unknown) {
    this.handlers.get(event)?.forEach((fn) => {
      try {
        fn(data);
      } catch (err) {
        console.error(err);
      }
    });
  }

  /** Open (or reuse) the WebSocket of room `code`. Resolves true once it is open. */
  open(code: string): Promise<boolean> {
    code = code.trim().toUpperCase();
    if (this.code === code && this.ws && this.ws.readyState <= WebSocket.OPEN && this.opened) return this.opened;
    if (this.code && this.code !== code && this.seated && this.ws?.readyState === WebSocket.OPEN) {
      // Switching rooms: leave the old seat properly (as the old server did), before closing.
      this.ws.send(JSON.stringify({ id: this.nextId++, event: 'room:leave', payload: {} }));
    }
    this.close();
    this.code = code;
    this.retries = 0;
    return this.connect();
  }

  private connect(): Promise<boolean> {
    const code = this.code!;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws?code=${encodeURIComponent(code)}`);
    this.ws = ws;
    this.opened = new Promise((resolve) => {
      ws.onopen = () => {
        resolve(true);
        const wasReconnect = this.retries > 0 || !this.connected;
        this.retries = 0;
        clearInterval(this.pingTimer);
        // Keeps proxies from closing a quiet connection; answered by the edge without waking the room.
        this.pingTimer = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send('ping'), PING_MS);
        if (wasReconnect) {
          this.connected = true;
          this.emit('connect'); // the screens rejoin their room on this event
        }
      };
      ws.onerror = () => resolve(false);
    });
    ws.onmessage = (e) => {
      if (e.data === 'pong') return;
      let msg: { id?: number; reply?: AckResult<any>; event?: string; data?: unknown };
      try {
        msg = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (msg.id !== undefined && msg.reply) {
        this.pending.get(msg.id)?.(msg.reply);
        this.pending.delete(msg.id);
      } else if (msg.event) {
        if (msg.event === 'kicked') this.seated = false;
        this.emit(msg.event, msg.data);
      }
    };
    ws.onclose = (e) => {
      if (this.ws !== ws) return; // an old socket we replaced on purpose
      clearInterval(this.pingTimer);
      this.failPending();
      this.ws = null;
      this.opened = null;
      // 4004: the room does not exist; 1001: the room was closed. Nothing to reconnect to.
      if (e.code === 4004 || e.code === 1001 || !this.code) {
        this.code = null;
        this.seated = false;
        return;
      }
      if (this.connected) {
        this.connected = false;
        this.emit('disconnect');
      }
      const delay = Math.min(10_000, 500 * 2 ** this.retries++);
      clearTimeout(this.retryTimer);
      this.retryTimer = setTimeout(() => this.code && this.connect(), delay);
    };
    return this.opened;
  }

  /** Close on purpose (leaving a room): no reconnect. */
  close() {
    clearTimeout(this.retryTimer);
    clearInterval(this.pingTimer);
    const ws = this.ws;
    this.ws = null;
    this.opened = null;
    this.code = null;
    this.seated = false;
    this.failPending();
    if (ws && ws.readyState <= WebSocket.OPEN) ws.close(1000, 'bye');
    if (!this.connected) {
      this.connected = true;
      this.emit('connect');
    }
  }

  private failPending() {
    this.pending.forEach((resolve) => resolve({ ok: false, error: LOST }));
    this.pending.clear();
  }

  /** Send an event on the current room socket and wait for its reply (8 s at most). */
  async send<T>(event: string, payload: unknown): Promise<AckResult<T>> {
    if (!this.ws || !this.opened) return { ok: false, error: 'لست داخل روم' };
    const timeout = new Promise<AckResult<T>>((r) => setTimeout(() => r({ ok: false, error: LOST }), TIMEOUT_MS));
    const ready = await Promise.race([this.opened, timeout.then(() => false)]);
    if (!ready || !this.ws || this.ws.readyState !== WebSocket.OPEN) return { ok: false, error: LOST };
    const id = this.nextId++;
    const ws = this.ws;
    const reply = new Promise<AckResult<T>>((resolve) => {
      this.pending.set(id, resolve as (r: AckResult<any>) => void);
      ws.send(JSON.stringify({ id, event, payload }));
    });
    const r = await Promise.race([reply, timeout]);
    this.pending.delete(id);
    return r;
  }
}

export const socket = new GameSocket();

async function http<T>(path: string, body: unknown): Promise<AckResult<T>> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
      signal: ctrl.signal,
    });
    return (await res.json()) as AckResult<T>;
  } catch {
    return { ok: false, error: LOST };
  } finally {
    clearTimeout(timer);
  }
}

/** Send an event and wait for the server's reply. Same contract as before: {ok:true,...} | {ok:false,error}. */
export async function call<T = {}>(event: string, body: object = {}): Promise<AckResult<T>> {
  const payload = body as Record<string, unknown>;
  if (HTTP_EVENTS.has(event)) return http<T>(`/api/rpc/${event}`, payload);

  if (event === 'room:create') {
    // 1) the Worker checks limits/account and reserves a code, 2) open that room, 3) take the host seat.
    const made = await http<{ code: string }>('/api/rooms', { accountToken: payload.accountToken });
    if (!made.ok) return made as AckResult<T>;
    if (!(await socket.open(made.code))) return { ok: false, error: LOST };
    const res = await socket.send<T>('room:create', payload);
    if (res.ok) socket.seated = true;
    return res;
  }

  if (ROOM_OPENERS.has(event)) {
    const code = String(payload.code ?? '').trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(code)) return { ok: false, error: 'الروم غير موجود، تأكد من الكود' };
    if (!(await socket.open(code))) return { ok: false, error: LOST };
    const res = await socket.send<T>(event, payload);
    if (res.ok && event !== 'screen:watch') socket.seated = true;
    return res;
  }

  const res = await socket.send<T>(event, payload);
  if (event === 'room:leave' && res.ok) socket.close();
  return res;
}

const SESSION_KEY = 'alsundooq:session';

export interface Session {
  code: string;
  token: string;
}

export function saveSession(s: Session | null) {
  try {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* storage unavailable: reconnect just won't survive reloads */
  }
}

export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

/**
 * Give up the seat in a room this device was in, without switching to it: used when the app is opened
 * from an invite to another room. Uses its own short-lived connection, so the screens never see the
 * old room. Best effort: if it fails, the old room frees the seat by itself after a minute offline.
 */
export function leaveRoomQuietly(s: Session): void {
  try {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws?code=${encodeURIComponent(s.code)}`);
    const done = () => {
      try { ws.close(); } catch { /* already closed */ }
    };
    const timer = setTimeout(done, TIMEOUT_MS);
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, event: 'room:rejoin', payload: s }));
    ws.onmessage = (e) => {
      let msg: { id?: number; reply?: AckResult };
      try { msg = JSON.parse(String(e.data)); } catch { return; }
      if (msg.id === 1 && msg.reply) {
        if (msg.reply.ok) ws.send(JSON.stringify({ id: 2, event: 'room:leave', payload: {} }));
        else { clearTimeout(timer); done(); }
      } else if (msg.id === 2) {
        clearTimeout(timer);
        done();
      }
    };
    ws.onerror = done;
  } catch {
    /* no WebSocket: nothing to do */
  }
}
