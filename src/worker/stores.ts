// D1-backed stores for the Cloudflare Worker. Same behaviour as the Node file stores
// (src/server/accounts.ts, settings.ts, payments/fileStore.ts), but shared by every instance.
import {
  AccountError,
  CODE_RESEND_MS,
  CODE_TTL_MS,
  MAX_CODE_ATTEMPTS,
  normalizeEmail,
  type AccountView,
} from '../server/accountsCore';
import type { Order, OrderRepo } from '../server/payments/service';
import { envDefaults, validate, type Settings } from '../server/settingsCore';

/** sha256 as hex, from the Web Crypto API. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** URL-safe random token (base64url, `bytes` random bytes). */
export function randomToken(bytes: number): string {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Uniform random integer in [0, max) without modulo bias. */
export function randomInt(max: number): number {
  const limit = Math.floor(0x100000000 / max) * max;
  const a = new Uint32Array(1);
  do crypto.getRandomValues(a);
  while (a[0] >= limit);
  return a[0] % max;
}

/* ---------------- Settings ---------------- */

const SETTINGS_CACHE_MS = 3_000;

export class D1Settings {
  private cache: { value: Settings; at: number } | null = null;

  constructor(private db: D1Database, private env: Record<string, string | undefined>) {}

  async get(): Promise<Settings> {
    if (this.cache && Date.now() - this.cache.at < SETTINGS_CACHE_MS) return this.cache.value;
    const row = await this.db.prepare('SELECT json FROM settings WHERE id = 1').first<{ json: string }>();
    const defaults = envDefaults(this.env);
    let value = defaults;
    if (row) {
      try {
        value = validate(JSON.parse(row.json), defaults);
      } catch {
        /* corrupt row: fall back to defaults */
      }
    }
    this.cache = { value, at: Date.now() };
    return value;
  }

  async update(patch: Record<string, unknown>): Promise<Settings> {
    const next = validate(patch, await this.get());
    await this.db
      .prepare('INSERT INTO settings (id, json, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at')
      .bind(JSON.stringify(next), Date.now())
      .run();
    this.cache = { value: next, at: Date.now() };
    return next;
  }
}

/* ---------------- Rate limits ---------------- */

export class D1RateLimit {
  constructor(private db: D1Database) {}

  /** Fixed window: true while `key` has been hit at most `max` times in the current window. */
  async take(key: string, max: number, windowMs: number): Promise<boolean> {
    const now = Date.now();
    const row = await this.db
      .prepare(
        `INSERT INTO rate_limits (key, count, reset) VALUES (?1, 1, ?2 + ?3)
         ON CONFLICT(key) DO UPDATE SET
           count = CASE WHEN reset <= ?2 THEN 1 ELSE count + 1 END,
           reset = CASE WHEN reset <= ?2 THEN ?2 + ?3 ELSE reset END
         RETURNING count`,
      )
      .bind(key, now, windowMs)
      .first<{ count: number }>();
    return (row?.count ?? 1) <= max;
  }

  /** Forget expired windows. */
  async sweep() {
    await this.db.prepare('DELETE FROM rate_limits WHERE reset <= ?').bind(Date.now()).run();
  }
}

/* ---------------- Accounts ---------------- */

interface AccountRow {
  email: string;
  created_at: number;
  games_started: number;
  paid_until: number | null;
}

export class D1Accounts {
  constructor(private db: D1Database, private freeGames: () => Promise<number>, private now: () => number = Date.now) {}

  private async row(email: string): Promise<AccountRow | null> {
    return this.db.prepare('SELECT * FROM accounts WHERE email = ?').bind(email).first<AccountRow>();
  }

  private async toView(a: AccountRow): Promise<AccountView> {
    const paid = !!a.paid_until && a.paid_until > this.now();
    return { email: a.email, gamesStarted: a.games_started, freeLeft: Math.max(0, (await this.freeGames()) - a.games_started), paid };
  }

  /** When paid access ends (epoch ms), or null. */
  async paidUntil(email: string): Promise<number | null> {
    const a = await this.row(email);
    return a?.paid_until && a.paid_until > this.now() ? a.paid_until : null;
  }

  async view(email: string): Promise<AccountView> {
    const a = await this.row(email);
    if (!a) throw new AccountError('لا يوجد حساب بهذا البريد');
    return this.toView(a);
  }

  /** Make a 6-digit code for this email. Returns the code so the caller can send it. */
  async requestCode(rawEmail: string): Promise<{ email: string; code: string }> {
    const email = normalizeEmail(rawEmail);
    const prev = await this.db.prepare('SELECT sent_at FROM login_codes WHERE email = ?').bind(email).first<{ sent_at: number }>();
    if (prev && this.now() - prev.sent_at < CODE_RESEND_MS) throw new AccountError('انتظر قليلاً قبل طلب رمز جديد');
    const code = String(randomInt(1_000_000)).padStart(6, '0');
    await this.db
      .prepare(
        `INSERT INTO login_codes (email, code_hash, expires, sent_at, attempts) VALUES (?, ?, ?, ?, 0)
         ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, expires = excluded.expires, sent_at = excluded.sent_at, attempts = 0`,
      )
      .bind(email, await sha256Hex(code), this.now() + CODE_TTL_MS, this.now())
      .run();
    return { email, code };
  }

  /** Check the code; on success returns a session token for the browser to keep. */
  async verifyCode(rawEmail: string, code: string): Promise<{ token: string; account: AccountView }> {
    const email = normalizeEmail(rawEmail);
    const pending = await this.db.prepare('SELECT * FROM login_codes WHERE email = ?').bind(email).first<{ code_hash: string; expires: number; attempts: number }>();
    if (!pending || pending.expires < this.now()) throw new AccountError('انتهت صلاحية الرمز، اطلب رمزاً جديداً');
    if (pending.attempts >= MAX_CODE_ATTEMPTS) throw new AccountError('محاولات كثيرة، اطلب رمزاً جديداً');
    await this.db.prepare('UPDATE login_codes SET attempts = attempts + 1 WHERE email = ?').bind(email).run();
    if ((await sha256Hex(String(code ?? '').trim())) !== pending.code_hash) throw new AccountError('الرمز غير صحيح');

    const token = randomToken(32);
    await this.db.batch([
      this.db.prepare('DELETE FROM login_codes WHERE email = ?').bind(email),
      this.db.prepare('INSERT OR IGNORE INTO accounts (email, created_at, games_started, paid_until) VALUES (?, ?, 0, NULL)').bind(email, this.now()),
      this.db.prepare('INSERT INTO sessions (token_hash, email, created_at) VALUES (?, ?, ?)').bind(await sha256Hex(token), email, this.now()),
    ]);
    return { token, account: await this.view(email) };
  }

  /**
   * Sign in without an emailed code: only for the App Review account the owner set (REVIEW_LOGIN),
   * whose fixed code the caller has already checked.
   */
  async signInReviewer(rawEmail: string): Promise<{ token: string; account: AccountView }> {
    const email = normalizeEmail(rawEmail);
    const token = randomToken(32);
    await this.db.batch([
      this.db.prepare('INSERT OR IGNORE INTO accounts (email, created_at, games_started, paid_until) VALUES (?, ?, 0, NULL)').bind(email, this.now()),
      this.db.prepare('INSERT INTO sessions (token_hash, email, created_at) VALUES (?, ?, ?)').bind(await sha256Hex(token), email, this.now()),
    ]);
    return { token, account: await this.view(email) };
  }

  /** The account for a session token, or null. */
  async fromToken(token: string | undefined | null): Promise<AccountView | null> {
    if (!token) return null;
    const row = await this.db
      .prepare('SELECT a.* FROM sessions s JOIN accounts a ON a.email = s.email WHERE s.token_hash = ?')
      .bind(await sha256Hex(String(token)))
      .first<AccountRow>();
    return row ? this.toView(row) : null;
  }

  async logout(token: string) {
    await this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(String(token))).run();
  }

  async isPaid(email: string | undefined): Promise<boolean> {
    if (!email) return false;
    const a = await this.row(email);
    return !!a?.paid_until && a.paid_until > this.now();
  }

  /** Throws payment_required if this account has no free games left and has not paid. */
  async assertCanPlay(email: string) {
    const v = await this.view(email);
    if (!v.paid && v.freeLeft <= 0) {
      throw new AccountError(`انتهت ألعابك المجانية (${await this.freeGames()}). اشترك لتكمل اللعب`, 'payment_required');
    }
  }

  /** Count one started game against the account (atomic: two rooms cannot both use the last free game). */
  async recordGame(email: string) {
    const free = await this.freeGames();
    const res = await this.db
      .prepare('UPDATE accounts SET games_started = games_started + 1 WHERE email = ? AND ((paid_until IS NOT NULL AND paid_until > ?) OR games_started < ?)')
      .bind(email, this.now(), free)
      .run();
    if (!res.meta.changes) throw new AccountError(`انتهت ألعابك المجانية (${free}). اشترك لتكمل اللعب`, 'payment_required');
  }

  async grantPaid(rawEmail: string, days: number): Promise<AccountView> {
    const email = normalizeEmail(rawEmail);
    await this.db.prepare('INSERT OR IGNORE INTO accounts (email, created_at, games_started, paid_until) VALUES (?, ?, 0, NULL)').bind(email, this.now()).run();
    const a = (await this.row(email))!;
    const from = Math.max(this.now(), a.paid_until ?? 0);
    await this.db.prepare('UPDATE accounts SET paid_until = ? WHERE email = ?').bind(from + days * 24 * 60 * 60 * 1000, email).run();
    return this.view(email);
  }

  /** A refund: take back `days` of access (the rest stays, e.g. a later plan bought on top). */
  async takeBackDays(email: string, days: number) {
    const a = await this.row(email);
    if (!a?.paid_until) return;
    const until = a.paid_until - days * 24 * 60 * 60 * 1000;
    await this.db.prepare('UPDATE accounts SET paid_until = ? WHERE email = ?').bind(until > this.now() ? until : null, email).run();
  }

  async revokePaid(rawEmail: string): Promise<AccountView> {
    const email = normalizeEmail(rawEmail);
    if (!(await this.row(email))) throw new AccountError('لا يوجد حساب بهذا البريد');
    await this.db.prepare('UPDATE accounts SET paid_until = NULL WHERE email = ?').bind(email).run();
    return this.view(email);
  }

  async list(query = '', limit = 200) {
    const q = `%${query.trim().toLowerCase().replace(/[%_]/g, '')}%`;
    const { results } = await this.db
      .prepare('SELECT * FROM accounts WHERE email LIKE ? ORDER BY created_at DESC LIMIT ?')
      .bind(q, limit)
      .all<AccountRow>();
    return Promise.all(results.map(async (a) => ({ ...(await this.toView(a)), createdAt: a.created_at, paidUntil: a.paid_until })));
  }

  async summary() {
    const free = await this.freeGames();
    const now = this.now();
    const r = await this.db
      .prepare(
        `SELECT COUNT(*) AS accounts,
                SUM(CASE WHEN paid_until > ?1 THEN 1 ELSE 0 END) AS paid,
                SUM(CASE WHEN (paid_until IS NULL OR paid_until <= ?1) AND games_started >= ?2 THEN 1 ELSE 0 END) AS exhausted,
                COALESCE(SUM(games_started), 0) AS gamesStarted
         FROM accounts`,
      )
      .bind(now, free)
      .first<{ accounts: number; paid: number | null; exhausted: number | null; gamesStarted: number }>();
    return { accounts: r?.accounts ?? 0, paid: r?.paid ?? 0, exhausted: r?.exhausted ?? 0, gamesStarted: r?.gamesStarted ?? 0 };
  }
}

