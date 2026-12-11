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

describe('plans, packs, gifts, coupons and refunds', () => {
  const base: PaymentSettings = {
    paymentProvider: 'moyasar', paymentSecretKey: 'sk_test_x', priceMinor: 0, currency: 'SAR',
    paymentDescription: 'اشتراك', subscriptionDays: 30, siteUrl: 'https://g.example',
    plans: null, packs: { artists: { enabled: true, priceMinor: 1500, apple: '', google: '' } }, giftsEnabled: true, vatEnabled: true, vatRate: 15, vatNote: 'شامل الضريبة',
  };
  const setup = (over: Partial<PaymentSettings> = {}, invoice: (body: Record<string, unknown>) => Record<string, unknown> = (b) => ({ status: 'paid', amount: b.amount, currency: 'SAR', metadata: {} })) => {
    let lastAmount = 0;
    const { f, calls } = fakeFetch((c) => {
      if (c.init.method === 'POST') {
        lastAmount = Number(JSON.parse(String(c.init.body)).amount);
        return { body: { id: `inv_${calls.length}`, url: 'https://pay.example/x' } };
      }
      return { body: invoice({ amount: lastAmount }) };
    });
    const orders = new OrderStore(null);
    const grant = vi.fn(), grantPack = vi.fn(), sendGift = vi.fn(async (_e: string, _c: string, _n: string) => undefined), revoke = vi.fn(async (_o: unknown) => undefined);
    const makeGift = vi.fn(async () => 'GIFT-AAAA-BBBB');
    const used: string[] = [];
    const coupons = {
      check: async (code: string, item: string) => (code === 'EID20' && item !== 'pack:artists' ? { percent: 20 } : { error: 'الكود غير صحيح' }),
      use: async (code: string) => { used.push(code); },
    };
    const payments = new Payments({ orders, settings: () => ({ ...base, ...over }), grant, grantPack, makeGift, sendGift, revoke, coupons, fetch: f });
    return { payments, orders, grant, grantPack, makeGift, sendGift, revoke, used, calls };
  };
  const amountOf = (calls: Call[]) => JSON.parse(String(calls[0].init.body)).amount;

  it('sells each plan at its suggested price for its days', async () => {
    for (const [plan, minor, days] of [['night', 900, 1], ['week', 1900, 7], ['year', 14900, 365]] as const) {
      const { payments, grant, calls } = setup();
      const { orderId } = await payments.checkout('a@b.co', undefined, { kind: 'plan', item: plan });
      expect(amountOf(calls)).toBe(minor);
      expect(await payments.confirm(orderId)).toBe('paid');
      expect(grant).toHaveBeenCalledWith('a@b.co', days);
    }
  });
  it('the old single price stays the month plan', async () => {
    const { payments, calls } = setup({ priceMinor: 1900 });
    await payments.checkout('a@b.co');
    expect(amountOf(calls)).toBe(1900);
  });
  it('a disabled plan cannot be bought', async () => {
    const { payments } = setup({ plans: { night: { enabled: false, priceMinor: 900, apple: '', google: '' } } });
    await expect(payments.checkout('a@b.co', undefined, { kind: 'plan', item: 'night' })).rejects.toThrow();
  });
  it('a pack opens its section once, and a disabled pack is refused', async () => {
    const { payments, grant, grantPack, calls } = setup();
    const { orderId } = await payments.checkout('a@b.co', undefined, { kind: 'pack', item: 'artists' });
    expect(amountOf(calls)).toBe(1500);
    await payments.confirm(orderId);
    await payments.confirm(orderId);
    expect(grantPack).toHaveBeenCalledTimes(1);
    expect(grantPack).toHaveBeenCalledWith('a@b.co', 'artists', orderId);
    expect(grant).not.toHaveBeenCalled();
    await expect(payments.checkout('a@b.co', undefined, { kind: 'pack', item: 'football' })).rejects.toThrow();
  });
  it('a gift makes a code, keeps it on the order and mails it; the buyer gets no days', async () => {
    const { payments, orders, grant, makeGift, sendGift } = setup();
    const { orderId } = await payments.checkout('a@b.co', undefined, { kind: 'gift', item: 'month' });
    await payments.confirm(orderId);
    expect(makeGift).toHaveBeenCalledTimes(1);
    expect(sendGift).toHaveBeenCalledWith('a@b.co', 'GIFT-AAAA-BBBB', expect.any(String));
    expect((await orders.get(orderId))!.giftCode).toBe('GIFT-AAAA-BBBB');
    expect(grant).not.toHaveBeenCalled();
  });
  it('a gift whose code failed after payment gets it on the next confirmation, keeping the payment reference', async () => {
    const { payments, orders, makeGift, sendGift } = setup();
    makeGift.mockRejectedValueOnce(new Error('D1 down'));
    const { orderId } = await payments.checkout('a@b.co', undefined, { kind: 'gift', item: 'week' });
    const ref = (await orders.get(orderId))!.providerRef;
    await expect(payments.confirm(orderId)).rejects.toThrow('D1 down');
    expect((await orders.get(orderId))!).toMatchObject({ status: 'paid', providerRef: ref });
    expect(await payments.confirm(orderId)).toBe('paid');
    expect((await orders.get(orderId))!).toMatchObject({ giftCode: 'GIFT-AAAA-BBBB', providerRef: ref });
    expect(sendGift).toHaveBeenCalledTimes(1);
    await payments.confirm(orderId);
    expect(makeGift).toHaveBeenCalledTimes(2);
  });
  it('a pack is not sold while its section is free for everyone', async () => {
    const { payments } = setup();
    const p2 = new Payments({ ...(payments as unknown as { d: ConstructorParameters<typeof Payments>[0] }).d, packOnSale: () => false });
    await expect(p2.checkout('a@b.co', undefined, { kind: 'pack', item: 'artists' })).rejects.toThrow('غير متاحة');
  });
  it('gifts can be turned off', async () => {
    const { payments } = setup({ giftsEnabled: false });
    await expect(payments.checkout('a@b.co', undefined, { kind: 'gift', item: 'month' })).rejects.toThrow();
  });
  it('a coupon lowers the price, is counted after payment, and a wrong one is refused', async () => {
    const { payments, orders, used, calls } = setup();
    const { orderId } = await payments.checkout('a@b.co', undefined, { kind: 'plan', item: 'month', coupon: 'EID20' });
    expect(amountOf(calls)).toBe(2320); // 29 − 20%
    expect(used).toEqual([]);
    await payments.confirm(orderId);
    expect(used).toEqual(['EID20']);
    const o = (await orders.get(orderId))!;
    expect(o).toMatchObject({ coupon: 'EID20', discountMinor: 580 });
    expect(o.vatMinor).toBe(Math.round((2320 * 15) / 115));
    await expect(payments.checkout('a@b.co', undefined, { kind: 'pack', item: 'artists', coupon: 'EID20' })).rejects.toThrow('الكود غير صحيح');
  });
  it('a refund takes back what was bought, once', async () => {
    const { payments, revoke } = setup();
    const { orderId } = await payments.checkout('a@b.co', undefined, { kind: 'plan', item: 'week' });
    await expect(payments.refund(orderId)).rejects.toThrow('غير مدفوع');
    await payments.confirm(orderId);
    expect((await payments.refund(orderId)).status).toBe('refunded');
    await expect(payments.refund(orderId)).rejects.toThrow('مسترجع');
    expect(revoke).toHaveBeenCalledTimes(1);
    expect(revoke.mock.calls[0][0]).toMatchObject({ orderId, kind: 'plan', item: 'week' });
  });
  it('a provider refund seen through the webhook is recorded', async () => {
    let refunded = false;
    const { payments, revoke, orders } = setup({}, (b) => ({ status: refunded ? 'refunded' : 'paid', amount: b.amount, currency: 'SAR', metadata: {} }));
    const { orderId } = await payments.checkout('a@b.co', undefined, { kind: 'plan', item: 'month' });
    await payments.confirm(orderId);
    const ref = (await orders.get(orderId))!.providerRef!;
    await payments.onWebhook('moyasar', { id: ref });
    expect(revoke).not.toHaveBeenCalled();
    refunded = true;
    await payments.onWebhook('moyasar', { id: ref });
    expect(revoke).toHaveBeenCalledTimes(1);
    expect((await orders.get(orderId))!.status).toBe('refunded');
  });
});
