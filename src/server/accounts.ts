// Email accounts for room creators: sign in with a one-time code, a few free games, then paid access.
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const CODE_TTL_MS = 10 * 60 * 1000;
export const CODE_RESEND_MS = 30 * 1000;
export const MAX_CODE_ATTEMPTS = 5;

export interface Account {
  email: string;
  createdAt: number;
  gamesStarted: number;
  /** Paid access until this time (epoch ms), or null. Set by the payment integration or an admin. */
  paidUntil: number | null;
}

export interface AccountView {
  email: string;
  gamesStarted: number;
  freeLeft: number;
  paid: boolean;
}

interface PendingCode {
  hash: string;
  expires: number;
  sentAt: number;
  attempts: number;
}

interface StoreFile {
  accounts: Record<string, Account>;
  /** sha256(session token) → email */
  sessions: Record<string, string>;
}

export class AccountError extends Error {
  constructor(message: string, public code: 'invalid' | 'payment_required' | 'unauthorized' = 'invalid') {
    super(message);
  }
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(raw: string): string {
  const email = String(raw ?? '').trim().toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email)) throw new AccountError('البريد الإلكتروني غير صحيح');
  return email;
}

/**
 * Accounts are kept in one JSON file. That is enough for a start; swap this class for a
 * database-backed one with the same methods when traffic grows.
 */
export class AccountStore {
  private data: StoreFile = { accounts: {}, sessions: {} };
  private codes = new Map<string, PendingCode>();

  constructor(
    private file: string | null,
    /** Free games per account: a number, or a function so the admin panel can change it live. */
    private freeGames: number | (() => number),
    private now: () => number = Date.now,
  ) {
    if (file) {
      try {
        this.data = JSON.parse(readFileSync(file, 'utf8'));
      } catch {
        /* no file yet */
      }
    }
  }

  private save() {
    if (!this.file) return;
    mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data, null, 1));
    renameSync(tmp, this.file);
  }

  /** Make a 6-digit code for this email. Returns the code so the caller can send it. */
  requestCode(rawEmail: string): { email: string; code: string } {
    const email = normalizeEmail(rawEmail);
    const prev = this.codes.get(email);
    if (prev && this.now() - prev.sentAt < CODE_RESEND_MS) {
      throw new AccountError('انتظر قليلاً قبل طلب رمز جديد');
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    this.codes.set(email, { hash: sha(code), expires: this.now() + CODE_TTL_MS, sentAt: this.now(), attempts: 0 });
    return { email, code };
  }

  /** Check the code; on success returns a session token for the browser to keep. */
  verifyCode(rawEmail: string, code: string): { token: string; account: AccountView } {
    const email = normalizeEmail(rawEmail);
    const pending = this.codes.get(email);
    if (!pending || pending.expires < this.now()) throw new AccountError('انتهت صلاحية الرمز، اطلب رمزاً جديداً');
    if (pending.attempts >= MAX_CODE_ATTEMPTS) throw new AccountError('محاولات كثيرة، اطلب رمزاً جديداً');
    pending.attempts++;
    if (sha(String(code ?? '').trim()) !== pending.hash) throw new AccountError('الرمز غير صحيح');
    this.codes.delete(email);

    this.data.accounts[email] ??= { email, createdAt: this.now(), gamesStarted: 0, paidUntil: null };
    const token = randomBytes(32).toString('base64url');
    this.data.sessions[sha(token)] = email;
    this.save();
    return { token, account: this.view(email) };
  }

  /** The account for a session token, or null. */
  fromToken(token: string | undefined | null): AccountView | null {
    const email = token ? this.data.sessions[sha(String(token))] : undefined;
    return email && this.data.accounts[email] ? this.view(email) : null;
  }

  logout(token: string) {
    delete this.data.sessions[sha(String(token))];
    this.save();
  }

  private free(): number {
    return typeof this.freeGames === 'function' ? this.freeGames() : this.freeGames;
  }

  view(email: string): AccountView {
    const a = this.data.accounts[email];
    const paid = !!a.paidUntil && a.paidUntil > this.now();
    return { email, gamesStarted: a.gamesStarted, freeLeft: Math.max(0, this.free() - a.gamesStarted), paid };
  }

  /** True when this email belongs to an account with active paid access. */
  isPaid(email: string | undefined): boolean {
    return !!email && !!this.data.accounts[email] && this.view(email).paid;
  }

  /** Throws payment_required if this account has no free games left and has not paid. */
  assertCanPlay(email: string) {
    const v = this.view(email);
    if (!v.paid && v.freeLeft <= 0) {
      throw new AccountError(`انتهت ألعابك المجانية (${this.free()}). اشترك لتكمل اللعب`, 'payment_required');
    }
  }

  /** Count one started game against the account. */
  recordGame(email: string) {
    this.assertCanPlay(email);
    this.data.accounts[email].gamesStarted++;
    this.save();
  }

  /** End paid access now. */
  revokePaid(rawEmail: string) {
    const email = normalizeEmail(rawEmail);
    if (!this.data.accounts[email]) throw new AccountError('لا يوجد حساب بهذا البريد');
    this.data.accounts[email].paidUntil = null;
    this.save();
    return this.view(email);
  }

  /** Accounts for the admin panel, newest first, optionally filtered by email text. */
  list(query = '', limit = 200) {
    const q = query.trim().toLowerCase();
    return Object.values(this.data.accounts)
      .filter((a) => !q || a.email.includes(q))
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit)
      .map((a) => ({ ...this.view(a.email), createdAt: a.createdAt, paidUntil: a.paidUntil }));
  }

  /** Totals for the admin panel. */
  summary() {
    const all = Object.values(this.data.accounts);
    const paid = all.filter((a) => a.paidUntil && a.paidUntil > this.now()).length;
    const exhausted = all.filter((a) => !(a.paidUntil && a.paidUntil > this.now()) && a.gamesStarted >= this.free()).length;
    return { accounts: all.length, paid, exhausted, gamesStarted: all.reduce((n, a) => n + a.gamesStarted, 0) };
  }

  /** Give paid access (called by the payment webhook later, or from the admin panel). */
  grantPaid(rawEmail: string, days: number) {
    const email = normalizeEmail(rawEmail);
    this.data.accounts[email] ??= { email, createdAt: this.now(), gamesStarted: 0, paidUntil: null };
    const from = Math.max(this.now(), this.data.accounts[email].paidUntil ?? 0);
    this.data.accounts[email].paidUntil = from + days * 24 * 60 * 60 * 1000;
    this.save();
    return this.view(email);
  }
}