/* ---------------- Orders ---------------- */

interface OrderRow {
  order_id: string;
  email: string;
  provider: string;
  provider_ref: string | null;
  amount_minor: number;
  currency: string;
  days: number;
  status: string;
  created_at: number;
  paid_at: number | null;
  note: string | null;
  kind?: string | null;
  item?: string | null;
  coupon?: string | null;
  discount_minor?: number | null;
  vat_minor?: number | null;
  gift_code?: string | null;
  refunded_at?: number | null;
}

/** Orders with what they bought (order_details, from migration 0011). */
const ORDER_SELECT = 'SELECT o.*, d.kind, d.item, d.coupon, d.discount_minor, d.vat_minor, d.gift_code, d.refunded_at FROM orders o LEFT JOIN order_details d ON d.order_id = o.order_id';

const toOrder = (r: OrderRow): Order => ({
  orderId: r.order_id,
  email: r.email,
  provider: r.provider as Order['provider'],
  providerRef: r.provider_ref,
  amountMinor: r.amount_minor,
  currency: r.currency,
  days: r.days,
  status: r.status as Order['status'],
  createdAt: r.created_at,
  paidAt: r.paid_at,
  ...(r.note ? { note: r.note } : {}),
  ...(r.kind ? { kind: r.kind as Order['kind'], item: r.item ?? '', coupon: r.coupon, discountMinor: r.discount_minor ?? 0, vatMinor: r.vat_minor ?? 0, giftCode: r.gift_code, refundedAt: r.refunded_at } : {}),
});

