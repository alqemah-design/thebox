// Admin panel API (/api/admin/*) for the Worker. Same routes and replies as src/server/admin.ts,
// with sessions, login limits and data in D1 instead of memory and files.
import { AccountError } from '../server/accountsCore';
import { PaymentError } from '../server/payments/providers';
import type { Payments } from '../server/payments/service';
import { SettingsError, masked } from '../server/settingsCore';
import { json } from './http';
import { D1Accounts, D1Live, D1Orders, D1RateLimit, D1Settings, randomToken, sha256Hex } from './stores';

const SESSION_MS = 12 * 60 * 60 * 1000;

export interface AdminDeps {
  db: D1Database;
  password: string;
  settings: D1Settings;
  accounts: D1Accounts;
  orders: D1Orders;
  live: D1Live;
  limits: D1RateLimit;
  payments: () => Promise<Payments>;
  ip: string;
}

/** Compare two strings in constant time (after hashing both, so lengths do not leak). */
async function same(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([sha256Hex(a), sha256Hex(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

async function body(req: Request): Promise<Record<string, unknown> | null> {
  if (Number(req.headers.get('content-length') ?? 0) > 8192) return null;
  try {
    const b = await req.json();
    return b && typeof b === 'object' ? (b as Record<string, unknown>) : {};
  } catch {
    return null;
  }
}

export async function handleAdmin(req: Request, path: string, d: AdminDeps): Promise<Response> {
  const noStore = { 'Cache-Control': 'no-store' };
  const reply = (data: unknown, status = 200) => json(data, status, noStore);
  if (!d.password) return reply({ ok: false, error: 'لوحة التحكم غير مفعّلة. عيّن ADMIN_PASSWORD على الخادم' }, 404);

  if (path === '/login' && req.method === 'POST') {
    if (!(await d.limits.take(`admin-login:${d.ip}`, 5, 10 * 60_000))) return reply({ ok: false, error: 'محاولات كثيرة، انتظر ١٠ دقائق' }, 429);
    const b = await body(req);
    if (!b) return reply({ ok: false, error: 'طلب غير صالح' }, 400);
    if (!(await same(String(b.password ?? ''), d.password))) return reply({ ok: false, error: 'كلمة المرور غير صحيحة' }, 401);
    const token = randomToken(32);
    await d.db.prepare('INSERT INTO admin_sessions (token_hash, expires) VALUES (?, ?)').bind(await sha256Hex(token), Date.now() + SESSION_MS).run();
    await d.db.prepare('DELETE FROM admin_sessions WHERE expires < ?').bind(Date.now()).run();
    return reply({ ok: true, token });
  }

  // Everything else needs a valid session.
  const token = String(req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const tokenHash = await sha256Hex(token);
  const session = token
    ? await d.db.prepare('SELECT expires FROM admin_sessions WHERE token_hash = ?').bind(tokenHash).first<{ expires: number }>()
    : null;
  if (!session || session.expires < Date.now()) return reply({ ok: false, error: 'انتهت الجلسة، سجّل الدخول مرة أخرى' }, 401);

  try {
    if (path === '/logout' && req.method === 'POST') {
      await d.db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').bind(tokenHash).run();
      return reply({ ok: true });
    }
    if (path === '/overview' && req.method === 'GET') {
      const [settings, live, accounts, payments] = await Promise.all([d.settings.get(), d.live.stats(), d.accounts.summary(), d.orders.summary()]);
      return reply({ ok: true, settings: masked(settings), live, accounts, payments });
    }
    if (path === '/settings' && req.method === 'PUT') {
      const b = await body(req);
      if (!b) return reply({ ok: false, error: 'طلب غير صالح' }, 400);
      return reply({ ok: true, settings: masked(await d.settings.update(b)) });
    }
    if (path === '/accounts' && req.method === 'GET') {
      const q = new URL(req.url).searchParams.get('q') ?? '';
      return reply({ ok: true, accounts: await d.accounts.list(q.slice(0, 100)) });
    }
    if (path === '/accounts/grant' && req.method === 'POST') {
      const b = (await body(req)) ?? {};
      const days = Number(b.days ?? (await d.settings.get()).subscriptionDays);
      if (!Number.isInteger(days) || days < 1 || days > 3650) return reply({ ok: false, error: 'عدد الأيام غير صحيح' }, 400);
      return reply({ ok: true, account: await d.accounts.grantPaid(String(b.email ?? ''), days) });
    }
    if (path === '/accounts/revoke' && req.method === 'POST') {
      const b = (await body(req)) ?? {};
      return reply({ ok: true, account: await d.accounts.revokePaid(String(b.email ?? '')) });
    }
    if (path === '/payments' && req.method === 'GET') {
      const p = await d.payments();
      const s = await d.settings.get();
      return reply({
        ok: true,
        enabled: p.enabled(),
        webhookUrl: s.paymentProvider === 'none' ? '' : p.webhookUrl(),
        summary: await d.orders.summary(),
        orders: await d.orders.recent(100),
      });
    }
    if (path === '/payments/test' && req.method === 'POST') {
      const provider = (await d.payments()).provider();
      if (!provider) return reply({ ok: false, error: 'اختر مزوّد الدفع واحفظ المفتاح السري أولاً' });
      const r = await provider.testConnection();
      return reply(r.ok ? { ok: true, message: r.message } : { ok: false, error: r.message });
    }
    if (path === '/payments/confirm' && req.method === 'POST') {
      const b = (await body(req)) ?? {};
      return reply({ ok: true, status: await (await d.payments()).confirm(String(b.orderId ?? '')) });
    }
  } catch (err) {
    if (err instanceof SettingsError || err instanceof AccountError || err instanceof PaymentError) return reply({ ok: false, error: err.message }, 400);
    console.error('admin error', err);
    return reply({ ok: false, error: 'خطأ في الخادم' }, 500);
  }
  return reply({ ok: false, error: 'غير موجود' }, 404);
}
