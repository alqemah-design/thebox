// The phone app: store products, RevenueCat webhooks and customer records, store purchases through the
// payment service, invite links, and deleting an account.
import { describe, expect, it } from 'vitest';
import { Payments, type Order } from '../src/server/payments/service';
import { customerPurchases, storeOrderId, storeProduct, webhookAction, webhookAuthorized } from '../src/server/payments/store';
import { D1AppUsers, deleteAccount } from '../src/worker/appAccounts';
import { API_ORIGIN, SITE_ORIGIN, isApp, platform, roomFromLink, wsUrl } from '../client/src/platform';
import { withMigrations } from './helpers/sqliteD1';
import { androidPrints, appleTeam, reviewLogin, type AppVars as Env } from '../src/server/appKeys';
import { DEFAULTS, SettingsError, validate } from '../src/server/settingsCore';

const offer = {
  plans: { month: { enabled: true, priceMinor: 2900, apple: 'fun.albox.month', google: 'month' }, year: { enabled: false, priceMinor: 14900, apple: 'fun.albox.year', google: 'year' } },
  packs: { football: { enabled: true, priceMinor: 1900, apple: 'fun.albox.football', google: 'football' } },
  priceMinor: 0,
  currency: 'SAR',
};

const event = (over: Record<string, unknown>) => ({
  api_version: '1.0',
  event: {
    type: 'NON_RENEWING_PURCHASE', id: 'evt1', app_user_id: 'u_1', product_id: 'fun.albox.month', store: 'APP_STORE',
    transaction_id: '2000000123', price_in_purchased_currency: 29.99, currency: 'SAR', purchased_at_ms: 1_700_000_000_000, environment: 'PRODUCTION',
    ...over,
  },
});

describe('store products', () => {
  it('finds the plan or pack of a product id in each store', () => {
    expect(storeProduct(offer, 'app_store', 'fun.albox.month')).toEqual({ kind: 'plan', item: 'month', days: 30 });
    expect(storeProduct(offer, 'play_store', 'month')).toEqual({ kind: 'plan', item: 'month', days: 30 });
    // Google Play subscriptions come as "product:base-plan".
    expect(storeProduct(offer, 'play_store', 'month:monthly')).toEqual({ kind: 'plan', item: 'month', days: 30 });
    expect(storeProduct(offer, 'app_store', 'fun.albox.football')).toEqual({ kind: 'pack', item: 'football', days: 0 });
    // A plan turned off later still gives what was paid for.
    expect(storeProduct(offer, 'app_store', 'fun.albox.year')).toEqual({ kind: 'plan', item: 'year', days: 365 });
    // The other store's id, an unknown id, an empty id.
    expect(storeProduct(offer, 'app_store', 'month')).toBeNull();
    expect(storeProduct(offer, 'app_store', 'something')).toBeNull();
    expect(storeProduct(offer, 'app_store', '')).toBeNull();
  });

  it('one order id per store transaction', () => {
    expect(storeOrderId('app_store', '2000000123')).toBe('ios_2000000123');
    expect(storeOrderId('play_store', 'GPA.1234-5678-9012-34567')).toBe('gp_GPA.1234-5678-9012-34567');
    expect(storeOrderId('app_store', 'a b/c;"d')).toBe('ios_abcd');
  });
});

