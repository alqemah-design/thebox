// Admin panel API (/api/admin/*). Protected by ADMIN_PASSWORD; disabled when it is not set.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import express, { type Express, type Request, type Response, type NextFunction } from 'express';
import { AccountError, type AccountStore } from './accounts';
import { RateLimiter } from './limits';
import { PaymentError } from './payments/providers';
import type { OrderStore } from './payments/fileStore';
import type { Payments } from './payments/service';
import { SettingsError, masked, type SettingsStore } from './settings';

const SESSION_MS = 12 * 60 * 60 * 1000;

export interface LiveStats {
  rooms: number;
  roomsPlaying: number;
  playersOnline: number;
  screens: number;
  roomsCreated: number;
  gamesStarted: number;
  startedAt: number;
}

const sha = (s: string) => createHash('sha256').update(s).digest();

/** Compare without leaking how many characters matched. */
function passwordMatches(given: string, expected: string): boolean {
  return timingSafeEqual(sha(given), sha(expected));
}

export function mountAdmin(
  app: Express,
  deps: {
    password: string;
    settings: SettingsStore;
    accounts: AccountStore;
    payments: Payments;
    orders: OrderStore;
    live: () => LiveStats;
    ip: (req: Request) => string;
  },
) {
  const router = express.Router();
  router.use(express.json({ limit: '8kb' }));
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  if (!deps.password) {
    router.use((_req, res) => res.status(404).json({ ok: false, error: 'لوحة التحكم غير مفعّلة. عيّن ADMIN_PASSWORD على الخادم' }));
    app.use('/api/admin', router);
    return;
  }

  const sessions = new Map<string, number>(); // sha(token) hex → expiry
  const loginLimiter = new RateLimiter(5, 10 * 60_000);

  router.post('/login', (req, res) => {
    if (!loginLimiter.take(deps.ip(req))) return res.status(429).json({ ok: false, error: 'محاولات كثيرة، انتظر ١٠ دقائق' });
    const password = String(req.body?.password ?? '');
    if (!passwordMatches(password, deps.password)) return res.status(401).json({ ok: false, error: 'كلمة المرور غير صحيحة' });
    const token = randomBytes(32).toString('base64url');
    sessions.set(sha(token).toString('hex'), Date.now() + SESSION_MS);
    res.json({ ok: true, token });
  });

  const auth = (req: Request, res: Response, next: NextFunction) => {
    const token = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    const key = sha(token).toString('hex');
    const exp = sessions.get(key);
    if (!token || !exp || exp < Date.now()) {
      sessions.delete(key);
      return res.status(401).json({ ok: false, error: 'انتهت الجلسة، سجّل الدخول مرة أخرى' });
    }
    next();
  };

  router.post('/logout', auth, (req, res) => {
    sessions.delete(sha(String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '')).toString('hex'));
    res.json({ ok: true });
  });

  router.get('/overview', auth, (_req, res) => {
    res.json({ ok: true, settings: masked(deps.settings.get()), live: deps.live(), accounts: deps.accounts.summary(), payments: deps.orders.summary() });
  });

  router.put('/settings', auth, (req, res) => {
    try {
      res.json({ ok: true, settings: masked(deps.settings.update(req.body ?? {})) });
    } catch (err) {
      if (err instanceof SettingsError) return res.status(400).json({ ok: false, error: err.message });
      throw err;
    }
  });

  router.get('/accounts', auth, (req, res) => {
    res.json({ ok: true, accounts: deps.accounts.list(String(req.query.q ?? '').slice(0, 100)) });
  });

  router.post('/accounts/grant', auth, (req, res) => {
    try {
      const days = Number(req.body?.days ?? deps.settings.get().subscriptionDays);
      if (!Number.isInteger(days) || days < 1 || days > 3650) return res.status(400).json({ ok: false, error: 'عدد الأيام غير صحيح' });
      res.json({ ok: true, account: deps.accounts.grantPaid(String(req.body?.email ?? ''), days) });
    } catch (err) {
      if (err instanceof AccountError) return res.status(400).json({ ok: false, error: err.message });
      throw err;
    }
  });

  router.post('/accounts/revoke', auth, (req, res) => {
    try {
      res.json({ ok: true, account: deps.accounts.revokePaid(String(req.body?.email ?? '')) });
    } catch (err) {
      if (err instanceof AccountError) return res.status(400).json({ ok: false, error: err.message });
      throw err;
    }
  });

  // ----- Online payments -----

  router.get('/payments', auth, (_req, res) => {
    res.json({
      ok: true,
      enabled: deps.payments.enabled(),
      webhookUrl: deps.settings.get().paymentProvider === 'none' ? '' : deps.payments.webhookUrl(),
      summary: deps.orders.summary(),
      orders: deps.orders.recent(100),
    });
  });

  router.post('/payments/test', auth, async (_req, res) => {
    const provider = deps.payments.provider();
    if (!provider) return res.json({ ok: false, error: 'اختر مزوّد الدفع واحفظ المفتاح السري أولاً' });
    const r = await provider.testConnection();
    res.json(r.ok ? { ok: true, message: r.message } : { ok: false, error: r.message });
  });

  router.post('/payments/confirm', auth, async (req, res) => {
    try {
      const status = await deps.payments.confirm(String(req.body?.orderId ?? ''));
      res.json({ ok: true, status });
    } catch (err) {
      if (err instanceof PaymentError) return res.status(400).json({ ok: false, error: err.message });
      throw err;
    }
  });

  // Malformed JSON and unexpected errors: answer in JSON, never with a stack trace.
  router.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    if ((err as { type?: string }).type === 'entity.parse.failed') return res.status(400).json({ ok: false, error: 'طلب غير صالح' });
    console.error('admin error', err);
    res.status(500).json({ ok: false, error: 'خطأ في الخادم' });
  });

  setInterval(() => {
    const now = Date.now();
    for (const [k, exp] of sessions) if (exp < now) sessions.delete(k);
    loginLimiter.sweep();
  }, 60_000).unref();

  app.use('/api/admin', router);
}
