import { io } from 'socket.io-client';

export const socket = io({ autoConnect: true });

export type AckResult<T = {}> = ({ ok: true } & T) | { ok: false; error: string; code?: string };

/** Emit an event and wait for the server's reply. */
export function call<T = {}>(event: string, payload: unknown = {}): Promise<AckResult<T>> {
  return new Promise((resolve) => {
    socket.timeout(8000).emit(event, payload, (err: unknown, res: AckResult<T>) => {
      resolve(err ? { ok: false, error: 'انقطع الاتصال، حاول مرة أخرى' } : res);
    });
  });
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