describe('RevenueCat webhook', () => {
  it('checks the secret header', () => {
    expect(webhookAuthorized('s3cret-value', 's3cret-value')).toBe(true);
    expect(webhookAuthorized('Bearer s3cret-value', 's3cret-value')).toBe(true);
    expect(webhookAuthorized('s3cret-valuX', 's3cret-value')).toBe(false);
    expect(webhookAuthorized(null, 's3cret-value')).toBe(false);
    // No secret set on the server: nothing is accepted.
    expect(webhookAuthorized('anything', undefined)).toBe(false);
    expect(webhookAuthorized('', '')).toBe(false);
  });

  it('a purchase to give', () => {
    const a = webhookAction(event({}));
    expect(a).toEqual({
      do: 'grant',
      tx: { store: 'app_store', transactionId: '2000000123', appUserId: 'u_1', productId: 'fun.albox.month', price: 29.99, currency: 'SAR', at: 1_700_000_000_000, sandbox: false },
    });
    for (const type of ['INITIAL_PURCHASE', 'RENEWAL']) expect(webhookAction(event({ type })).do).toBe('grant');
    expect(webhookAction(event({ environment: 'SANDBOX' }))).toMatchObject({ do: 'grant', tx: { sandbox: true } });
    expect(webhookAction(event({ store: 'PLAY_STORE' }))).toMatchObject({ tx: { store: 'play_store' } });
  });

  it('a refund, and what is ignored', () => {
    expect(webhookAction(event({ type: 'CANCELLATION', cancel_reason: 'CUSTOMER_SUPPORT' }))).toEqual({ do: 'refund', store: 'app_store', transactionId: '2000000123' });
    expect(webhookAction(event({ type: 'CANCELLATION', cancel_reason: 'UNSUBSCRIBE' })).do).toBe('ignore');
    expect(webhookAction(event({ type: 'TEST' }))).toEqual({ do: 'ignore', reason: 'test' });
    expect(webhookAction(event({ type: 'EXPIRATION' })).do).toBe('ignore');
    expect(webhookAction(event({ store: 'STRIPE' })).do).toBe('ignore');
    expect(webhookAction(event({ transaction_id: '' })).do).toBe('ignore');
    expect(webhookAction(event({ app_user_id: '' })).do).toBe('ignore');
    expect(webhookAction(null).do).toBe('ignore');
    expect(webhookAction({ event: 'x' }).do).toBe('ignore');
  });

  it('one-time purchases in a customer record', () => {
    const record = {
      subscriber: {
        non_subscriptions: {
          'fun.albox.football': [{ id: 'rc1', store_transaction_id: '2000000999', store: 'app_store', purchase_date: '2026-12-01T10:00:00Z', is_sandbox: true }],
          month: [{ id: 'rc2', store_transaction_id: 'GPA.1', store: 'play_store', purchase_date: 'bad' }, { id: 'rc3', store: 'stripe' }],
        },
        subscriptions: { anything: {} },
      },
    };
    const list = customerPurchases(record, 'u_9');
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ store: 'app_store', transactionId: '2000000999', productId: 'fun.albox.football', appUserId: 'u_9', sandbox: true, at: Date.parse('2026-12-01T10:00:00Z') });
    expect(list[1]).toMatchObject({ store: 'play_store', transactionId: 'GPA.1', productId: 'month', sandbox: false });
    expect(customerPurchases({}, 'u_9')).toEqual([]);
    expect(customerPurchases(null, 'u_9')).toEqual([]);
  });
});

describe('store purchases through the payment service', () => {
  const setup = () => {
    const orders = new Map<string, Order>();
    const granted: [string, number][] = [];
    const packs: string[] = [];
    const revoked: string[] = [];
    const pay = new Payments({
      orders: { get: (id) => orders.get(id), byProviderRef: () => undefined, put: (o) => void orders.set(o.orderId, o) },
      settings: () => ({ paymentProvider: 'none', paymentSecretKey: '', priceMinor: 0, currency: 'SAR', paymentDescription: '', subscriptionDays: 30, siteUrl: '', vatEnabled: true, vatRate: 15 }),
      grant: (email, days) => granted.push([email, days]),
      grantPack: (email, section) => void packs.push(`${email}:${section}`),
      revoke: async (o) => void revoked.push(o.orderId),
      now: () => 42,
    });
    return { pay, orders, granted, packs, revoked };
  };
  const month = { kind: 'plan' as const, item: 'month', days: 30 };

  it('gives a plan once per transaction, records the price and the VAT inside it', async () => {
    const { pay, orders, granted } = setup();
    const p = { store: 'app_store' as const, transactionId: 't1', email: 'a@x.com', product: month, price: 29.99, currency: 'SAR', at: 7, sandbox: false };
    expect(await pay.grantStore(p)).toBe('granted');
    expect(await pay.grantStore(p)).toBe('already');
    expect(granted).toEqual([['a@x.com', 30]]);
    expect(orders.get('ios_t1')).toMatchObject({ provider: 'app_store', status: 'paid', amountMinor: 2999, currency: 'SAR', kind: 'plan', item: 'month', days: 30, createdAt: 7, paidAt: 42, vatMinor: 391 });
    // A store order is paid when made: confirming it does not ask a payment provider.
    expect(await pay.confirm('ios_t1')).toBe('paid');
  });

  it('a test purchase is given but recorded at 0', async () => {
    const { pay, orders, granted } = setup();
    await pay.grantStore({ store: 'play_store', transactionId: 'GPA.9', email: 'b@x.com', product: month, price: 29.99, currency: 'SAR', at: 1, sandbox: true });
    expect(granted).toEqual([['b@x.com', 30]]);
    expect(orders.get('gp_GPA.9')).toMatchObject({ amountMinor: 0, note: 'شراء تجريبي (sandbox)' });
  });

  it('a pack, then its refund', async () => {
    const { pay, orders, packs, revoked } = setup();
    await pay.grantStore({ store: 'app_store', transactionId: 't2', email: 'c@x.com', product: { kind: 'pack', item: 'football', days: 0 }, price: null, currency: null, at: 1, sandbox: false });
    expect(packs).toEqual(['c@x.com:football']);
    expect(orders.get('ios_t2')).toMatchObject({ amountMinor: 0, currency: 'SAR', kind: 'pack', item: 'football' });
    expect(await pay.refundStore('app_store', 't2')).toBe(true);
    expect(revoked).toEqual(['ios_t2']);
    expect(orders.get('ios_t2')?.status).toBe('refunded');
    expect(await pay.refundStore('app_store', 't2')).toBe(false);
    expect(await pay.refundStore('app_store', 'unknown')).toBe(false);
  });
});

