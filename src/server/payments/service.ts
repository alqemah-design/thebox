// Orders: create a checkout for a signed-in account, then confirm it by asking the provider.
// Runs on Node and on Cloudflare Workers (no Node-only modules here).
import { PaymentError, PROVIDERS, type PaymentProvider, type ProviderId } from './providers';

export interface Order {
  orderId: string;
  email: string;
  provider: ProviderId;
  providerRef: string | null;
  amountMinor: number;
  currency: string;
  days: number;
  status: 'pending' | 'paid' | 'failed';
  createdAt: number;
  paidAt: number | null;
  /** Last reason a confirmation did not go through (for the admin panel). */
  note?: string;
}

export interface PaymentSettings {
  paymentProvider: 'none' | ProviderId;
  paymentSecretKey: string;
  priceMinor: number;
  currency: string;
  paymentDescription: string;
  subscriptionDays: number;
  siteUrl: string;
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

  /** Online payment is ready: a provider, its secret key and a price are set. */
  enabled(): boolean {
    return !!this.provider() && this.d.settings().priceMinor > 0;
  }

  webhookUrl(): string {
    const s = this.d.settings();
    return `${s.siteUrl.replace(/\/+$/, '')}/api/pay/webhook/${s.paymentProvider}`;
  }

  /** Start a payment for this account and return the provider's payment page. */
  async checkout(email: string, origin?: string): Promise<{ url: string; orderId: string }> {
    const s = this.d.settings();
    const provider = this.provider();
    if (!provider || s.priceMinor <= 0) throw new PaymentError('الدفع الإلكتروني غير مفعّل بعد');
    const site = (s.siteUrl || origin || '').replace(/\/+$/, '');
    if (!site) throw new PaymentError('رابط الموقع غير مضبوط في لوحة التحكم');
    const orderId = `ord_${randomHex(12)}`;
    const order: Order = {
      orderId, email, provider: provider.id, providerRef: null, amountMinor: s.priceMinor, currency: s.currency,
      days: s.subscriptionDays, status: 'pending', createdAt: this.now(), paidAt: null,
    };
    const { providerRef, url } = await provider.createCheckout({
      orderId,
      email,
      amountMinor: s.priceMinor,
      currency: s.currency,
      description: s.paymentDescription || 'اشتراك لعبة الصندوق',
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
    if (order.status === 'paid') return 'paid';
    const ref = order.providerRef ?? providerRefHint;
    if (!ref) return order.status;
    // Verified with the provider that created the order, using the secret key saved in the panel.
    const s = this.d.settings();
    const provider = PROVIDERS[order.provider].make({ secretKey: s.paymentSecretKey, apiBase: this.d.apiBase }, this.d.fetch);
    const v = await provider.verify(ref);
    const matches = v.paid && v.amountMinor === order.amountMinor && v.currency === order.currency && (!v.orderId || v.orderId === order.orderId);
    if (!matches) {
      const note = v.paid ? `المبلغ أو العملة أو رقم الطلب لا يطابق (${v.amountMinor} ${v.currency})` : `الحالة عند المزوّد: ${v.status}`;
      const failed = ['failed', 'CANCELLED', 'DECLINED', 'FAILED', 'expired', 'VOID'].includes(v.status) || (v.paid && !matches);
      await this.d.orders.put({ ...order, providerRef: ref, status: failed ? 'failed' : 'pending', note });
      return failed ? 'failed' : 'pending';
    }
    // Mark paid before granting so a parallel confirmation cannot grant twice.
    if (this.d.orders.markPaidOnce) {
      if (!(await this.d.orders.markPaidOnce(order.orderId, ref, this.now()))) return 'paid';
    } else {
      await this.d.orders.put({ ...order, providerRef: ref, status: 'paid', paidAt: this.now(), note: undefined });
    }
    await this.d.grant(order.email, order.days);
    return 'paid';
  }

  /** A webhook arrived: find our order from its body, then confirm by asking the provider. */
  async onWebhook(providerId: string, body: unknown): Promise<void> {
    if (!(providerId in PROVIDERS)) return;
    const refs = PROVIDERS[providerId as ProviderId].make({ secretKey: '' }).refsFromWebhook(body);
    const order = (refs.orderId && (await this.d.orders.get(refs.orderId))) || (refs.providerRef && (await this.d.orders.byProviderRef(refs.providerRef))) || undefined;
    if (!order || order.provider !== providerId) return;
    await this.confirm(order.orderId, refs.providerRef);
  }
}
