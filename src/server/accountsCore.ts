// Accounts: shared types, limits and checks (Node server and Cloudflare Worker).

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

export class AccountError extends Error {
  constructor(message: string, public code: 'invalid' | 'payment_required' | 'unauthorized' = 'invalid') {
    super(message);
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(raw: string): string {
  const email = String(raw ?? '').trim().toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email)) throw new AccountError('البريد الإلكتروني غير صحيح');
  return email;
}

