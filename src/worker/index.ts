// Cloudflare Worker entry: static site, room creation, the room WebSocket, account sign-in,
// payments and the admin API. Each room lives in its own GameRoom Durable Object.
import { lookOf } from '../shared/look';
import { AccountError, type AccountView } from '../server/accountsCore';
import { discounted, priceText } from '../server/plans';
import { PaymentError } from '../server/payments/providers';
import { SettingsError, packOnSale, publicTiers, validate } from '../server/settingsCore';
import { sectionPlayable } from '../shared/content';
import { MAX_PLAYERS } from '../shared/gameEngine';
import type { SectionId } from '../shared/types';
import { Payments } from '../server/payments/service';
import { createSession, handleAdmin } from './admin';
import { appleAppSiteAssociation, assetLinks, forgetAtRevenueCat, reviewLogin, isAppOrigin, onRevenueCatWebhook, preflight, syncPurchases, withCors } from './app';
import { D1AppUsers, deleteAccount } from './appAccounts';
import { webhookAuthorized } from '../server/payments/store';
import { AdminAuth, AuthError } from './adminAuth';
import type { Env } from './env';
import { clientIp, json, SECURITY_HEADERS } from './http';
import { ContactError, readContact } from '../shared/contact';
import { D1Accounts, D1Content, D1Coupons, D1Gifts, D1Live, D1Messages, D1Orders, D1Packs, D1RateLimit, D1Reminders, D1Screens, D1Settings, PairError, ensureContent, knownSection, randomInt, sectionBundleJson } from './stores';
import { publicOffer } from '../server/plans';
import { createMailer, mailEnvFrom, MailError } from './mailer';
import { ensureSchema } from './schema';
import { Stats, eventName } from './stats';
import { Updates } from './updates';
import { appVersion } from './version';
import { makeFootballAi } from './footballAi';

export { GameRoom } from './room';

// Letters that are hard to confuse when read aloud or typed (no I or O). Same as the Node server.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const NOT_FOUND = 'الغرفة غير موجودة، تأكد من الكود';
const ROOMS_WINDOW_MS = 10 * 60_000;

/** Global (not room) events the client sends over HTTP: same names and replies as the old socket events. */
const RPC_LIMITS: Record<string, [number, number]> = {
  'app:config': [60, 10_000],
  'auth:request-code': [3, 60_000],
  'auth:verify': [10, 60_000],
  'auth:logout': [20, 60_000],
  'pay:checkout': [5, 60_000],
  'pay:coupon': [10, 60_000],
  'gift:redeem': [5, 60_000],
  'contact:send': [3, 10 * 60_000],
  // The phone app.
  'app:identity': [20, 60_000],
  'app:restore': [5, 60_000],
  'account:delete': [3, 60_000],
};

const normalizeCode = (raw: string | null) => String(raw ?? '').trim().toUpperCase().slice(0, 8);
const newCode = () => Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');

/** What the player asked to buy (checked again against the settings by the payment service). */
function purchaseFrom(p: Record<string, unknown>) {
  const kind = ['plan', 'pack', 'gift'].includes(String(p.kind)) ? (String(p.kind) as 'plan' | 'pack' | 'gift') : 'plan';
  return { kind, item: String(p.item ?? '').slice(0, 30) || undefined, coupon: String(p.coupon ?? '').slice(0, 40) || undefined };
}

/** The account as the player's device sees it, with the sections they bought and the end date. */
async function withPacks(s: ReturnType<typeof services>, a: AccountView | null) {
  if (!a) return null;
  return { ...a, packs: await s.packs.owned(a.email), paidUntil: await s.accounts.paidUntil(a.email) };
}