describe('accounts at RevenueCat, and deleting an account', () => {
  const db = () => withMigrations('0001_init.sql', '0011_plans.sql', '0014_app.sql');

  it('one random id per account, never the email', async () => {
    const d = db();
    const users = new D1AppUsers(d as never, () => 5);
    const id = await users.idFor('sara@example.com');
    expect(id).toMatch(/^u_[0-9a-f]{24}$/);
    expect(await users.idFor('sara@example.com')).toBe(id);
    expect(await users.idFor('fahad@example.com')).not.toBe(id);
    expect(await users.emailFor(id)).toBe('sara@example.com');
    expect(await users.emailFor('u_unknown')).toBeNull();
  });

  it('deletes the account and what is kept about it; payment records stay without the email', async () => {
    const d = db();
    const email = 'sara@example.com';
    d.exec(`
      INSERT INTO accounts (email, created_at, games_started, paid_until) VALUES ('${email}', 1, 3, 9999999999999), ('other@example.com', 1, 0, NULL);
      INSERT INTO sessions (token_hash, email, created_at) VALUES ('h1', '${email}', 1), ('h2', 'other@example.com', 1);
      INSERT INTO login_codes (email, code_hash, expires, sent_at, attempts) VALUES ('${email}', 'c', 1, 1, 0);
      INSERT INTO account_packs (email, section, order_id, granted_at) VALUES ('${email}', 'football', 'o1', 1);
      INSERT INTO account_reminders (email, paid_until) VALUES ('${email}', 1);
      INSERT INTO orders (order_id, email, provider, provider_ref, amount_minor, currency, days, status, created_at, paid_at) VALUES ('o1', '${email}', 'app_store', 't', 1900, 'SAR', 0, 'paid', 1, 1);
      INSERT INTO gift_codes (code, plan_id, days, order_id, buyer_email, created_at, redeemed_by) VALUES ('G1', 'month', 30, 'o2', '${email}', 1, '${email}');
    `);
    await new D1AppUsers(d as never).idFor(email);
    await deleteAccount(d as never, email);
    const count = (sql: string) => (d.raw.prepare(sql).get() as { n: number }).n;
    for (const t of ['accounts', 'sessions', 'login_codes', 'account_packs', 'account_reminders', 'app_users']) {
      expect(count(`SELECT COUNT(*) AS n FROM ${t} WHERE email = '${email}'`), t).toBe(0);
    }
    expect(count(`SELECT COUNT(*) AS n FROM gift_codes WHERE buyer_email = '${email}' OR redeemed_by = '${email}'`)).toBe(0);
    const order = d.raw.prepare("SELECT email, amount_minor FROM orders WHERE order_id = 'o1'").get() as { email: string; amount_minor: number };
    expect(order.email).toMatch(/^deleted-[0-9a-f]{16}$/);
    expect(order.amount_minor).toBe(1900);
    // Other accounts are untouched.
    expect(count("SELECT COUNT(*) AS n FROM accounts WHERE email = 'other@example.com'")).toBe(1);
    expect(count("SELECT COUNT(*) AS n FROM sessions WHERE email = 'other@example.com'")).toBe(1);
  });
});

