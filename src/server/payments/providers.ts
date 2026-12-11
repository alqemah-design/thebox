// Payment providers: create a hosted checkout page, and ask the provider whether a payment succeeded.
// Payments are never trusted from what the browser or a webhook says: we always fetch the payment
// from the provider's API with our secret key and check status, amount and currency.

export type ProviderId = 'moyasar' | 'tap' | 'stripe';

export interface ProviderConfig {
  secretKey: string;
  /** Override the API address (tests only). */
  apiBase?: string;
}

export interface CheckoutRequest {
  orderId: string;
  email: string;
  amountMinor: number;
  currency: string;
  description: string;
  /** Where the provider sends the player back after paying. */
  returnUrl: string;
  /** Where the player goes if they cancel. */
  cancelUrl: string;
  /** Where the provider posts payment notifications. */
  webhookUrl: string;
}

export interface Verification {
  paid: boolean;
  amountMinor: number;
  currency: string;
  /** Our order id, read back from the provider's metadata. */
  orderId?: string;
  status: string;
  /** The provider says the payment was refunded in full (Moyasar reports it; Tap and Stripe keep
   *  refunds elsewhere, so the owner records those with «استرجاع» in the panel). */
  refunded?: boolean;
}

export interface PaymentProvider {
  id: ProviderId;
  name: string;
  createCheckout(req: CheckoutRequest): Promise<{ providerRef: string; url: string }>;
  verify(providerRef: string): Promise<Verification>;
  /** A harmless authenticated request that tells whether the key works. */
  testConnection(): Promise<{ ok: boolean; message: string }>;
  /** Our order id and/or the provider's payment id from a webhook body (not trusted: only used to look up). */
  refsFromWebhook(body: unknown): { orderId?: string; providerRef?: string };
}

export class PaymentError extends Error {}

type Fetch = typeof fetch;

/** Digits after the decimal point for each currency (ISO 4217). */
const DECIMALS: Record<string, number> = { KWD: 3, BHD: 3, OMR: 3, JOD: 3, JPY: 0 };
export const SUPPORTED_CURRENCIES = ['SAR', 'AED', 'KWD', 'BHD', 'QAR', 'OMR', 'JOD', 'EGP', 'USD', 'EUR'];
export const decimalsOf = (currency: string) => DECIMALS[currency.toUpperCase()] ?? 2;
export const toMinor = (major: number, currency: string) => Math.round(major * 10 ** decimalsOf(currency));
export const toMajor = (minor: number, currency: string) => minor / 10 ** decimalsOf(currency);

async function readJson(res: Response): Promise<Record<string, any>> {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { raw: text.slice(0, 200) };
  }
}

/** Turn an HTTP failure into a clear Arabic message (without echoing secrets). */
function failure(provider: string, status: number, body: Record<string, any>): PaymentError {
  if (status === 401 || status === 403) return new PaymentError(`${provider}: المفتاح السري غير صحيح أو لا يملك الصلاحية`);
  const detail = body?.message ?? body?.error?.message ?? body?.errors?.[0]?.description ?? '';
  return new PaymentError(`${provider}: رفض الطلب (${status})${detail ? `: ${String(detail).slice(0, 160)}` : ''}`);
}

async function testWith(provider: string, doFetch: () => Promise<Response>) {
  try {
    const res = await doFetch();
    if (res.status === 401 || res.status === 403) return { ok: false, message: `${provider}: المفتاح السري مرفوض` };
    if (res.status >= 500) return { ok: false, message: `${provider}: خطأ عند مزوّد الدفع (${res.status})، جرّب لاحقاً` };
    return { ok: true, message: `${provider}: الاتصال يعمل والمفتاح مقبول ✅` };
  } catch {
    return { ok: false, message: `${provider}: تعذّر الوصول لخادم الدفع (تحقق من اتصال الخادم بالإنترنت)` };
  }
}

/* ---------------- Moyasar (Saudi Arabia): hosted invoices ---------------- */

export function moyasar(cfg: ProviderConfig, f: Fetch = fetch): PaymentProvider {
  const base = cfg.apiBase ?? 'https://api.moyasar.com/v1';
  // btoa instead of Buffer so this runs on Cloudflare Workers too (keys are plain ASCII).
  const auth = { Authorization: `Basic ${btoa(`${cfg.secretKey}:`)}` };
  return {
    id: 'moyasar',
    name: 'Moyasar',
    async createCheckout(r) {
      const res = await f(`${base}/invoices`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: r.amountMinor,
          currency: r.currency,
          description: r.description,
          callback_url: r.webhookUrl,
          success_url: r.returnUrl,
          back_url: r.cancelUrl,
          metadata: { order_id: r.orderId, email: r.email },
        }),
      });
      const body = await readJson(res);
      if (!res.ok || !body.id || !body.url) throw failure('Moyasar', res.status, body);
      return { providerRef: String(body.id), url: String(body.url) };
    },
    async verify(ref) {
      const res = await f(`${base}/invoices/${encodeURIComponent(ref)}`, { headers: auth });
      const body = await readJson(res);
      if (!res.ok) throw failure('Moyasar', res.status, body);
      return {
        paid: body.status === 'paid',
        amountMinor: Number(body.amount),
        currency: String(body.currency ?? '').toUpperCase(),
        orderId: body.metadata?.order_id,
        status: String(body.status),
        ...(body.status === 'refunded' ? { refunded: true } : {}),
      };
    },
    testConnection: () => testWith('Moyasar', () => f(`${base}/invoices?page=1`, { headers: auth })),
    refsFromWebhook(body: any) {
      const obj = body?.data ?? body;
      return { orderId: obj?.metadata?.order_id, providerRef: obj?.invoice_id ?? obj?.id };
    },
  };
}