/** Hourly: email subscribers whose access ends within two days (once per end date). */
async function sendReminders(env: Env, now = Date.now(), anyMailer = false) {
  const s = services(env);
  const st = await s.settings.get();
  if (!st.requireAccount || !st.reminderEmails) return;
  const mailer = await s.mailer();
  // Tests use the console mailer (it only logs), which is never "ready" for real mail.
  if (!mailer.ready && !anyMailer) return;
  const reminders = new D1Reminders(env.DB);
  const link = st.siteUrl || '';
  for (const r of await reminders.due(now)) {
    const until = new Intl.DateTimeFormat('ar-SA', { dateStyle: 'full', timeZone: 'Asia/Riyadh' }).format(new Date(r.paidUntil));
    try {
      await mailer.sendReminder(r.email, `يوم ${until}`, link);
      await reminders.done(r.email, r.paidUntil);
    } catch (err) {
      console.error('reminder email failed', err instanceof Error ? err.message : err);
      return; // try the rest next hour
    }
  }
}

function services(env: Env) {
  const vars = env as unknown as Record<string, string | undefined>;
  const settings = new D1Settings(env.DB, vars);
  const accounts = new D1Accounts(env.DB, async () => (await settings.get()).freeGames);
  const orders = new D1Orders(env.DB);
  const packs = new D1Packs(env.DB);
  const coupons = new D1Coupons(env.DB);
  const gifts = new D1Gifts(env.DB);
  const payments = async () => {
    const s = await settings.get();
    return new Payments({
      orders,
      settings: () => s,
      grant: (email, days) => accounts.grantPaid(email, days),
      grantPack: (email, section, orderId) => packs.grant(email, section, orderId),
      makeGift: async (o) => (await gifts.forOrder(o.orderId)) ?? gifts.create(o.item ?? 'month', o.days, o.orderId, o.email),
      sendGift: async (email, code, planName) => (await mailer()).sendGift(email, code, planName),
      revoke: async (o) => {
        if (o.kind === 'pack') return packs.revoke(o.email, o.item ?? '');
        if (o.kind === 'gift') {
          const g = await gifts.voidForOrder(o.orderId);
          if (g?.redeemedBy) await accounts.takeBackDays(g.redeemedBy, g.days);
          return;
        }
        return accounts.takeBackDays(o.email, o.days);
      },
      coupons,
      packOnSale: (section) => packOnSale(s, section),
      apiBase: env.PAYMENT_API_BASE || undefined,
    });
  };
  const mailer = async () => createMailer(mailEnvFrom(env, await settings.get()));
  const auth = new AdminAuth(env.DB, env.ADMIN_PASSWORD ?? '');
  const updates = new Updates({
    db: env.DB,
    settings,
    current: () => appVersion(env),
    githubApiBase: env.ALLOW_TEST_HOOKS === '1' && env.UPDATE_API_BASE ? env.UPDATE_API_BASE : undefined,
  });
  return { settings, accounts, orders, packs, coupons, gifts, payments, mailer, auth, updates, live: new D1Live(env.DB), limits: new D1RateLimit(env.DB), content: new D1Content(env.DB) };
}

/** Only our own page (or listed origins) may open game sockets, so other sites cannot drive the game. */
function originAllowed(req: Request, env: Env): boolean {
  const origin = req.headers.get('Origin');
  if (!origin) return true; // non-browser clients
  if (isAppOrigin(origin)) return true; // the phone app's pages (capacitor://localhost, https://localhost)
  try {
    if (new URL(origin).host === new URL(req.url).host) return true;
  } catch {
    return false;
  }
  const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return allowed.includes(origin);
}