export class D1Orders implements OrderRepo {
  constructor(private db: D1Database) {}

  async get(id: string): Promise<Order | undefined> {
    const r = await this.db.prepare(`${ORDER_SELECT} WHERE o.order_id = ?`).bind(id).first<OrderRow>();
    return r ? toOrder(r) : undefined;
  }

  async byProviderRef(ref: string): Promise<Order | undefined> {
    const r = await this.db.prepare(`${ORDER_SELECT} WHERE o.provider_ref = ?`).bind(ref).first<OrderRow>();
    return r ? toOrder(r) : undefined;
  }

  async put(o: Order): Promise<void> {
    const order = this.db
      .prepare(
        `INSERT INTO orders (order_id, email, provider, provider_ref, amount_minor, currency, days, status, created_at, paid_at, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(order_id) DO UPDATE SET provider_ref = excluded.provider_ref, status = excluded.status,
           paid_at = excluded.paid_at, note = excluded.note`,
      )
      .bind(o.orderId, o.email, o.provider, o.providerRef, o.amountMinor, o.currency, o.days, o.status, o.createdAt, o.paidAt, o.note ?? null);
    if (!o.kind) {
      await order.run();
      return;
    }
    const details = this.db
      .prepare(
        `INSERT INTO order_details (order_id, kind, item, coupon, discount_minor, vat_minor, gift_code, refunded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(order_id) DO UPDATE SET gift_code = COALESCE(excluded.gift_code, order_details.gift_code),
           refunded_at = COALESCE(excluded.refunded_at, order_details.refunded_at)`,
      )
      .bind(o.orderId, o.kind, o.item ?? '', o.coupon ?? null, o.discountMinor ?? 0, o.vatMinor ?? 0, o.giftCode ?? null, o.refundedAt ?? null);
    await this.db.batch([order, details]);
  }

