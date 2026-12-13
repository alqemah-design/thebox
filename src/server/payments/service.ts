// Orders: create a checkout for a signed-in account, then confirm it by asking the provider.
// Runs on Node and on Cloudflare Workers (no Node-only modules here).
import { PACK_SECTIONS, PLAN_DAYS, PLAN_IDS, PLAN_NAMES, discounted, packsOf, plansOf, vatInside, type OfferSettings, type PlanId } from '../plans';
import { PaymentError, PROVIDERS, toMinor, type PaymentProvider, type ProviderId } from './providers';
import { storeOrderId, type StoreId, type StoreProduct } from './store';

export type PurchaseKind = 'plan' | 'pack' | 'gift';

export interface Order {
  orderId: string;
  email: string;
  /** A payment provider (website), or the App Store / Google Play (the phone app). */
  provider: ProviderId | StoreId;
  providerRef: string | null;
  amountMinor: number;
  currency: string;
  /** Days of subscription (a plan, or a gift's plan); 0 for a section pack. */
  days: number;
  status: 'pending' | 'paid' | 'failed' | 'refunded';
  createdAt: number;
  paidAt: number | null;
  /** Last reason a confirmation did not go through (for the admin panel). */
  note?: string;
  /** What was bought. Orders from before plans have none: a subscription of `days`. */
  kind?: PurchaseKind;
  /** Plan id (night, week, month, year) or, for a pack, the section id. */
  item?: string;
  coupon?: string | null;
  discountMinor?: number;
  /** VAT inside amountMinor (0 when the tax is off). */
  vatMinor?: number;
  /** The code a paid gift order produced. */
  giftCode?: string | null;
  refundedAt?: number | null;
}

export interface PaymentSettings extends Partial<Omit<OfferSettings, 'priceMinor' | 'currency'>> {
  paymentProvider: 'none' | ProviderId;
  paymentSecretKey: string;
  priceMinor: number;
  currency: string;
  paymentDescription: string;
  subscriptionDays: number;
  siteUrl: string;
}

/** What a player asks to buy. Default: the month plan. */
export interface Purchase {
  kind?: PurchaseKind;
  item?: string;
  coupon?: string;
}

/** Discount codes (D1). */
export interface CouponRepo {
  /** The percent off for this code and item, or an error message. */
  check(code: string, item: string, now: number): Promise<{ percent: number } | { error: string }>;
  /** Count one use (after a payment). */
  use(code: string): Promise<void>;
}

/** Where orders are kept. Methods may be sync (file) or async (D1); the service awaits them. */
export interface OrderRepo {
  get(id: string): Order | undefined | Promise<Order | undefined>;
  byProviderRef(ref: string): Order | undefined | Promise<Order | undefined>;
  put(o: Order): void | Promise<void>;
  /**
   * Optional atomic "mark paid if not paid yet" (D1). Returns false if another request got there
   * first. Without it the service relies on the single-process check below (Node server).
   */
  markPaidOnce?(orderId: string, providerRef: string, paidAt: number): Promise<boolean>;
  /** Optional atomic "mark refunded if paid" (D1); false when it already was. */
  markRefundedOnce?(orderId: string, at: number): Promise<boolean>;
}