async function readBody(req: Request): Promise<Record<string, unknown>> {
  if (Number(req.headers.get('content-length') ?? 0) > 16_000) return {};
  try {
    const b = await req.json();
    return b && typeof b === 'object' ? (b as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const str = (v: unknown, max: number) => Array.from(String(v ?? '').trim()).slice(0, max).join('');

/** Compare without leaking how much matched. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** On the staging copy (NOINDEX=1), tell search engines to skip every reply, pages and files alike. */
function noindex(env: Env, res: Response): Response {
  if (env.NOINDEX !== '1' || res.status === 101) return res;
  const out = new Response(res.body, res);
  out.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return out;
}

const worker = {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    // The phone app's pages are on another origin: it asks first (OPTIONS), and may read the answers.
    const asked = preflight(req);
    if (asked) return asked;
    try {
      return noindex(env, withCors(req, await worker.handle(req, env, ctx)));
    } catch (err) {
      // Anything not handled below (the database busy, say): a JSON reply the pages can show, and a log line.
      console.error('request failed', new URL(req.url).pathname, err);
      return withCors(req, json({ ok: false, error: 'الخادم مشغول الآن، حاول بعد قليل' }, 503, { 'Cache-Control': 'no-store' }));
    }
  },

  async handle(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    const ip = clientIp(req);

    if (path === '/health') return json({ ok: true });
    // The staging copy is for the owner's tests only: nothing on it is for search engines.
    if (env.NOINDEX === '1' && path === '/robots.txt') {
      return new Response('User-agent: *\nDisallow: /\n', { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' } });
    }

    // ---- Invite links open the phone app when it is installed ----
    if (path === '/.well-known/apple-app-site-association') return appleAppSiteAssociation(env, await services(env).settings.get());
    if (path === '/.well-known/assetlinks.json') return assetLinks(env, await services(env).settings.get());
    if (path.startsWith('/.well-known/')) return env.ASSETS.fetch(req);

    // ---- Game socket: hand the connection to the room's Durable Object ----
    if (path === '/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return json({ ok: false, error: 'WebSocket فقط' }, 426);
      if (!originAllowed(req, env)) return json({ ok: false, error: 'origin not allowed' }, 403);
      const code = normalizeCode(url.searchParams.get('code'));
      if (!/^[A-Z]{4}$/.test(code)) return json({ ok: false, error: NOT_FOUND }, 404);
      return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(req);
    }

    // Static files are served before the Worker runs; everything below needs the database.
    await ensureSchema(env.DB);
    const s = services(env);

    // ---- One section of the game content, for phones: its things, properties and questions, and
    // the avatars («meta»: the avatars alone). Cached for good only when ?v= is the version served
    // now (the URL then names that exact content); anything else is not cached at all.
    const sectionPath = /^\/api\/content\/([a-z][a-z0-9_-]{0,30})$/.exec(path);
    if (sectionPath && req.method === 'GET') {
      await ensureContent(env.DB);
      if (!knownSection(sectionPath[1])) return json({ ok: false, error: 'قسم غير موجود' }, 404, { 'Cache-Control': 'no-store' });
      const { version, json: body } = sectionBundleJson(sectionPath[1]);
      const exact = url.searchParams.get('v') === String(version);
      return new Response(body, {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': exact ? 'public, max-age=31536000, immutable' : 'no-store',
          'X-Content-Version': String(version),
          'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
          ...SECURITY_HEADERS,
        },
      });
    }

    // ---- The whole game content (phones of older app versions) ----
    if (path === '/api/content' && req.method === 'GET') {
      // The version first (no JSON read): a phone that has it gets a 304 without the whole content being read.
      const etag = `"c${await s.content.version()}"`;
      if (req.headers.get('If-None-Match') === etag) return new Response(null, { status: 304, headers: { ETag: etag, ...SECURITY_HEADERS } });
      const pack = await s.content.get();
      return json(pack, 200, { ETag: etag, 'Cache-Control': 'no-cache' });
    }

    // ---- The look (season, base theme) for the guide pages, which run no game script (public/look.js) ----
    if (path === '/api/look' && req.method === 'GET') {
      return json({ ok: true, look: lookOf(await s.settings.get()) }, 200, { 'Cache-Control': 'public, max-age=60' });
    }

    // ---- Create a room: checks, then reserve a fresh code in its Durable Object ----
    if (path === '/api/rooms' && req.method === 'POST') {
      try {
        const settings = await s.settings.get();
        if (settings.maintenance) return json({ ok: false, error: 'اللعبة في صيانة قصيرة، جرّب بعد قليل' });
        const perIp = Number(env.ROOMS_PER_IP ?? 20);
        if (!(await s.limits.take(`rooms:${ip}`, perIp, ROOMS_WINDOW_MS))) return json({ ok: false, error: 'أنشأت غرف كثيرة، انتظر قليلاً' });
        let ownerEmail: string | undefined;
        if (settings.requireAccount) {
          const b = await readBody(req);
          const account = await s.accounts.fromToken(str(b.accountToken, 100));
          if (!account) throw new AccountError('سجّل دخولك بالبريد لإنشاء غرفة', 'unauthorized');
          await s.accounts.assertCanPlay(account.email);
          ownerEmail = account.email;
        }
        for (let attempt = 0; attempt < 10; attempt++) {
          const code = newCode();
          const res = await env.ROOMS.get(env.ROOMS.idFromName(code)).fetch('https://room/init', {
            method: 'POST',
            body: JSON.stringify({ code, ownerEmail }),
          });
          if (res.ok) return json({ ok: true, code });
          if (res.status !== 409) break;
        }
        return json({ ok: false, error: 'الخادم مشغول الآن، حاول بعد قليل' });
      } catch (err) {
        if (err instanceof AccountError) return json({ ok: false, error: err.message, code: err.code });
        console.error('create room failed', err);
        return json({ ok: false, error: 'حدث خطأ غير متوقع' });
      }
    }

    // ---- Account / payment events that do not belong to a room ----
    const rpc = path.match(/^\/api\/rpc\/([a-z:-]+)$/);
    if (rpc && req.method === 'POST') {
      const event = rpc[1];
      const limit = RPC_LIMITS[event];
      if (!limit) return json({ ok: false, error: 'طلب غير معروف' }, 404);
      if (!(await s.limits.take(`rpc:${event}:${ip}`, limit[0], limit[1]))) {
        return json({ ok: false, error: 'طلبات كثيرة، انتظر قليلاً', code: 'rate_limited' });
      }
      const p = await readBody(req);
      try {
        switch (event) {
          case 'app:config': {
            // Players' devices ask every few minutes: a cheap moment to notice a finished update.
            ctx.waitUntil(s.updates.settle().catch((err) => console.error('update settle failed', err)));
            const st = await s.settings.get();
            const pay = await s.payments();
            return json({
              ok: true,
              config: {
                requireAccount: st.requireAccount,
                freeGames: st.freeGames,
                paymentUrl: st.paymentUrl,
                priceLabel: st.priceLabel,
                announcement: st.announcement,
                maintenance: st.maintenance,
                checkout: pay.enabled(),
                offer: (({ packs, ...o }) => ({ ...o, packs: packs.filter((x) => packOnSale(st, x.section)) }))(publicOffer(st)),
                /** Free against subscriber, for the subscription page (/pricing). */
                tiers: publicTiers(st, (id) => sectionPlayable(id as SectionId), MAX_PLAYERS),
                look: lookOf(st),
                /** The phone app's in-app purchases (RevenueCat public keys; empty until set in the panel). */
                store: { apple: st.iapAppleKey ?? '', google: st.iapGoogleKey ?? '' },
              },
              /** The app version deployed now, the one every device must run, and the content version. */
              version: (await appVersion(env)).version,
              forceUpdateVersion: st.forceUpdateVersion,
              contentVersion: await s.content.version(),
              account: await withPacks(s, await s.accounts.fromToken(str(p.accountToken, 100))),
            });
          }
          case 'auth:request-code': {
            // The store reviewers' account (panel «📱 التطبيق» or REVIEW_LOGIN): its code is fixed, nothing to send.
            const reviewer = reviewLogin(env, await s.settings.get(), str(p.email, 254));
            if (reviewer) return json({ ok: true, email: reviewer.email });
            // Each email costs money and reputation with the mail provider: cap codes per IP per day.
            if (!(await s.limits.take(`codes-day:${ip}`, 15, 24 * 60 * 60_000))) {
              return json({ ok: false, error: 'طلبت رموزاً كثيرة اليوم، حاول غداً', code: 'rate_limited' });
            }
            const { email, code } = await s.accounts.requestCode(str(p.email, 254));
            await (await s.mailer()).sendLoginCode(email, code);
            return json({ ok: true, email });
          }
          case 'auth:verify': {
            const reviewer = reviewLogin(env, await s.settings.get(), str(p.email, 254));
            if (reviewer) {
              if (!sameText(str(p.code, 10), reviewer.code)) throw new AccountError('الرمز غير صحيح');
              const r = await s.accounts.signInReviewer(reviewer.email);
              return json({ ok: true, token: r.token, account: r.account });
            }
            const { token, account } = await s.accounts.verifyCode(str(p.email, 254), str(p.code, 10));
            return json({ ok: true, token, account });
          }
          case 'auth:logout': {
            await s.accounts.logout(str(p.accountToken, 100));
            return json({ ok: true });
          }
          case 'pay:checkout': {
            const account = await s.accounts.fromToken(str(p.accountToken, 100));
            if (!account) throw new AccountError('سجّل دخولك بالبريد أولاً', 'unauthorized');
            const { url: payUrl } = await (await s.payments()).checkout(account.email, url.origin, purchaseFrom(p));
            return json({ ok: true, url: payUrl });
          }
          case 'pay:coupon': {
            // Shows the price after a discount code before going to the payment page.
            const pay = await s.payments();
            const purchase = purchaseFrom(p);
            const what = pay.price(purchase);
            const code = String(purchase.coupon ?? '').trim().toUpperCase();
            if (!code) throw new PaymentError('اكتب كود الخصم');
            const c = await s.coupons.check(code, what.kind === 'pack' ? `pack:${what.item}` : what.item, Date.now());
            if ('error' in c) throw new PaymentError(c.error);
            const st = await s.settings.get();
            const priceMinor = discounted(what.priceMinor, c.percent);
            return json({ ok: true, percent: c.percent, priceMinor, price: priceText(priceMinor, st.currency) });
          }
          case 'contact:send': {
            // The «راسلنا» page. The owner's address stays on the server: the message is stored for
            // the admin panel and forwarded by email when mail is set up.
            if (str(p.website, 200)) return json({ ok: true }); // a hidden field only robots fill in
            const m = readContact(p);
            if (!(await s.limits.take(`contact-day:${ip}`, 10, 24 * 60 * 60_000)) || !(await s.limits.take('contact-day:all', 300, 24 * 60 * 60_000))) {
              return json({ ok: false, error: 'وصلتنا رسائل كثيرة اليوم، حاول غداً', code: 'rate_limited' });
            }
            const messages = new D1Messages(env.DB);
            const id = await messages.add(m);
            const st = await s.settings.get();
            if (st.contactEmail) {
              ctx.waitUntil(
                (async () => {
                  const mailer = await s.mailer();
                  if (!mailer.ready) return;
                  await mailer.sendContact(st.contactEmail, m, id);
                  await messages.markMailed(id);
                })().catch((err) => console.error('contact email failed', err instanceof Error ? err.message : err)),
              );
            }
            return json({ ok: true });
          }
          case 'app:identity': {
            // The account's anonymous id at RevenueCat (the app's in-app purchases are made under it).
            const account = await s.accounts.fromToken(str(p.accountToken, 100));
            if (!account) throw new AccountError('سجّل دخولك بالبريد أولاً', 'unauthorized');
            return json({ ok: true, appUserId: await new D1AppUsers(env.DB).idFor(account.email) });
          }
          case 'app:restore': {
            // «استعادة المشتريات»: give anything bought in the stores that has not reached this account yet.
            const account = await s.accounts.fromToken(str(p.accountToken, 100));
            if (!account) throw new AccountError('سجّل دخولك بالبريد أولاً', 'unauthorized');
            const users = new D1AppUsers(env.DB);
            const r = await syncPurchases({ env, settings: await s.settings.get(), payments: await s.payments(), users }, await users.idFor(account.email));
            return json({ ok: true, ...r, account: await withPacks(s, await s.accounts.view(account.email)) });
          }
          case 'account:delete': {
            // From the app (App Store rule): the account and its data, after the player confirmed.
            const account = await s.accounts.fromToken(str(p.accountToken, 100));
            if (!account) throw new AccountError('سجّل دخولك بالبريد أولاً', 'unauthorized');
            if (p.confirm !== 'حذف') throw new AccountError('اكتب «حذف» للتأكيد');
            const appUserId = await env.DB.prepare('SELECT id FROM app_users WHERE email = ?').bind(account.email).first<{ id: string }>();
            await deleteAccount(env.DB, account.email);
            if (appUserId) ctx.waitUntil(forgetAtRevenueCat(env, appUserId.id));
            return json({ ok: true });
          }
          case 'gift:redeem': {
            const account = await s.accounts.fromToken(str(p.accountToken, 100));
            if (!account) throw new AccountError('سجّل دخولك بالبريد أولاً', 'unauthorized');
            const r = await s.gifts.redeem(str(p.code, 40), account.email);
            if ('error' in r) throw new PaymentError(r.error);
            const after = await s.accounts.grantPaid(account.email, r.days);
            return json({ ok: true, days: r.days, account: await withPacks(s, after) });
          }
        }
      } catch (err) {
        if (err instanceof AccountError) return json({ ok: false, error: err.message, code: err.code });
        if (err instanceof PaymentError || err instanceof MailError || err instanceof ContactError) return json({ ok: false, error: err.message });
        console.error(`${event} failed`, err);
        return json({ ok: false, error: event.startsWith('pay:') ? 'تعذّر بدء الدفع، حاول لاحقاً' : 'حدث خطأ غير متوقع' });
      }
    }

    // ---- Tests only: run the renewal reminders now (as the hourly job would at `now`) ----
    if (path === '/api/test/reminders' && req.method === 'POST' && env.ALLOW_TEST_HOOKS === '1') {
      const b = await readBody(req);
      await sendReminders(env, Number(b.now) || Date.now(), true);
      return json({ ok: true });
    }

    // ---- Back from the payment page: confirm with the provider, then show the result ----
    if (path === '/pay/return' && req.method === 'GET') {
      const orderId = url.searchParams.get('order')?.slice(0, 64) ?? '';
      const q = url.searchParams;
      const hint = (q.get('session_id') ?? q.get('tap_id') ?? q.get('id') ?? '').slice(0, 128) || undefined;
      let status = 'failed';
      try {
        status = await (await s.payments()).confirm(orderId, hint);
      } catch (err) {
        if (!(err instanceof PaymentError)) console.error('payment return failed', err);
      }
      const to = status === 'paid' ? 'success' : status === 'pending' ? 'pending' : 'failed';
      let extra = '';
      if (status === 'paid') {
        const o = await s.orders.get(orderId);
        if (o?.kind === 'gift' && o.giftCode) extra = `&gift=${encodeURIComponent(o.giftCode)}`;
        else if (o?.kind === 'pack') extra = `&pack=${encodeURIComponent(o.item ?? '')}`;
      }
      return new Response(null, { status: 303, headers: { Location: `/?pay=${to}${extra}`, ...SECURITY_HEADERS } });
    }

    // ---- Provider notification: content not trusted, only says which order to re-check ----
    const hook = path.match(/^\/api\/pay\/webhook\/([a-z]+)$/);
    if (hook && req.method === 'POST') {
      const type = req.headers.get('content-type') ?? '';
      let payload: unknown = {};
      try {
        payload = type.includes('application/x-www-form-urlencoded')
          ? Object.fromEntries(new URLSearchParams(await req.text()))
          : await req.json();
      } catch {
        /* ignore bad bodies */
      }
      ctx.waitUntil(
        s.payments().then((p) => p.onWebhook(hook[1], payload)).catch((err) => console.error('webhook check failed', err instanceof Error ? err.message : err)),
      );
      return json({ received: true });
    }

    // ---- The phone app's purchases: RevenueCat reports each purchase and refund ----
    if (path === '/api/app/revenuecat' && req.method === 'POST') {
      if (!webhookAuthorized(req.headers.get('Authorization'), env.REVENUECAT_WEBHOOK_SECRET)) return json({ ok: false, error: 'unauthorized' }, 401);
      if (Number(req.headers.get('content-length') ?? 0) > 64_000) return json({ ok: false, error: 'too large' }, 413);
      let body: unknown = null;
      try {
        body = await req.json();
      } catch {
        return json({ ok: false, error: 'bad body' }, 400);
      }
      // Not in the background: a failure answers 500, so RevenueCat sends it again later.
      const result = await onRevenueCatWebhook({ env, settings: await s.settings.get(), payments: await s.payments(), users: new D1AppUsers(env.DB) }, body);
      return json({ ok: true, result });
    }

    // ---- Visitor count: each browser reports its first visit of the day (no cookie, nothing personal) ----
    if (path === '/api/visit' && req.method === 'POST') {
      if (await s.limits.take(`visit:${ip}`, 30, 24 * 60 * 60_000)) {
        const b = await readBody(req);
        ctx.waitUntil(new Stats(env.DB).visit(Date.now(), b.first === true).catch((err) => console.error('visit count failed', err)));
      }
      return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store', ...SECURITY_HEADERS } });
    }

    // ---- Sharing and invitations: counted events (no cookie, nothing personal) ----
    if (path === '/api/event' && req.method === 'POST') {
      const b = await readBody(req);
      const name = eventName(b.name, b.source);
      if (name && (await s.limits.take(`event:${ip}`, 200, 24 * 60 * 60_000))) {
        ctx.waitUntil(new Stats(env.DB).event(name, Date.now()).catch((err) => console.error('event count failed', err)));
      }
      return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store', ...SECURITY_HEADERS } });
    }

    // ---- TV pairing: the TV shows a number, the room's host links it from the game ----
    if (path === '/api/screens' && req.method === 'POST') {
      if (!(await s.limits.take(`screen-pair:${ip}`, 30, 10 * 60_000))) return json({ ok: false, error: 'طلبات كثيرة، انتظر قليلاً' }, 429);
      try {
        return json({ ok: true, ...(await new D1Screens(env.DB).create()) }, 200, { 'Cache-Control': 'no-store' });
      } catch (err) {
        if (err instanceof PairError) return json({ ok: false, error: err.message }, 503);
        throw err;
      }
    }
    const pairPoll = path.match(/^\/api\/screens\/(\d{4})$/);
    if (pairPoll && req.method === 'GET') {
      try {
        const room = await new D1Screens(env.DB).poll(pairPoll[1], url.searchParams.get('key') ?? '');
        return json({ ok: true, room }, 200, { 'Cache-Control': 'no-store' });
      } catch (err) {
        if (err instanceof PairError) return json({ ok: false, expired: true }, 410, { 'Cache-Control': 'no-store' });
        throw err;
      }
    }

    // ---- First-run set-up wizard (/setup), like a CMS installer ----
    if (path === '/api/setup/status' && req.method === 'GET') {
      const [mode, version, st] = await Promise.all([s.auth.mode(), appVersion(env), s.settings.get()]);
      return json(
        {
          ok: true,
          installed: mode !== 'none',
          // Everything the wizard did for the owner, shown as a checklist.
          checks: { database: true, tables: await s.content.hasTable(), rooms: !!env.ROOMS, assets: version.version !== 'dev' },
          version: version.version,
          origin: url.origin,
          siteUrl: st.siteUrl,
        },
        200,
        { 'Cache-Control': 'no-store' },
      );
    }
    if (path === '/api/setup/install' && req.method === 'POST') {
      if (!(await s.limits.take(`setup:${ip}`, 10, 10 * 60_000))) return json({ ok: false, error: 'محاولات كثيرة، انتظر قليلاً' }, 429);
      if ((await s.auth.mode()) !== 'none') return json({ ok: false, error: 'اللعبة مثبّتة مسبقاً. ادخل من لوحة التحكم /admin' }, 409);
      const b = await readBody(req);
      const patch: Record<string, unknown> = {
        siteUrl: b.siteUrl ?? '',
        contactEmail: b.contactEmail ?? '',
        requireAccount: b.requireAccount === true,
        freeGames: b.freeGames ?? 3,
        mailProvider: b.mailProvider === 'resend' ? 'resend' : 'none',
        mailApiKey: b.mailApiKey ?? '',
        mailFrom: b.mailFrom ?? '',
      };
      try {
        validate(patch, await s.settings.get()); // check everything before saving anything
        if (!(await s.auth.install(String(b.password ?? '')))) {
          return json({ ok: false, error: 'اللعبة مثبّتة مسبقاً. ادخل من لوحة التحكم /admin' }, 409);
        }
        await s.settings.update(patch);
        return json({ ok: true, token: await createSession(env.DB) });
      } catch (err) {
        if (err instanceof SettingsError || err instanceof AuthError) return json({ ok: false, error: err.message }, 400);
        throw err;
      }
    }

    // ---- Admin panel API ----
    if (path.startsWith('/api/admin/')) {
      return handleAdmin(req, path.slice('/api/admin'.length), {
        db: env.DB,
        auth: s.auth,
        settings: s.settings,
        accounts: s.accounts,
        orders: s.orders,
        packs: s.packs,
        coupons: s.coupons,
        gifts: s.gifts,
        live: s.live,
        limits: s.limits,
        payments: s.payments,
        content: s.content,
        rooms: env.ROOMS,
        appVersion: () => appVersion(env),
        mailer: s.mailer,
        updates: s.updates,
        appVars: { reviewLogin: !!env.REVIEW_LOGIN?.trim(), appleTeamId: !!env.APPLE_TEAM_ID?.trim(), androidCert: !!env.ANDROID_CERT_SHA256?.trim() },
        footballAi: async () => {
          const st = await s.settings.get();
          const testing = env.ALLOW_TEST_HOOKS === '1';
          return makeFootballAi(
            { claudeModel: st.claudeModel, claudeKey: st.footballAiEngine === 'claude' ? st.claudeApiKey : '' },
            { claudeBaseUrl: testing ? env.ANTHROPIC_API_BASE || undefined : undefined },
          );
        },
        wikidataApiBase: env.ALLOW_TEST_HOOKS === '1' && env.WIKIDATA_API_BASE ? env.WIKIDATA_API_BASE : undefined,
        ip,
      });
    }

    if (path.startsWith('/api/')) return json({ ok: false, error: 'غير موجود' }, 404);

    // Anything else is the game's static files (SPA fallback is configured in wrangler.jsonc).
    return env.ASSETS.fetch(req);
  },

  /** Daily tidy-up: expired rate-limit windows and admin sessions. */
  async scheduled(event: ScheduledController, env: Env) {
    await ensureSchema(env.DB);
    // Hourly: finish or time out updates, and start one scheduled for tonight (00:xx UTC = 3 AM Riyadh).
    await services(env).updates.runScheduled(new Date(event.scheduledTime).getUTCHours()).catch((err) => console.error('updates cron failed', err));
    await sendReminders(env).catch((err) => console.error('renewal reminders failed', err));
    await new D1RateLimit(env.DB).sweep();
    await env.DB.prepare('DELETE FROM admin_sessions WHERE expires < ?').bind(Date.now()).run();
    await env.DB.prepare('DELETE FROM login_codes WHERE expires < ?').bind(Date.now()).run();
    await new D1Screens(env.DB).sweep();
    await env.DB.prepare('DELETE FROM rooms WHERE updated_at < ?').bind(Date.now() - 4 * 60 * 60 * 1000).run();
    await new Stats(env.DB).sweep(Date.now());
  },
};

export default worker satisfies ExportedHandler<Env>;