  async markRefundedOnce(orderId: string, at: number): Promise<boolean> {
    const res = await this.db.prepare("UPDATE orders SET status = 'refunded', note = NULL WHERE order_id = ? AND status = 'paid'").bind(orderId).run();
    if (!res.meta.changes) return false;
    await this.db
      .prepare("INSERT INTO order_details (order_id, kind, item, refunded_at) VALUES (?, 'plan', '', ?) ON CONFLICT(order_id) DO UPDATE SET refunded_at = excluded.refunded_at")
      .bind(orderId, at)
      .run();
    return true;
  }

  /**
   * Mark paid only if it is not paid yet. Returns false when another request already did it,
   * so the subscription is granted once even when the return page and the webhook race.
   */
  async markPaidOnce(orderId: string, providerRef: string, paidAt: number): Promise<boolean> {
    const res = await this.db
      .prepare("UPDATE orders SET status = 'paid', provider_ref = ?, paid_at = ?, note = NULL WHERE order_id = ? AND status != 'paid'")
      .bind(providerRef, paidAt, orderId)
      .run();
    return res.meta.changes > 0;
  }

  async recent(limit = 100): Promise<Order[]> {
    const { results } = await this.db.prepare(`${ORDER_SELECT} ORDER BY o.created_at DESC LIMIT ?`).bind(limit).all<OrderRow>();
    return results.map(toOrder);
  }

  async summary() {
    const { results } = await this.db
      .prepare("SELECT currency, SUM(amount_minor) AS total, COUNT(*) AS n FROM orders WHERE status = 'paid' GROUP BY currency")
      .all<{ currency: string; total: number; n: number }>();
    const pending = await this.db.prepare("SELECT COUNT(*) AS n FROM orders WHERE status = 'pending'").first<{ n: number }>();
    const revenueMinor: Record<string, number> = {};
    let paidCount = 0;
    for (const r of results) {
      revenueMinor[r.currency] = r.total;
      paidCount += r.n;
    }
    return { paidCount, pendingCount: pending?.n ?? 0, revenueMinor };
  }

