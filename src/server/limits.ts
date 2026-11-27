// Simple in-memory rate limits so one client cannot flood the server or other players.

/** Fixed-window counter: allows `max` hits per `windowMs` for each key. */
export class RateLimiter {
  private hits = new Map<string, { count: number; reset: number }>();

  constructor(private max: number, private windowMs: number, private now: () => number = Date.now) {}

  /** Records a hit; returns false when the key is over its limit. */
  take(key: string): boolean {
    const t = this.now();
    const entry = this.hits.get(key);
    if (!entry || entry.reset <= t) {
      this.hits.set(key, { count: 1, reset: t + this.windowMs });
      return true;
    }
    entry.count++;
    return entry.count <= this.max;
  }

  /** Forget expired keys (call now and then so the map does not grow forever). */
  sweep() {
    const t = this.now();
    for (const [k, v] of this.hits) if (v.reset <= t) this.hits.delete(k);
  }
}

/** Limits per event, per connection. Anything not listed falls under "default". */
export const EVENT_LIMITS: Record<string, [max: number, windowMs: number]> = {
  default: [40, 10_000],
  'room:create': [5, 60_000],
  'room:join': [10, 60_000],
  'room:rejoin': [20, 60_000],
  'question:match': [20, 10_000],
  reaction: [5, 5_000],
  'auth:request-code': [3, 60_000],
  'auth:verify': [10, 60_000],
  'pay:checkout': [5, 60_000],
};

/** Rooms one IP address may create in ten minutes, and rooms the server holds at most. */
export const ROOMS_PER_IP = Number(process.env.ROOMS_PER_IP ?? 20);
export const ROOMS_PER_IP_WINDOW_MS = 10 * 60_000;
export const MAX_ROOMS = 2000;
/** Largest message a client may send (bytes). Real messages are well under 1 KB. */
export const MAX_MESSAGE_BYTES = 16_000;