describe('the app in the browser code', () => {
  it('the website stays the website', () => {
    expect(platform).toBe('web');
    expect(isApp).toBe(false);
    // The website talks to its own address (no `location` here, so the fallback is the public one).
    expect(API_ORIGIN).toBe(SITE_ORIGIN);
  });

  it('invite links open their room', () => {
    expect(roomFromLink('https://albox.fun/?room=abcd')).toBe('ABCD');
    expect(roomFromLink('https://www.albox.fun/?room=WXYZ&ref=share')).toBe('WXYZ');
    expect(roomFromLink('https://albox.fun/')).toBeNull();
    expect(roomFromLink('https://albox.fun/?room=AB')).toBeNull();
    expect(roomFromLink('https://evil.example/?room=ABCD')).toBeNull();
    expect(roomFromLink('not a link')).toBeNull();
  });

  it('room sockets follow the server address', () => {
    expect(wsUrl('AB CD')).toBe(`${API_ORIGIN.replace(/^http/, 'ws')}/ws?code=AB%20CD`);
  });
});

describe('the phone app values from the panel («📱 التطبيق»), else the server variables', () => {
  const FP = Array.from({ length: 32 }, (_, i) => (i * 7 + 16).toString(16).toUpperCase().padStart(2, '0').slice(-2)).join(':');
  const none = { reviewEmail: '', reviewCode: '', appleTeamId: '', androidCertSha256: '' };
  const env = { REVIEW_LOGIN: 'review@albox.fun:111111', APPLE_TEAM_ID: 'ABCDE12345', ANDROID_CERT_SHA256: FP } as unknown as Env;

  it('accepts only valid values, tidied', () => {
    const s = validate({ reviewEmail: ' Store@AlBox.fun ', reviewCode: '135790', appleTeamId: 'zyxwv98765', androidCertSha256: `${FP.replace(/:/g, '').toLowerCase()}\n${FP}` }, DEFAULTS);
    expect([s.reviewEmail, s.reviewCode, s.appleTeamId, s.androidCertSha256]).toEqual(['store@albox.fun', '135790', 'ZYXWV98765', `${FP},${FP}`]);
    expect(() => validate({ reviewEmail: 'not-an-email' }, DEFAULTS)).toThrow(SettingsError);
    expect(() => validate({ reviewCode: '12345' }, DEFAULTS)).toThrow(SettingsError);
    expect(() => validate({ appleTeamId: 'ABC' }, DEFAULTS)).toThrow(SettingsError);
    expect(() => validate({ androidCertSha256: `${FP}, AB:CD` }, DEFAULTS)).toThrow(SettingsError);
    expect(validate({ appleTeamId: '', androidCertSha256: '', reviewEmail: '', reviewCode: '' }, s)).toMatchObject(none);
  });

  it('the panel wins; empty falls back to the server variables', () => {
    const panel = { reviewEmail: 'store@albox.fun', reviewCode: '135790', appleTeamId: 'ZYXWV98765', androidCertSha256: FP.split(':').reverse().join(':') };
    expect(appleTeam(env, panel)).toBe('ZYXWV98765');
    expect(appleTeam(env, none)).toBe('ABCDE12345');
    expect(appleTeam({} as Env, none)).toBe('');
    expect(androidPrints(env, panel)).toEqual([panel.androidCertSha256]);
    expect(androidPrints(env, none)).toEqual([FP]);
    expect(reviewLogin(env, panel, 'STORE@albox.fun')).toEqual({ email: 'store@albox.fun', code: '135790' });
    expect(reviewLogin(env, panel, 'review@albox.fun')).toBeNull();
    expect(reviewLogin(env, none, 'review@albox.fun')).toEqual({ email: 'review@albox.fun', code: '111111' });
    expect(reviewLogin(env, { ...panel, reviewCode: '' }, 'review@albox.fun')).toEqual({ email: 'review@albox.fun', code: '111111' });
    expect(reviewLogin({} as Env, none, 'review@albox.fun')).toBeNull();
  });
});
