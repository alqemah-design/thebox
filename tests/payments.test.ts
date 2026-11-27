import { describe, expect, it, vi } from 'vitest';
import { moyasar, stripe, tap, toMinor } from '../src/server/payments/providers';
import { OrderStore } from '../src/server/payments/fileStore';
import { Payments, type PaymentSettings } from '../src/server/payments/service';

type Call = { url: string; init: RequestInit };
const fakeFetch = (reply: (c: Call) => { status?: number; body: unknown }) => {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit = {}) => {
    const c = { url: String(url), init };
    calls.push(c);
    const r = reply(c);
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { f, calls };
};
const req = {
  orderId: 'ord_1', email: 'a@b.co', amountMinor: 1900, currency: 'SAR', description: 'اشتراك',
  returnUrl: 'https://g.example/pay/return?order=ord_1', cancelUrl: 'https://g.example/?pay=cancelled', webhookUrl: 'https://g.example/api/pay/webhook/x',
};

describe('currency units', () => {
  it('handles 2- and 3-decimal currencies', () => {
    expect(toMinor(19, 'SAR')).toBe(1900);
    expect(toMinor(19.99, 'USD')).toBe(1999);
    expect(toMinor(5, 'KWD')).toBe(5000);
  });
});

describe('Moyasar', () => {
  it('creates an invoice with basic auth and the amount in halalas', async () => {
    const { f, calls } = fakeFetch(() => ({ body: { id: 'inv_1', url: 'https://checkout.moyasar.com/invoices/inv_1', status: 'initiated' } }));
    const out = await moyasar({ secretKey: 'sk_test_abc' }, f).createCheckout(req);
    expect(out).toEqual({ providerRef: 'inv_1', url: 'https://checkout.moyasar.com/invoices/inv_1' });
    expect(calls[0].url).toBe('https://api.moyasar.com/v1/invoices');
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from('sk_test_abc:').toString('base64')}`);
    const body = JSON.parse(String(calls[0].init.body));
    expect(body).toMatchObject({ amount: 1900, currency: 'SAR', success_url: req.returnUrl, callback_url: req.webhookUrl, metadata: { order_id: 'ord_1' } });
  });
  it('reads a paid invoice', async () => {
    const { f } = fakeFetch(() => ({ body: { id: 'inv_1', status: 'paid', amount: 1900, currency: 'SAR', metadata: { order_id: 'ord_1' } } }));
    expect(await moyasar({ secretKey: 'k' }, f).verify('inv_1')).toEqual({ paid: true, amountMinor: 1900, currency: 'SAR', orderId: 'ord_1', status: 'paid' });
  });
  it('reports a rejected key clearly, without echoing it', async () => {
    const { f } = fakeFetch(() => ({ status: 401, body: { message: 'Invalid authorization credentials' } }));
    await expect(moyasar({ secretKey: 'sk_live_secret' }, f).createCheckout(req)).rejects.toThrow('المفتاح السري');
    const t = await moyasar({ secretKey: 'sk_live_secret' }, f).testConnection();
    expect(t.ok).toBe(false);
    expect(t.message).not.toContain('sk_live_secret');
  });
});

describe('Tap', () => {
  it('creates a charge in major units with a redirect and a post url', async () => {
    const { f, calls } = fakeFetch(() => ({ body: { id: 'chg_1', transaction: { url: 'https://tap.example/pay' } } }));
    const out = await tap({ secretKey: 'sk_test_t' }, f).createCheckout(req);
    expect(out.providerRef).toBe('chg_1');
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer sk_test_t');
    const body = JSON.parse(String(calls[0].init.body));
    expect(body).toMatchObject({ amount: 19, currency: 'SAR', source: { id: 'src_all' }, redirect: { url: req.returnUrl }, post: { url: req.webhookUrl } });
  });
  it('only CAPTURED counts as paid', async () => {
    const { f } = fakeFetch(() => ({ body: { id: 'chg_1', status: 'INITIATED', amount: 19, currency: 'SAR', metadata: { order_id: 'ord_1' } } }));
    expect((await tap({ secretKey: 'k' }, f).verify('chg_1')).paid).toBe(false);
  });
});

describe('Stripe', () => {
  it('creates a Checkout Session (form encoded) and verifies payment_status', async () => {
    const { f, calls } = fakeFetch((c) =>
      c.init.method === 'POST'
        ? { body: { id: 'cs_1', url: 'https://checkout.stripe.com/c/cs_1' } }
        : { body: { id: 'cs_1', payment_status: 'paid', amount_total: 1900, currency: 'sar', metadata: { order_id: 'ord_1' } } });
    const p = stripe({ secretKey: 'sk_test_s' }, f);
    await p.createCheckout(req);
    const form = new URLSearchParams(String(calls[0].init.body));
    expect(form.get('line_items[0][price_data][unit_amount]')).toBe('1900');
    expect(form.get('line_items[0][price_data][currency]')).toBe('sar');
    expect(form.get('success_url')).toContain('{CHECKOUT_SESSION_ID}');
    expect(await p.verify('cs_1')).toMatchObject({ paid: true, amountMinor: 1900, currency: 'SAR', orderId: 'ord_1' });
  });
});

describe('payment service', () => {
  const settings: PaymentSettings = {
    paymentProvider: 'moyasar', paymentSecretKey: 'sk_test_x', priceMinor: 1900, currency: 'SAR',
    paymentDescription: 'اشتراك', subscriptionDays: 30, siteUrl: 'https://g.example',
  };
  const setup = (invoice: Record<string, unknown>) => {
    const grant = vi.fn();
    const { f } = fakeFetch((c) =>
      c.init.method === 'POST' ? { body: { id: 'inv_1', url: 'https://pay.example/inv_1' } } : { body: invoice });
    const orders = new OrderStore(null);
    const payments = new Payments({ orders, settings: () => settings, grant, fetch: f });
    return { grant, orders, payments };
  };

  it('a paid order grants the subscription exactly once', async () => {
    const { grant, payments } = setup({ status: 'paid', amount: 1900, currency: 'SAR', metadata: {} });
    const { orderId, url } = await payments.checkout('a@b.co');
    expect(url).toBe('https://pay.example/inv_1');
    // The return page, the webhook and a retry all arrive:
    expect(await payments.confirm(orderId)).toBe('paid');
    expect(await payments.confirm(orderId)).toBe('paid');
    await payments.onWebhook('moyasar', { id: 'inv_1' });
    expect(grant).toHaveBeenCalledTimes(1);
    expect(grant).toHaveBeenCalledWith('a@b.co', 30);
  });
  it('a wrong amount or currency is not accepted', async () => {
    const { grant, payments, orders } = setup({ status: 'paid', amount: 100, currency: 'SAR', metadata: {} });
    const { orderId } = await payments.checkout('a@b.co');
    expect(await payments.confirm(orderId)).toBe('failed');
    expect(orders.get(orderId)!.note).toContain('لا يطابق');
    expect(grant).not.toHaveBeenCalled();
  });
  it("another order's payment cannot be reused", async () => {
    const { grant, payments } = setup({ status: 'paid', amount: 1900, currency: 'SAR', metadata: { order_id: 'ord_other' } });
    const { orderId } = await payments.checkout('a@b.co');
    expect(await payments.confirm(orderId)).toBe('failed');
    expect(grant).not.toHaveBeenCalled();
  });
  it('an unpaid invoice stays pending', async () => {
    const { grant, payments } = setup({ status: 'initiated', amount: 1900, currency: 'SAR', metadata: {} });
    const { orderId } = await payments.checkout('a@b.co');
    expect(await payments.confirm(orderId)).toBe('pending');
    expect(grant).not.toHaveBeenCalled();
  });
  it('forged webhooks do nothing: unknown orders are ignored and known ones are re-checked', async () => {
    const { grant, payments } = setup({ status: 'initiated', amount: 1900, currency: 'SAR', metadata: {} });
    await payments.onWebhook('moyasar', { id: 'inv_fake', status: 'paid', metadata: { order_id: 'ord_fake' } });
    const { orderId } = await payments.checkout('a@b.co');
    await payments.onWebhook('moyasar', { id: 'inv_1', status: 'paid', metadata: { order_id: orderId } }); // body says paid, provider says not
    await payments.onWebhook('evil', { id: 'inv_1' });
    expect(grant).not.toHaveBeenCalled();
  });
  it('is off until provider, key and price are set', () => {
    const p = new Payments({ orders: new OrderStore(null), settings: () => ({ ...settings, paymentSecretKey: '' }), grant: vi.fn() });
    expect(p.enabled()).toBe(false);
  });
});