/** Random hex id from the Web Crypto API (Node 20+ and Workers). */
function randomHex(bytes: number): string {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface PaymentsDeps {
  orders: OrderRepo;
  settings: () => PaymentSettings;
  /** Activates the subscription; must be safe to call once per paid order. */
  grant: (email: string, days: number) => unknown;
  /** Gives the account a section for good (pack orders). */
  grantPack?: (email: string, section: string, orderId: string) => unknown;
  /** Makes a gift code for a paid gift order and returns it. */
  makeGift?: (order: Order) => Promise<string>;
  /** Tells the buyer their gift code (email). Failures are logged, the code stays on the order. */
  sendGift?: (email: string, code: string, planName: string) => Promise<unknown>;
  /** Takes back what a refunded order gave. */
  revoke?: (order: Order) => Promise<unknown>;
  coupons?: CouponRepo;
  /** Whether a section's pack may be sold now (the section is locked to subscribers). Absent: always. */
  packOnSale?: (section: string) => boolean;
  /** Optional fetch replacement (tests) and API address override. */
  fetch?: typeof fetch;
  apiBase?: string;
  now?: () => number;
}

export class Payments {
  constructor(private d: PaymentsDeps) {}

  private now() {
    return (this.d.now ?? Date.now)();
  }

  /** The provider configured in the admin panel, or null when online payment is off. */
  provider(): PaymentProvider | null {
    const s = this.d.settings();
    if (s.paymentProvider === 'none' || !s.paymentSecretKey) return null;
    return PROVIDERS[s.paymentProvider].make({ secretKey: s.paymentSecretKey, apiBase: this.d.apiBase }, this.d.fetch);
  }

  /** Online payment is ready: a provider, its secret key and at least one plan with a price. */
  enabled(): boolean {
    const plans = plansOf(this.offer());
    return !!this.provider() && PLAN_IDS.some((id) => plans[id].enabled && plans[id].priceMinor > 0);
  }

  private offer(): OfferSettings {
    const s = this.d.settings();
    return {
      plans: s.plans ?? null, packs: s.packs ?? null, priceMinor: s.priceMinor, currency: s.currency,
      vatEnabled: !!s.vatEnabled, vatRate: s.vatRate ?? 0, vatNote: s.vatNote ?? '', giftsEnabled: s.giftsEnabled !== false,
    };
  }

  /** What this purchase costs and grants, from the settings (never from the player's device). */
  price(p: Purchase = {}): { kind: PurchaseKind; item: string; priceMinor: number; days: number; label: string } {
    const o = this.offer();
    const kind = p.kind ?? 'plan';
    if (kind === 'pack') {
      const id = String(p.item ?? '');
      const pack = (PACK_SECTIONS as readonly string[]).includes(id) ? packsOf(o)[id] : null;
      if (!pack?.enabled || pack.priceMinor <= 0 || this.d.packOnSale?.(id) === false) throw new PaymentError('هذه الباقة غير متاحة للشراء');
      return { kind, item: id, priceMinor: pack.priceMinor, days: 0, label: id === 'harmony' ? 'صناديق التناغم' : 'باقة قسم' };
    }
    if (kind !== 'plan' && kind !== 'gift') throw new PaymentError('نوع شراء غير معروف');
    if (kind === 'gift' && !o.giftsEnabled) throw new PaymentError('الإهداء غير متاح حالياً');
    const id = (p.item ?? 'month') as PlanId;
    const plan = (PLAN_IDS as readonly string[]).includes(id) ? plansOf(o)[id] : null;
    if (!plan?.enabled || plan.priceMinor <= 0) throw new PaymentError('هذه الخطة غير متاحة للشراء');
    return { kind, item: id, priceMinor: plan.priceMinor, days: PLAN_DAYS[id], label: `${kind === 'gift' ? 'هدية: ' : ''}اشتراك ${PLAN_NAMES[id]}` };
  }

  webhookUrl(): string {
    const s = this.d.settings();
    return `${s.siteUrl.replace(/\/+$/, '')}/api/pay/webhook/${s.paymentProvider}`;
  }

  /** Start a payment for this account and return the provider's payment page. */
  async checkout(email: string, origin?: string, purchase: Purchase = {}): Promise<{ url: string; orderId: string }> {
    const s = this.d.settings();
    const provider = this.provider();
    if (!provider) throw new PaymentError('الدفع الإلكتروني غير مفعّل بعد');
    const site = (s.siteUrl || origin || '').replace(/\/+$/, '');
    if (!site) throw new PaymentError('رابط الموقع غير مضبوط في لوحة التحكم');
    const what = this.price(purchase);
    let coupon: string | null = null;
    let amountMinor = what.priceMinor;
    const code = String(purchase.coupon ?? '').trim().toUpperCase();
    if (code) {
      if (!this.d.coupons) throw new PaymentError('كود الخصم غير صالح');
      const c = await this.d.coupons.check(code, what.kind === 'pack' ? `pack:${what.item}` : what.item, this.now());
      if ('error' in c) throw new PaymentError(c.error);
      coupon = code;
      amountMinor = discounted(what.priceMinor, c.percent);
    }
    const orderId = `ord_${randomHex(12)}`;
    const order: Order = {
      orderId, email, provider: provider.id, providerRef: null, amountMinor, currency: s.currency,
      days: what.days, status: 'pending', createdAt: this.now(), paidAt: null,
      kind: what.kind, item: what.item, coupon, discountMinor: what.priceMinor - amountMinor, vatMinor: vatInside(amountMinor, this.offer()),
    };
    const { providerRef, url } = await provider.createCheckout({
      orderId,
      email,
      amountMinor,
      currency: s.currency,
      description: `${s.paymentDescription || 'اشتراك لعبة الصندوق'} (${what.label})`.slice(0, 120),
      returnUrl: `${site}/pay/return?order=${orderId}`,
      cancelUrl: `${site}/?pay=cancelled`,
      webhookUrl: `${site}/api/pay/webhook/${provider.id}`,
    });
    await this.d.orders.put({ ...order, providerRef });
    return { url, orderId };
  }

  /**
   * Ask the provider about this order and activate the subscription if it is paid in full.
   * Safe to call many times (return page, webhook, retries): the subscription is granted once.
   */
  async confirm(orderId: string, providerRefHint?: string): Promise<Order['status']> {
    const order = await this.d.orders.get(orderId);
    if (!order) throw new PaymentError('طلب غير معروف');
    if (order.status === 'paid') {
      // A paid gift whose code could not be made (a failure after payment): make it now.
      if (order.kind === 'gift' && !order.giftCode) await this.giveGift(order);
      return 'paid';
    }
    const ref = order.providerRef ?? providerRefHint;
    if (!ref || !(order.provider in PROVIDERS)) return order.status; // store orders are paid when made
    const providerId = order.provider as ProviderId;
    // Verified with the provider that created the order, using the secret key saved in the panel.
    const s = this.d.settings();
    const provider = PROVIDERS[providerId].make({ secretKey: s.paymentSecretKey, apiBase: this.d.apiBase }, this.d.fetch);
    const v = await provider.verify(ref);
    const matches = v.paid && v.amountMinor === order.amountMinor && v.currency === order.currency && (!v.orderId || v.orderId === order.orderId);
    if (!matches) {
      const note = v.paid ? `المبلغ أو العملة أو رقم الطلب لا يطابق (${v.amountMinor} ${v.currency})` : `الحالة عند المزوّد: ${v.status}`;
      const failed = ['failed', 'CANCELLED', 'DECLINED', 'FAILED', 'expired', 'VOID'].includes(v.status) || (v.paid && !matches);
      await this.d.orders.put({ ...order, providerRef: ref, status: failed ? 'failed' : 'pending', note });
      return failed ? 'failed' : 'pending';
    }
    // Mark paid before granting so a parallel confirmation cannot grant twice.
    const paid: Order = { ...order, providerRef: ref, status: 'paid', paidAt: this.now(), note: undefined };
    if (this.d.orders.markPaidOnce) {
      if (!(await this.d.orders.markPaidOnce(order.orderId, ref, paid.paidAt!))) return 'paid';
    } else {
      await this.d.orders.put(paid);
    }
    await this.fulfil(paid);
    return 'paid';
  }

  /** Give what a just-paid order bought (called once per order). */
  private async fulfil(order: Order) {
    if (order.kind === 'pack') await this.d.grantPack?.(order.email, order.item ?? '', order.orderId);
    else if (order.kind === 'gift') await this.giveGift(order);
    else await this.d.grant(order.email, order.days);
    if (order.coupon) await this.d.coupons?.use(order.coupon);
  }

  /** The code of a paid gift order: made once (makeGift returns the order's code if it exists), saved and emailed. */
  private async giveGift(order: Order) {
    if (!this.d.makeGift) throw new PaymentError('الإهداء غير متاح');
    const code = await this.d.makeGift(order);
    await this.d.orders.put({ ...order, status: 'paid', giftCode: code, paidAt: order.paidAt ?? this.now() });
    const name = PLAN_NAMES[order.item as PlanId] ?? '';
    await this.d.sendGift?.(order.email, code, name).catch((err) => console.error('gift email failed', err instanceof Error ? err.message : err));
  }

  /**
   * The money went back (the provider says so, or the owner pressed «استرجاع»): take back what the
   * order gave. Safe to call twice.
   */
  async refund(orderId: string): Promise<Order> {
    const order = await this.d.orders.get(orderId);
    if (!order) throw new PaymentError('طلب غير معروف');
    if (order.status !== 'paid') throw new PaymentError(order.status === 'refunded' ? 'هذا الطلب مسترجع من قبل' : 'الطلب غير مدفوع');
    const at = this.now();
    if (this.d.orders.markRefundedOnce) {
      if (!(await this.d.orders.markRefundedOnce(orderId, at))) return order;
    } else await this.d.orders.put({ ...order, status: 'refunded', refundedAt: at });
    await this.d.revoke?.(order);
    return { ...order, status: 'refunded', refundedAt: at };
  }

  /**
   * A purchase in the phone app (App Store / Google Play, confirmed by RevenueCat): record it as a paid
   * order and give what it bought, like a web payment. The same transaction is given once, however many
   * times it is reported (webhook retries, «استعادة المشتريات»). Test purchases are recorded at 0.
   */
  async grantStore(p: {
    store: StoreId; transactionId: string; email: string; product: StoreProduct;
    price: number | null; currency: string | null; at: number; sandbox: boolean;
  }): Promise<'granted' | 'already'> {
    const orderId = storeOrderId(p.store, p.transactionId);
    if (await this.d.orders.get(orderId)) return 'already';
    const currency = p.currency || this.d.settings().currency;
    const amountMinor = p.sandbox || p.price === null ? 0 : toMinor(p.price, currency);
    const order: Order = {
      orderId, email: p.email, provider: p.store, providerRef: p.transactionId, amountMinor, currency,
      days: p.product.days, status: 'pending', createdAt: p.at, paidAt: null,
      kind: p.product.kind, item: p.product.item, coupon: null, discountMinor: 0, vatMinor: vatInside(amountMinor, this.offer()),
      note: p.sandbox ? 'شراء تجريبي (sandbox)' : undefined,
    };
    await this.d.orders.put(order);
    const paid: Order = { ...order, status: 'paid', paidAt: this.now() };
    if (this.d.orders.markPaidOnce) {
      if (!(await this.d.orders.markPaidOnce(orderId, p.transactionId, paid.paidAt!))) return 'already';
      if (p.sandbox) await this.d.orders.put({ ...paid, note: order.note });
    } else await this.d.orders.put(paid);
    await this.fulfil(paid);
    return 'granted';
  }

  /** The store refunded a purchase: take back what it gave (once). */
  async refundStore(store: StoreId, transactionId: string): Promise<boolean> {
    const order = await this.d.orders.get(storeOrderId(store, transactionId));
    if (!order || order.status !== 'paid') return false;
    await this.refund(order.orderId);
    return true;
  }

  /** A webhook arrived: find our order from its body, then confirm by asking the provider. */
  async onWebhook(providerId: string, body: unknown): Promise<void> {
    if (!(providerId in PROVIDERS)) return;
    const refs = PROVIDERS[providerId as ProviderId].make({ secretKey: '' }).refsFromWebhook(body);
    const order = (refs.orderId && (await this.d.orders.get(refs.orderId))) || (refs.providerRef && (await this.d.orders.byProviderRef(refs.providerRef))) || undefined;
    if (!order || order.provider !== providerId) return;
    if (order.status === 'paid' && order.providerRef) {
      // A paid order's provider writes again: maybe a refund. Ask the provider, not the body.
      const s = this.d.settings();
      const v = await PROVIDERS[order.provider as ProviderId].make({ secretKey: s.paymentSecretKey, apiBase: this.d.apiBase }, this.d.fetch).verify(order.providerRef);
      if (v.refunded) await this.refund(order.orderId);
      return;
    }
    await this.confirm(order.orderId, refs.providerRef);
  }
}
