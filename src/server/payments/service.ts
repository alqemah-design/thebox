// Orders: create a checkout for a signed-in account, then confirm it by asking the provider.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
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

export class OrderStore {
  private orders: Record<string, Order> = {};

  constructor(private file: string | null) {
    if (file) {
      try {
        this.orders = JSON.parse(readFileSync(file, 'utf8'));
      } catch {
        /* no orders yet */
      }
    }
  }

  private save() {
    if (!this.file) return;
    mkdirSync(path.dirname(this.file), { recursive: true });
    writeFileSync(`${this.file}.tmp`, JSON.stringify(this.orders, null, 1), { mode: 0o600 });
    renameSync(`${this.file}.tmp`, this.file);
  }

  get(id: string): Order | undefined {
    return this.orders[id];
  }
  byProviderRef(ref: string): Order | undefined {
    return Object.values(this.orders).find((o) => o.providerRef === ref);
  }
  put(o: Order) {
    this.orders[o.orderId] = o;
    this.save();
  }
  recent(limit = 100): Order[] {
    return Object.values(this.orders).sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
  }
  summary() {
    const paid = Object.values(this.orders).filter((o) => o.status === 'paid');
    const byCurrency: Record<string, number> = {};
    for (const o of paid) byCurrency[o.currency] = (byCurrency[o.currency] ?? 0) + o.amountMinor;
    return { paidCount: paid.length, pendingCount: Object.values(this.orders).filter((o) => o.status === 'pending').length, revenueMinor: byCurrency };
  }
}

export interface PaymentsDeps {
  orders: OrderStore;
  settings: () => PaymentSettings;
  /** Activates the subscription; must be safe to call once per paid order. */
  grant: (email: string, days: number) => void;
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
    const orderId = `ord_${randomBytes(12).toString('hex')}`;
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
    this.d.orders.put({ ...order, providerRef });
    return { url, orderId };
  }

  /**
   * Ask the provider about this order and activate the subscription if it is paid in full.
   * Safe to call many times (return page, webhook, retries): the subscription is granted once.
   */
  async confirm(orderId: string, providerRefHint?: string): Promise<Order['status']> {
    const order = this.d.orders.get(orderId);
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
      this.d.orders.put({ ...order, providerRef: ref, status: failed ? 'failed' : 'pending', note });
      return failed ? 'failed' : 'pending';
    }
    // Mark paid before granting so a parallel confirmation cannot grant twice.
    this.d.orders.put({ ...order, providerRef: ref, status: 'paid', paidAt: this.now(), note: undefined });
    this.d.grant(order.email, order.days);
    return 'paid';
  }

  /** A webhook arrived: find our order from its body, then confirm by asking the provider. */
  async onWebhook(providerId: string, body: unknown): Promise<void> {
    if (!(providerId in PROVIDERS)) return;
    const refs = PROVIDERS[providerId as ProviderId].make({ secretKey: '' }).refsFromWebhook(body);
    const order = (refs.orderId && this.d.orders.get(refs.orderId)) || (refs.providerRef && this.d.orders.byProviderRef(refs.providerRef)) || undefined;
    if (!order || order.provider !== providerId) return;
    await this.confirm(order.orderId, refs.providerRef);
  }
}