/* ---------------- Tap Payments (Gulf): hosted charges ---------------- */

export function tap(cfg: ProviderConfig, f: Fetch = fetch): PaymentProvider {
  const base = cfg.apiBase ?? 'https://api.tap.company/v2';
  const auth = { Authorization: `Bearer ${cfg.secretKey}` };
  return {
    id: 'tap',
    name: 'Tap',
    async createCheckout(r) {
      const res = await f(`${base}/charges`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: toMajor(r.amountMinor, r.currency),
          currency: r.currency,
          customer_initiated: true,
          threeDSecure: true,
          save_card: false,
          description: r.description,
          metadata: { order_id: r.orderId },
          reference: { transaction: r.orderId, order: r.orderId },
          receipt: { email: true, sms: false },
          customer: { first_name: r.email.split('@')[0].slice(0, 30) || 'Player', email: r.email },
          source: { id: 'src_all' },
          post: { url: r.webhookUrl },
          redirect: { url: r.returnUrl },
        }),
      });
      const body = await readJson(res);
      const url = body?.transaction?.url;
      if (!res.ok || !body.id || !url) throw failure('Tap', res.status, body);
      return { providerRef: String(body.id), url: String(url) };
    },
    async verify(ref) {
      const res = await f(`${base}/charges/${encodeURIComponent(ref)}`, { headers: auth });
      const body = await readJson(res);
      if (!res.ok) throw failure('Tap', res.status, body);
      const currency = String(body.currency ?? '').toUpperCase();
      return {
        paid: body.status === 'CAPTURED',
        amountMinor: toMinor(Number(body.amount), currency),
        currency,
        orderId: body.metadata?.order_id ?? body.reference?.order,
        status: String(body.status),
      };
    },
    testConnection: () =>
      testWith('Tap', () => f(`${base}/charges/list`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ limit: 1 }) })),
    refsFromWebhook(body: any) {
      return { orderId: body?.metadata?.order_id ?? body?.reference?.order, providerRef: body?.id };
    },
  };
}

/* ---------------- Stripe (international): Checkout Sessions ---------------- */

export function stripe(cfg: ProviderConfig, f: Fetch = fetch): PaymentProvider {
  const base = cfg.apiBase ?? 'https://api.stripe.com/v1';
  const auth = { Authorization: `Bearer ${cfg.secretKey}` };
  return {
    id: 'stripe',
    name: 'Stripe',
    async createCheckout(r) {
      const form = new URLSearchParams({
        mode: 'payment',
        success_url: `${r.returnUrl}${r.returnUrl.includes('?') ? '&' : '?'}session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: r.cancelUrl,
        customer_email: r.email,
        client_reference_id: r.orderId,
        'metadata[order_id]': r.orderId,
        'line_items[0][quantity]': '1',
        'line_items[0][price_data][currency]': r.currency.toLowerCase(),
        'line_items[0][price_data][unit_amount]': String(r.amountMinor),
        'line_items[0][price_data][product_data][name]': r.description,
      });
      const res = await f(`${base}/checkout/sessions`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      });
      const body = await readJson(res);
      if (!res.ok || !body.id || !body.url) throw failure('Stripe', res.status, body);
      return { providerRef: String(body.id), url: String(body.url) };
    },
    async verify(ref) {
      const res = await f(`${base}/checkout/sessions/${encodeURIComponent(ref)}`, { headers: auth });
      const body = await readJson(res);
      if (!res.ok) throw failure('Stripe', res.status, body);
      return {
        paid: body.payment_status === 'paid',
        amountMinor: Number(body.amount_total),
        currency: String(body.currency ?? '').toUpperCase(),
        orderId: body.metadata?.order_id ?? body.client_reference_id,
        status: String(body.payment_status),
      };
    },
    testConnection: () => testWith('Stripe', () => f(`${base}/balance`, { headers: auth })),
    refsFromWebhook(body: any) {
      const obj = body?.data?.object;
      return { orderId: obj?.metadata?.order_id ?? obj?.client_reference_id, providerRef: obj?.object === 'checkout.session' ? obj?.id : undefined };
    },
  };
}

export const PROVIDERS: Record<ProviderId, { name: string; make: (cfg: ProviderConfig, f?: Fetch) => PaymentProvider }> = {
  moyasar: { name: 'Moyasar', make: moyasar },
  tap: { name: 'Tap', make: tap },
  stripe: { name: 'Stripe', make: stripe },
};
