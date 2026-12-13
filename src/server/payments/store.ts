// In-app purchases of the phone app (App Store and Google Play, through RevenueCat).
// Pure (no storage, no network): which plan or pack a store product is, what a RevenueCat webhook asks
// for, and what RevenueCat's customer record lists. The Worker (src/worker/app.ts) does the rest with
// the same payment service as the website, so a store purchase grants exactly what a web payment does.
import { PACK_SECTIONS, PLAN_DAYS, PLAN_IDS, packsOf, plansOf, type OfferSettings } from '../plans';

export type StoreId = 'app_store' | 'play_store';
export const STORE_NAMES: Record<StoreId, string> = { app_store: 'App Store', play_store: 'Google Play' };

/** What a store product gives, from the product ids the owner typed for each plan and pack. */
export interface StoreProduct {
  kind: 'plan' | 'pack';
  /** Plan id (night, week, month, year) or the section id of a pack. */
  item: string;
  days: number;
}

/**
 * The plan or pack sold as `productId` in this store. A plan or pack turned off later still matches:
 * what a player already paid for is always given.
 */
export function storeProduct(s: Pick<OfferSettings, 'plans' | 'packs' | 'priceMinor' | 'currency'>, store: StoreId, productId: string): StoreProduct | null {
  const id = String(productId ?? '').trim();
  if (!id) return null;
  const field = store === 'app_store' ? 'apple' : 'google';
  // Google Play subscriptions arrive as "product:base-plan"; the owner may have typed either.
  const same = (typed: string) => !!typed && (typed === id || (store === 'play_store' && typed === id.split(':')[0]));
  const plans = plansOf(s);
  for (const p of PLAN_IDS) if (same(plans[p][field])) return { kind: 'plan', item: p, days: PLAN_DAYS[p] };
  const packs = packsOf(s);
  for (const p of PACK_SECTIONS) if (same(packs[p][field])) return { kind: 'pack', item: p, days: 0 };
  return null;
}

/** "APP_STORE" (webhooks) or "app_store" (customer records) → our id; other stores are not ours. */
export function storeOf(raw: unknown): StoreId | null {
  const s = String(raw ?? '').toLowerCase();
  return s === 'app_store' ? 'app_store' : s === 'play_store' ? 'play_store' : null;
}

/** Our order id for a store transaction: the same transaction always gives the same order (granted once). */
export function storeOrderId(store: StoreId, transactionId: string): string {
  const clean = String(transactionId).replace(/[^A-Za-z0-9._:-]/g, '').slice(0, 56);
  return `${store === 'app_store' ? 'ios' : 'gp'}_${clean}`;
}

/** The webhook carries the secret the owner typed in RevenueCat ("Authorization header value"). */
export function webhookAuthorized(header: string | null, secret: string | undefined): boolean {
  if (!secret || !header) return false;
  const given = header.replace(/^Bearer\s+/i, '').trim();
  const want = secret.replace(/^Bearer\s+/i, '').trim();
  if (!want || given.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= given.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}

/** A store purchase to grant (or take back). */
export interface StoreTransaction {
  store: StoreId;
  transactionId: string;
  appUserId: string;
  productId: string;
  /** Price in the buyer's currency (major units), when known. */
  price: number | null;
  currency: string | null;
  at: number;
  /** A test purchase (TestFlight, the App Review team, Play testers): given, but recorded at 0. */
  sandbox: boolean;
}

export type WebhookAction =
  | { do: 'grant'; tx: StoreTransaction }
  | { do: 'refund'; store: StoreId; transactionId: string }
  | { do: 'ignore'; reason: string };

const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * What a RevenueCat webhook asks for. One-time purchases (packs; plans sold as non-renewing or
 * one-time products) arrive as NON_RENEWING_PURCHASE; a plan sold as a renewing subscription arrives
 * as INITIAL_PURCHASE then RENEWAL (each grants the plan's days once). A refund arrives as a
 * CANCELLATION whose reason is CUSTOMER_SUPPORT.
 */
export function webhookAction(body: unknown): WebhookAction {
  const ev = (body as { event?: Record<string, unknown> } | null)?.event;
  if (!ev || typeof ev !== 'object') return { do: 'ignore', reason: 'no event' };
  const type = str(ev.type);
  if (type === 'TEST') return { do: 'ignore', reason: 'test' };
  const store = storeOf(ev.store);
  if (!store) return { do: 'ignore', reason: `store ${str(ev.store) || '?'}` };
  const transactionId = str(ev.transaction_id);
  if (!transactionId) return { do: 'ignore', reason: 'no transaction' };
  if (type === 'CANCELLATION') {
    return str(ev.cancel_reason) === 'CUSTOMER_SUPPORT' ? { do: 'refund', store, transactionId } : { do: 'ignore', reason: 'cancelled renewal' };
  }
  if (type !== 'NON_RENEWING_PURCHASE' && type !== 'INITIAL_PURCHASE' && type !== 'RENEWAL') return { do: 'ignore', reason: type || 'unknown' };
  const appUserId = str(ev.app_user_id);
  if (!appUserId) return { do: 'ignore', reason: 'no user' };
  return {
    do: 'grant',
    tx: {
      store,
      transactionId,
      appUserId,
      productId: str(ev.product_id),
      price: num(ev.price_in_purchased_currency),
      currency: str(ev.currency) || null,
      at: num(ev.purchased_at_ms) ?? Date.now(),
      sandbox: str(ev.environment) === 'SANDBOX',
    },
  };
}

/**
 * One-time purchases in RevenueCat's customer record (GET /v1/subscribers/{id}): used by
 * «استعادة المشتريات» to give anything a missed webhook did not.
 */
export function customerPurchases(body: unknown, appUserId: string): StoreTransaction[] {
  const sub = (body as { subscriber?: { non_subscriptions?: Record<string, unknown[]> } } | null)?.subscriber;
  const out: StoreTransaction[] = [];
  for (const [productId, list] of Object.entries(sub?.non_subscriptions ?? {})) {
    for (const raw of Array.isArray(list) ? list : []) {
      const t = raw as Record<string, unknown>;
      const store = storeOf(t.store);
      const transactionId = str(t.store_transaction_id) || str(t.id);
      if (!store || !transactionId) continue;
      const at = Date.parse(str(t.purchase_date));
      out.push({ store, transactionId, appUserId, productId, price: null, currency: null, at: Number.isFinite(at) ? at : Date.now(), sandbox: t.is_sandbox === true });
    }
  }
  return out;
}