  /** Paid revenue by month (last 12, UTC) and by what was bought, for the admin panel. */
  async revenue(now = Date.now()) {
    const since = now - 366 * 24 * 60 * 60 * 1000;
    const { results: months } = await this.db
      .prepare(
        `SELECT strftime('%Y-%m', paid_at / 1000, 'unixepoch') AS month, currency, SUM(amount_minor) AS total, COUNT(*) AS n
         FROM orders WHERE status = 'paid' AND paid_at >= ? GROUP BY month, currency ORDER BY month`,
      )
      .bind(since)
      .all<{ month: string; currency: string; total: number; n: number }>();
    const { results: items } = await this.db
      .prepare(
        `SELECT COALESCE(d.kind, 'plan') AS kind, COALESCE(NULLIF(d.item, ''), 'legacy') AS item, o.currency AS currency,
                SUM(o.amount_minor) AS total, COUNT(*) AS n, COALESCE(SUM(d.vat_minor), 0) AS vat, COALESCE(SUM(d.discount_minor), 0) AS discount
         FROM orders o LEFT JOIN order_details d ON d.order_id = o.order_id
         WHERE o.status = 'paid' GROUP BY 1, 2, 3 ORDER BY total DESC`,
      )
      .all<{ kind: string; item: string; currency: string; total: number; n: number; vat: number; discount: number }>();
    const refunded = await this.db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(amount_minor), 0) AS total FROM orders WHERE status = 'refunded'").first<{ n: number; total: number }>();
    return { months, items, refunded: { count: refunded?.n ?? 0, totalMinor: refunded?.total ?? 0 } };
  }
}

/* ---------------- Section packs, coupons, gift codes, reminders ---------------- */

const DAY_MS = 24 * 60 * 60 * 1000;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I

