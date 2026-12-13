// Admin password: either the ADMIN_PASSWORD secret (set in Cloudflare, always wins and doubles as a
// recovery path) or the password chosen in the /setup wizard, stored as a PBKDF2 hash in D1.
import { sha256Hex } from './stores';
import { countLabel } from '../shared/countLabel';

const ITERATIONS = 100_000; // the most Workers' Web Crypto allows for PBKDF2
export const MIN_PASSWORD = 10;

export type AuthMode = 'secret' | 'database' | 'none';

const hex = (buf: ArrayBuffer | Uint8Array) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (s: string) => new Uint8Array((s.match(/../g) ?? []).map((h) => parseInt(h, 16)));

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}

/** Compare two strings in constant time (after hashing both, so lengths do not leak). */
export async function same(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([sha256Hex(a), sha256Hex(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

export class AuthError extends Error {}

export function checkNewPassword(pw: string) {
  if (Array.from(pw).length < MIN_PASSWORD) throw new AuthError(`كلمة المرور: ${countLabel(MIN_PASSWORD, 'حرف')} على الأقل`);
  if (pw.length > 200) throw new AuthError('كلمة المرور طويلة جداً');
}

export class AdminAuth {
  constructor(private db: D1Database, private secret: string) {}

  async mode(): Promise<AuthMode> {
    if (this.secret) return 'secret';
    return (await this.row()) ? 'database' : 'none';
  }

  private row() {
    return this.db.prepare('SELECT hash, salt, iterations FROM admin_auth WHERE id = 1').first<{ hash: string; salt: string; iterations: number }>();
  }

  async verify(password: string): Promise<boolean> {
    if (this.secret) return same(password, this.secret);
    const row = await this.row();
    if (!row) return false;
    return same(await pbkdf2(password, unhex(row.salt), row.iterations), row.hash);
  }

  /** First-time set-up only: returns false if a password already exists (someone was first). */
  async install(password: string): Promise<boolean> {
    checkNewPassword(password);
    if (this.secret) return false;
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const res = await this.db
      .prepare('INSERT OR IGNORE INTO admin_auth (id, hash, salt, iterations, created_at) VALUES (1, ?, ?, ?, ?)')
      .bind(await pbkdf2(password, salt, ITERATIONS), hex(salt), ITERATIONS, Date.now())
      .run();
    return res.meta.changes === 1;
  }

  /** Change the wizard password from the panel (not possible when the Cloudflare secret is used). */
  async change(current: string, next: string): Promise<void> {
    if (this.secret) throw new AuthError('كلمة المرور مضبوطة كسرّ في Cloudflare (ADMIN_PASSWORD)، غيّرها من هناك');
    if (!(await this.verify(current))) throw new AuthError('كلمة المرور الحالية غير صحيحة');
    checkNewPassword(next);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    await this.db
      .prepare('UPDATE admin_auth SET hash = ?, salt = ?, iterations = ? WHERE id = 1')
      .bind(await pbkdf2(next, salt, ITERATIONS), hex(salt), ITERATIONS)
      .run();
    // Sign out every other admin session.
    await this.db.prepare('DELETE FROM admin_sessions').run();
  }
}