/** A gift code like "GIFT-7KQ4-M2XH" (random, easy to read aloud). */
export function newGiftCode(): string {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  const s = Array.from(a, (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
  return `GIFT-${s.slice(0, 4)}-${s.slice(4)}`;
}

export class D1Packs {
  constructor(private db: D1Database, private now: () => number = Date.now) {}

  async owned(email: string | undefined | null): Promise<string[]> {
    if (!email) return [];
    const { results } = await this.db.prepare('SELECT section FROM account_packs WHERE email = ?').bind(email).all<{ section: string }>();
    return results.map((r) => r.section);
  }

  async grant(email: string, section: string, orderId: string | null) {
    await this.db.prepare('INSERT OR IGNORE INTO account_packs (email, section, order_id, granted_at) VALUES (?, ?, ?, ?)').bind(email, section, orderId, this.now()).run();
  }

  async revoke(email: string, section: string) {
    await this.db.prepare('DELETE FROM account_packs WHERE email = ? AND section = ?').bind(email, section).run();
  }
}

export interface Coupon {
  code: string;
  percent: number;
  maxUses: number;
  used: number;
  expiresAt: number | null;
  /** Plan ids and pack:<section>; empty = everything. */
  items: string[];
  active: boolean;
  createdAt: number;
}

export class D1Coupons {
  constructor(private db: D1Database) {}

  private static row(r: { code: string; percent: number; max_uses: number; used: number; expires_at: number | null; plans: string; active: number; created_at: number }): Coupon {
    return { code: r.code, percent: r.percent, maxUses: r.max_uses, used: r.used, expiresAt: r.expires_at, items: r.plans ? r.plans.split(',') : [], active: !!r.active, createdAt: r.created_at };
  }

  async list(): Promise<Coupon[]> {
    const { results } = await this.db.prepare('SELECT * FROM coupons ORDER BY created_at DESC LIMIT 200').all<any>();
    return results.map(D1Coupons.row);
  }

  async save(c: Omit<Coupon, 'used' | 'createdAt'>, now: number) {
    await this.db
      .prepare(
        `INSERT INTO coupons (code, percent, max_uses, used, expires_at, plans, active, created_at) VALUES (?, ?, ?, 0, ?, ?, ?, ?)
         ON CONFLICT(code) DO UPDATE SET percent = excluded.percent, max_uses = excluded.max_uses, expires_at = excluded.expires_at,
           plans = excluded.plans, active = excluded.active`,
      )
      .bind(c.code, c.percent, c.maxUses, c.expiresAt, c.items.join(','), c.active ? 1 : 0, now)
      .run();
  }

  async remove(code: string) {
    await this.db.prepare('DELETE FROM coupons WHERE code = ?').bind(code).run();
  }

  async check(code: string, item: string, now: number): Promise<{ percent: number } | { error: string }> {
    const r = await this.db.prepare('SELECT * FROM coupons WHERE code = ?').bind(code).first<any>();
    if (!r || !r.active) return { error: 'كود الخصم غير صالح' };
    const c = D1Coupons.row(r);
    if (c.expiresAt && c.expiresAt <= now) return { error: 'انتهت صلاحية كود الخصم' };
    if (c.maxUses && c.used >= c.maxUses) return { error: 'استُخدم كود الخصم بالكامل' };
    if (c.items.length && !c.items.includes(item)) return { error: 'كود الخصم لا يشمل هذا الاختيار' };
    return { percent: c.percent };
  }

  async use(code: string) {
    await this.db.prepare('UPDATE coupons SET used = used + 1 WHERE code = ?').bind(code).run();
  }
}

export interface GiftCode {
  code: string;
  planId: string;
  days: number;
  orderId: string | null;
  buyerEmail: string | null;
  createdAt: number;
  redeemedBy: string | null;
  redeemedAt: number | null;
  void: boolean;
}

export class D1Gifts {
  constructor(private db: D1Database, private now: () => number = Date.now) {}

  /** A new code for a plan (bought: order and buyer; made by the owner: neither). */
  async create(planId: string, days: number, orderId: string | null, buyerEmail: string | null): Promise<string> {
    for (let i = 0; i < 5; i++) {
      const code = newGiftCode();
      const res = await this.db
        .prepare('INSERT OR IGNORE INTO gift_codes (code, plan_id, days, order_id, buyer_email, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(code, planId, days, orderId, buyerEmail, this.now())
        .run();
      if (res.meta.changes) return code;
    }
    throw new Error('could not make a unique gift code');
  }

  /** The code a paid gift order already made (a retried confirmation makes no second one). */
  async forOrder(orderId: string): Promise<string | null> {
    const r = await this.db.prepare('SELECT code FROM gift_codes WHERE order_id = ?').bind(orderId).first<{ code: string }>();
    return r?.code ?? null;
  }

  /** Use a code once: returns its days, or an error. */
  async redeem(rawCode: string, email: string): Promise<{ days: number } | { error: string }> {
    const code = String(rawCode ?? '').trim().toUpperCase().replace(/\s+/g, '');
    const r = await this.db.prepare('SELECT * FROM gift_codes WHERE code = ?').bind(code).first<any>();
    if (!r || r.void) return { error: 'كود الهدية غير صالح' };
    if (r.redeemed_by) return { error: 'استُخدم كود الهدية من قبل' };
    const res = await this.db
      .prepare('UPDATE gift_codes SET redeemed_by = ?, redeemed_at = ? WHERE code = ? AND redeemed_by IS NULL AND void = 0')
      .bind(email, this.now(), code)
      .run();
    if (!res.meta.changes) return { error: 'استُخدم كود الهدية من قبل' };
    return { days: r.days };
  }

  async byCode(code: string) {
    return this.db.prepare('SELECT * FROM gift_codes WHERE code = ?').bind(code).first<any>();
  }

  /** A refunded gift: an unused code stops working; a used one is returned so its days can be taken back. */
  async voidForOrder(orderId: string): Promise<{ redeemedBy: string | null; days: number } | null> {
    const r = await this.db.prepare('SELECT * FROM gift_codes WHERE order_id = ?').bind(orderId).first<any>();
    if (!r) return null;
    await this.db.prepare('UPDATE gift_codes SET void = 1 WHERE code = ?').bind(r.code).run();
    return { redeemedBy: r.redeemed_by, days: r.days };
  }

  async list(limit = 200): Promise<GiftCode[]> {
    const { results } = await this.db.prepare('SELECT * FROM gift_codes ORDER BY created_at DESC LIMIT ?').bind(limit).all<any>();
    return results.map((r) => ({
      code: r.code, planId: r.plan_id, days: r.days, orderId: r.order_id, buyerEmail: r.buyer_email, createdAt: r.created_at,
      redeemedBy: r.redeemed_by, redeemedAt: r.redeemed_at, void: !!r.void,
    }));
  }
}

/** Subscribers whose access ends within two days and who were not told about this end date yet. */
export class D1Reminders {
  constructor(private db: D1Database) {}

  async due(now: number, limit = 50): Promise<{ email: string; paidUntil: number }[]> {
    const { results } = await this.db
      .prepare(
        `SELECT a.email AS email, a.paid_until AS paid_until FROM accounts a LEFT JOIN account_reminders r ON r.email = a.email
         WHERE a.paid_until > ?1 AND a.paid_until <= ?2 AND (r.paid_until IS NULL OR r.paid_until != a.paid_until) LIMIT ?3`,
      )
      .bind(now, now + 2 * DAY_MS, limit)
      .all<{ email: string; paid_until: number }>();
    return results.map((r) => ({ email: r.email, paidUntil: r.paid_until }));
  }

  async done(email: string, paidUntil: number) {
    await this.db
      .prepare('INSERT INTO account_reminders (email, paid_until) VALUES (?, ?) ON CONFLICT(email) DO UPDATE SET paid_until = excluded.paid_until')
      .bind(email, paidUntil)
      .run();
  }
}

/* ---------------- Live room registry and counters ---------------- */

export class D1Live {
  constructor(private db: D1Database) {}

  async upsertRoom(code: string, phase: string, playersOnline: number, screens: number) {
    await this.db
      .prepare(
        `INSERT INTO rooms (code, phase, players_online, screens, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(code) DO UPDATE SET phase = excluded.phase, players_online = excluded.players_online,
           screens = excluded.screens, updated_at = excluded.updated_at`,
      )
      .bind(code, phase, playersOnline, screens, Date.now())
      .run();
  }

  async removeRoom(code: string) {
    await this.db.prepare('DELETE FROM rooms WHERE code = ?').bind(code).run();
  }

  async bump(name: 'roomsCreated' | 'gamesStarted') {
    await this.db.prepare('INSERT INTO counters (name, value) VALUES (?, 1) ON CONFLICT(name) DO UPDATE SET value = value + 1').bind(name).run();
  }

  async stats() {
    const since = Date.now() - 3 * 60 * 60 * 1000;
    const r = await this.db
      .prepare(
        `SELECT COUNT(*) AS rooms,
                SUM(CASE WHEN phase IN ('hiding','asking','guessing') THEN 1 ELSE 0 END) AS roomsPlaying,
                COALESCE(SUM(players_online), 0) AS playersOnline,
                COALESCE(SUM(screens), 0) AS screens
         FROM rooms WHERE updated_at > ?`,
      )
      .bind(since)
      .first<{ rooms: number; roomsPlaying: number | null; playersOnline: number; screens: number }>();
    const { results } = await this.db.prepare('SELECT name, value FROM counters').all<{ name: string; value: number }>();
    const c = Object.fromEntries(results.map((x) => [x.name, x.value]));
    return {
      rooms: r?.rooms ?? 0,
      roomsPlaying: r?.roomsPlaying ?? 0,
      playersOnline: r?.playersOnline ?? 0,
      screens: r?.screens ?? 0,
      roomsCreated: c.roomsCreated ?? 0,
      gamesStarted: c.gamesStarted ?? 0,
      startedAt: c.startedAt ?? Date.now(),
    };
  }

  /** Question log: fire-and-forget, never blocks or fails the game. */
  async logQuestion(typed: string, questionId: string) {
    await this.db.prepare('INSERT INTO question_log (at, typed, question_id) VALUES (?, ?, ?)').bind(new Date().toISOString(), typed, questionId).run();
  }
}

/* ---------------- Game content (admin-editable): see contentStore.ts ---------------- */

export { D1Content, ensureContent, invalidateContent, knownSection, sectionBundleJson, sectionContentVersion } from './contentStore';

/** Saving content before the content tables exist. */
export class MissingTableError extends Error {}

/* ---------------- TV pairing ---------------- */

export const PAIR_TTL_MS = 10 * 60_000;

export class PairError extends Error {}

/** A TV asks for a pairing number; the room's host links it to the room; the TV polls until linked. */
export class D1Screens {
  constructor(private db: D1Database, private now = () => Date.now()) {}

  /** New 4-digit number (not used by another waiting TV) and the secret the TV polls with. */
  async create(): Promise<{ code: string; key: string; expiresAt: number }> {
    const since = this.now() - PAIR_TTL_MS;
    for (let tries = 0; tries < 12; tries++) {
      const code = String(1000 + randomInt(9000));
      const key = randomToken(18);
      const res = await this.db
        .prepare(
          `INSERT INTO screen_pairs (code, key_hash, room, created_at, linked_at) VALUES (?1, ?2, NULL, ?3, NULL)
           ON CONFLICT(code) DO UPDATE SET key_hash = ?2, room = NULL, created_at = ?3, linked_at = NULL
           WHERE screen_pairs.created_at < ?4`,
        )
        .bind(code, await sha256Hex(key), this.now(), since)
        .run();
      if (res.meta.changes === 1) return { code, key, expiresAt: this.now() + PAIR_TTL_MS };
    }
    throw new PairError('تعذّر إنشاء رقم للشاشة، حدّث الصفحة');
  }

  /** The TV's poll: the room once linked, null while waiting; throws when the number has expired. */
  async poll(code: string, key: string): Promise<string | null> {
    const row = await this.db
      .prepare('SELECT key_hash, room, created_at FROM screen_pairs WHERE code = ?')
      .bind(code)
      .first<{ key_hash: string; room: string | null; created_at: number }>();
    if (!row || row.key_hash !== (await sha256Hex(key)) || row.created_at < this.now() - PAIR_TTL_MS) {
      throw new PairError('expired');
    }
    return row.room;
  }

  /** Host side: point the waiting TV with this number at `room`. */
  async link(code: string, room: string): Promise<void> {
    const res = await this.db
      .prepare('UPDATE screen_pairs SET room = ?, linked_at = ? WHERE code = ? AND created_at >= ?')
      .bind(room, this.now(), code, this.now() - PAIR_TTL_MS)
      .run();
    if (res.meta.changes !== 1) throw new PairError('رقم الشاشة غير صحيح أو انتهى. حدّث صفحة التلفزيون واكتب الرقم الجديد');
  }

  sweep() {
    return this.db.prepare('DELETE FROM screen_pairs WHERE created_at < ?').bind(this.now() - 2 * PAIR_TTL_MS).run();
  }
}

/* ---------------- Messages from the «راسلنا» page ---------------- */

export interface ContactRow {
  id: number;
  createdAt: number;
  topic: string;
  name: string;
  email: string;
  message: string;
  status: 'new' | 'done';
  mailed: boolean;
}

export class D1Messages {
  constructor(private db: D1Database, private now = () => Date.now()) {}

  async add(m: { topic: string; name: string; email: string; message: string }): Promise<number> {
    const row = await this.db
      .prepare('INSERT INTO contact_messages (created_at, topic, name, email, message) VALUES (?, ?, ?, ?, ?) RETURNING id')
      .bind(this.now(), m.topic, m.name, m.email, m.message)
      .first<{ id: number }>();
    return row?.id ?? 0;
  }

  async markMailed(id: number) {
    await this.db.prepare('UPDATE contact_messages SET mailed = 1 WHERE id = ?').bind(id).run();
  }

  async list(status: 'new' | 'done' | 'all', limit = 200): Promise<ContactRow[]> {
    const { results } = await this.db
      .prepare(
        `SELECT id, created_at, topic, name, email, message, status, mailed FROM contact_messages
         ${status === 'all' ? '' : 'WHERE status = ?2'} ORDER BY created_at DESC, id DESC LIMIT ?1`,
      )
      .bind(...(status === 'all' ? [limit] : [limit, status]))
      .all<{ id: number; created_at: number; topic: string; name: string; email: string; message: string; status: 'new' | 'done'; mailed: number }>();
    return results.map((r) => ({ id: r.id, createdAt: r.created_at, topic: r.topic, name: r.name, email: r.email, message: r.message, status: r.status, mailed: !!r.mailed }));
  }

  async counts(): Promise<{ new: number; done: number }> {
    const { results } = await this.db.prepare('SELECT status, COUNT(*) AS n FROM contact_messages GROUP BY status').all<{ status: string; n: number }>();
    const c = { new: 0, done: 0 };
    for (const r of results) if (r.status === 'new' || r.status === 'done') c[r.status] = r.n;
    return c;
  }

  async setStatus(id: number, status: 'new' | 'done'): Promise<boolean> {
    return (await this.db.prepare('UPDATE contact_messages SET status = ? WHERE id = ?').bind(status, id).run()).meta.changes === 1;
  }

  async remove(id: number): Promise<boolean> {
    return (await this.db.prepare('DELETE FROM contact_messages WHERE id = ?').bind(id).run()).meta.changes === 1;
  }
}
