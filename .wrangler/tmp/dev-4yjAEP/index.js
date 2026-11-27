var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/server/accountsCore.ts
var CODE_TTL_MS = 10 * 60 * 1e3;
var CODE_RESEND_MS = 30 * 1e3;
var MAX_CODE_ATTEMPTS = 5;
var AccountError = class extends Error {
  constructor(message, code = "invalid") {
    super(message);
    this.code = code;
  }
  code;
  static {
    __name(this, "AccountError");
  }
};
var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function normalizeEmail(raw) {
  const email = String(raw ?? "").trim().toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email)) throw new AccountError("\u0627\u0644\u0628\u0631\u064A\u062F \u0627\u0644\u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A \u063A\u064A\u0631 \u0635\u062D\u064A\u062D");
  return email;
}
__name(normalizeEmail, "normalizeEmail");

// src/server/payments/providers.ts
var PaymentError = class extends Error {
  static {
    __name(this, "PaymentError");
  }
};
var DECIMALS = { KWD: 3, BHD: 3, OMR: 3, JOD: 3, JPY: 0 };
var SUPPORTED_CURRENCIES = ["SAR", "AED", "KWD", "BHD", "QAR", "OMR", "JOD", "EGP", "USD", "EUR"];
var decimalsOf = /* @__PURE__ */ __name((currency) => DECIMALS[currency.toUpperCase()] ?? 2, "decimalsOf");
var toMinor = /* @__PURE__ */ __name((major, currency) => Math.round(major * 10 ** decimalsOf(currency)), "toMinor");
var toMajor = /* @__PURE__ */ __name((minor, currency) => minor / 10 ** decimalsOf(currency), "toMajor");
async function readJson(res) {
  const text2 = await res.text();
  try {
    return text2 ? JSON.parse(text2) : {};
  } catch {
    return { raw: text2.slice(0, 200) };
  }
}
__name(readJson, "readJson");
function failure(provider, status, body2) {
  if (status === 401 || status === 403) return new PaymentError(`${provider}: \u0627\u0644\u0645\u0641\u062A\u0627\u062D \u0627\u0644\u0633\u0631\u064A \u063A\u064A\u0631 \u0635\u062D\u064A\u062D \u0623\u0648 \u0644\u0627 \u064A\u0645\u0644\u0643 \u0627\u0644\u0635\u0644\u0627\u062D\u064A\u0629`);
  const detail = body2?.message ?? body2?.error?.message ?? body2?.errors?.[0]?.description ?? "";
  return new PaymentError(`${provider}: \u0631\u0641\u0636 \u0627\u0644\u0637\u0644\u0628 (${status})${detail ? `: ${String(detail).slice(0, 160)}` : ""}`);
}
__name(failure, "failure");
async function testWith(provider, doFetch) {
  try {
    const res = await doFetch();
    if (res.status === 401 || res.status === 403) return { ok: false, message: `${provider}: \u0627\u0644\u0645\u0641\u062A\u0627\u062D \u0627\u0644\u0633\u0631\u064A \u0645\u0631\u0641\u0648\u0636` };
    if (res.status >= 500) return { ok: false, message: `${provider}: \u062E\u0637\u0623 \u0639\u0646\u062F \u0645\u0632\u0648\u0651\u062F \u0627\u0644\u062F\u0641\u0639 (${res.status})\u060C \u062C\u0631\u0651\u0628 \u0644\u0627\u062D\u0642\u0627\u064B` };
    return { ok: true, message: `${provider}: \u0627\u0644\u0627\u062A\u0635\u0627\u0644 \u064A\u0639\u0645\u0644 \u0648\u0627\u0644\u0645\u0641\u062A\u0627\u062D \u0645\u0642\u0628\u0648\u0644 \u2705` };
  } catch {
    return { ok: false, message: `${provider}: \u062A\u0639\u0630\u0651\u0631 \u0627\u0644\u0648\u0635\u0648\u0644 \u0644\u062E\u0627\u062F\u0645 \u0627\u0644\u062F\u0641\u0639 (\u062A\u062D\u0642\u0642 \u0645\u0646 \u0627\u062A\u0635\u0627\u0644 \u0627\u0644\u062E\u0627\u062F\u0645 \u0628\u0627\u0644\u0625\u0646\u062A\u0631\u0646\u062A)` };
  }
}
__name(testWith, "testWith");
function moyasar(cfg, f = fetch) {
  const base = cfg.apiBase ?? "https://api.moyasar.com/v1";
  const auth = { Authorization: `Basic ${btoa(`${cfg.secretKey}:`)}` };
  return {
    id: "moyasar",
    name: "Moyasar",
    async createCheckout(r) {
      const res = await f(`${base}/invoices`, {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: r.amountMinor,
          currency: r.currency,
          description: r.description,
          callback_url: r.webhookUrl,
          success_url: r.returnUrl,
          back_url: r.cancelUrl,
          metadata: { order_id: r.orderId, email: r.email }
        })
      });
      const body2 = await readJson(res);
      if (!res.ok || !body2.id || !body2.url) throw failure("Moyasar", res.status, body2);
      return { providerRef: String(body2.id), url: String(body2.url) };
    },
    async verify(ref) {
      const res = await f(`${base}/invoices/${encodeURIComponent(ref)}`, { headers: auth });
      const body2 = await readJson(res);
      if (!res.ok) throw failure("Moyasar", res.status, body2);
      return {
        paid: body2.status === "paid",
        amountMinor: Number(body2.amount),
        currency: String(body2.currency ?? "").toUpperCase(),
        orderId: body2.metadata?.order_id,
        status: String(body2.status)
      };
    },
    testConnection: /* @__PURE__ */ __name(() => testWith("Moyasar", () => f(`${base}/invoices?page=1`, { headers: auth })), "testConnection"),
    refsFromWebhook(body2) {
      const obj = body2?.data ?? body2;
      return { orderId: obj?.metadata?.order_id, providerRef: obj?.invoice_id ?? obj?.id };
    }
  };
}
__name(moyasar, "moyasar");
function tap(cfg, f = fetch) {
  const base = cfg.apiBase ?? "https://api.tap.company/v2";
  const auth = { Authorization: `Bearer ${cfg.secretKey}` };
  return {
    id: "tap",
    name: "Tap",
    async createCheckout(r) {
      const res = await f(`${base}/charges`, {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json" },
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
          customer: { first_name: r.email.split("@")[0].slice(0, 30) || "Player", email: r.email },
          source: { id: "src_all" },
          post: { url: r.webhookUrl },
          redirect: { url: r.returnUrl }
        })
      });
      const body2 = await readJson(res);
      const url2 = body2?.transaction?.url;
      if (!res.ok || !body2.id || !url2) throw failure("Tap", res.status, body2);
      return { providerRef: String(body2.id), url: String(url2) };
    },
    async verify(ref) {
      const res = await f(`${base}/charges/${encodeURIComponent(ref)}`, { headers: auth });
      const body2 = await readJson(res);
      if (!res.ok) throw failure("Tap", res.status, body2);
      const currency = String(body2.currency ?? "").toUpperCase();
      return {
        paid: body2.status === "CAPTURED",
        amountMinor: toMinor(Number(body2.amount), currency),
        currency,
        orderId: body2.metadata?.order_id ?? body2.reference?.order,
        status: String(body2.status)
      };
    },
    testConnection: /* @__PURE__ */ __name(() => testWith("Tap", () => f(`${base}/charges/list`, { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ limit: 1 }) })), "testConnection"),
    refsFromWebhook(body2) {
      return { orderId: body2?.metadata?.order_id ?? body2?.reference?.order, providerRef: body2?.id };
    }
  };
}
__name(tap, "tap");
function stripe(cfg, f = fetch) {
  const base = cfg.apiBase ?? "https://api.stripe.com/v1";
  const auth = { Authorization: `Bearer ${cfg.secretKey}` };
  return {
    id: "stripe",
    name: "Stripe",
    async createCheckout(r) {
      const form = new URLSearchParams({
        mode: "payment",
        success_url: `${r.returnUrl}${r.returnUrl.includes("?") ? "&" : "?"}session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: r.cancelUrl,
        customer_email: r.email,
        client_reference_id: r.orderId,
        "metadata[order_id]": r.orderId,
        "line_items[0][quantity]": "1",
        "line_items[0][price_data][currency]": r.currency.toLowerCase(),
        "line_items[0][price_data][unit_amount]": String(r.amountMinor),
        "line_items[0][price_data][product_data][name]": r.description
      });
      const res = await f(`${base}/checkout/sessions`, {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString()
      });
      const body2 = await readJson(res);
      if (!res.ok || !body2.id || !body2.url) throw failure("Stripe", res.status, body2);
      return { providerRef: String(body2.id), url: String(body2.url) };
    },
    async verify(ref) {
      const res = await f(`${base}/checkout/sessions/${encodeURIComponent(ref)}`, { headers: auth });
      const body2 = await readJson(res);
      if (!res.ok) throw failure("Stripe", res.status, body2);
      return {
        paid: body2.payment_status === "paid",
        amountMinor: Number(body2.amount_total),
        currency: String(body2.currency ?? "").toUpperCase(),
        orderId: body2.metadata?.order_id ?? body2.client_reference_id,
        status: String(body2.payment_status)
      };
    },
    testConnection: /* @__PURE__ */ __name(() => testWith("Stripe", () => f(`${base}/balance`, { headers: auth })), "testConnection"),
    refsFromWebhook(body2) {
      const obj = body2?.data?.object;
      return { orderId: obj?.metadata?.order_id ?? obj?.client_reference_id, providerRef: obj?.object === "checkout.session" ? obj?.id : void 0 };
    }
  };
}
__name(stripe, "stripe");
var PROVIDERS = {
  moyasar: { name: "Moyasar", make: moyasar },
  tap: { name: "Tap", make: tap },
  stripe: { name: "Stripe", make: stripe }
};

// src/server/payments/service.ts
function randomHex(bytes) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}
__name(randomHex, "randomHex");
var Payments = class {
  constructor(d) {
    this.d = d;
  }
  d;
  static {
    __name(this, "Payments");
  }
  now() {
    return (this.d.now ?? Date.now)();
  }
  /** The provider configured in the admin panel, or null when online payment is off. */
  provider() {
    const s = this.d.settings();
    if (s.paymentProvider === "none" || !s.paymentSecretKey) return null;
    return PROVIDERS[s.paymentProvider].make({ secretKey: s.paymentSecretKey, apiBase: this.d.apiBase }, this.d.fetch);
  }
  /** Online payment is ready: a provider, its secret key and a price are set. */
  enabled() {
    return !!this.provider() && this.d.settings().priceMinor > 0;
  }
  webhookUrl() {
    const s = this.d.settings();
    return `${s.siteUrl.replace(/\/+$/, "")}/api/pay/webhook/${s.paymentProvider}`;
  }
  /** Start a payment for this account and return the provider's payment page. */
  async checkout(email, origin) {
    const s = this.d.settings();
    const provider = this.provider();
    if (!provider || s.priceMinor <= 0) throw new PaymentError("\u0627\u0644\u062F\u0641\u0639 \u0627\u0644\u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A \u063A\u064A\u0631 \u0645\u0641\u0639\u0651\u0644 \u0628\u0639\u062F");
    const site = (s.siteUrl || origin || "").replace(/\/+$/, "");
    if (!site) throw new PaymentError("\u0631\u0627\u0628\u0637 \u0627\u0644\u0645\u0648\u0642\u0639 \u063A\u064A\u0631 \u0645\u0636\u0628\u0648\u0637 \u0641\u064A \u0644\u0648\u062D\u0629 \u0627\u0644\u062A\u062D\u0643\u0645");
    const orderId = `ord_${randomHex(12)}`;
    const order = {
      orderId,
      email,
      provider: provider.id,
      providerRef: null,
      amountMinor: s.priceMinor,
      currency: s.currency,
      days: s.subscriptionDays,
      status: "pending",
      createdAt: this.now(),
      paidAt: null
    };
    const { providerRef, url: url2 } = await provider.createCheckout({
      orderId,
      email,
      amountMinor: s.priceMinor,
      currency: s.currency,
      description: s.paymentDescription || "\u0627\u0634\u062A\u0631\u0627\u0643 \u0644\u0639\u0628\u0629 \u0627\u0644\u0635\u0646\u062F\u0648\u0642",
      returnUrl: `${site}/pay/return?order=${orderId}`,
      cancelUrl: `${site}/?pay=cancelled`,
      webhookUrl: `${site}/api/pay/webhook/${provider.id}`
    });
    await this.d.orders.put({ ...order, providerRef });
    return { url: url2, orderId };
  }
  /**
   * Ask the provider about this order and activate the subscription if it is paid in full.
   * Safe to call many times (return page, webhook, retries): the subscription is granted once.
   */
  async confirm(orderId, providerRefHint) {
    const order = await this.d.orders.get(orderId);
    if (!order) throw new PaymentError("\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641");
    if (order.status === "paid") return "paid";
    const ref = order.providerRef ?? providerRefHint;
    if (!ref) return order.status;
    const s = this.d.settings();
    const provider = PROVIDERS[order.provider].make({ secretKey: s.paymentSecretKey, apiBase: this.d.apiBase }, this.d.fetch);
    const v = await provider.verify(ref);
    const matches = v.paid && v.amountMinor === order.amountMinor && v.currency === order.currency && (!v.orderId || v.orderId === order.orderId);
    if (!matches) {
      const note = v.paid ? `\u0627\u0644\u0645\u0628\u0644\u063A \u0623\u0648 \u0627\u0644\u0639\u0645\u0644\u0629 \u0623\u0648 \u0631\u0642\u0645 \u0627\u0644\u0637\u0644\u0628 \u0644\u0627 \u064A\u0637\u0627\u0628\u0642 (${v.amountMinor} ${v.currency})` : `\u0627\u0644\u062D\u0627\u0644\u0629 \u0639\u0646\u062F \u0627\u0644\u0645\u0632\u0648\u0651\u062F: ${v.status}`;
      const failed = ["failed", "CANCELLED", "DECLINED", "FAILED", "expired", "VOID"].includes(v.status) || v.paid && !matches;
      await this.d.orders.put({ ...order, providerRef: ref, status: failed ? "failed" : "pending", note });
      return failed ? "failed" : "pending";
    }
    if (this.d.orders.markPaidOnce) {
      if (!await this.d.orders.markPaidOnce(order.orderId, ref, this.now())) return "paid";
    } else {
      await this.d.orders.put({ ...order, providerRef: ref, status: "paid", paidAt: this.now(), note: void 0 });
    }
    await this.d.grant(order.email, order.days);
    return "paid";
  }
  /** A webhook arrived: find our order from its body, then confirm by asking the provider. */
  async onWebhook(providerId, body2) {
    if (!(providerId in PROVIDERS)) return;
    const refs = PROVIDERS[providerId].make({ secretKey: "" }).refsFromWebhook(body2);
    const order = refs.orderId && await this.d.orders.get(refs.orderId) || refs.providerRef && await this.d.orders.byProviderRef(refs.providerRef) || void 0;
    if (!order || order.provider !== providerId) return;
    await this.confirm(order.orderId, refs.providerRef);
  }
};

// src/server/settingsCore.ts
var DEFAULTS = {
  requireAccount: false,
  freeGames: 3,
  subscriptionDays: 30,
  priceLabel: "",
  paymentUrl: "",
  freeMaxPlayers: 8,
  hardItemsPaidOnly: false,
  presenterPaidOnly: false,
  announcement: "",
  maintenance: false,
  paymentProvider: "none",
  paymentSecretKey: "",
  priceMinor: 0,
  currency: "SAR",
  paymentDescription: "\u0627\u0634\u062A\u0631\u0627\u0643 \u0644\u0639\u0628\u0629 \u0627\u0644\u0635\u0646\u062F\u0648\u0642",
  siteUrl: ""
};
var flag = /* @__PURE__ */ __name((v) => ["1", "true", "yes", "on"].includes(String(v ?? "").toLowerCase()), "flag");
function envDefaults(env) {
  return {
    ...DEFAULTS,
    requireAccount: flag(env.REQUIRE_ACCOUNT),
    freeGames: env.FREE_GAMES !== void 0 ? Number(env.FREE_GAMES) : DEFAULTS.freeGames,
    paymentUrl: env.PAYMENT_URL ?? DEFAULTS.paymentUrl
  };
}
__name(envDefaults, "envDefaults");
var SettingsError = class extends Error {
  static {
    __name(this, "SettingsError");
  }
};
var int = /* @__PURE__ */ __name((v, min, max, name) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new SettingsError(`${name}: \u0631\u0642\u0645 \u0635\u062D\u064A\u062D \u0645\u0646 ${min} \u0625\u0644\u0649 ${max}`);
  return n;
}, "int");
var text = /* @__PURE__ */ __name((v, max, name) => {
  const s = String(v ?? "").replace(/[\u0000-\u001F\u007F]/g, " ").trim();
  if (Array.from(s).length > max) throw new SettingsError(`${name}: ${max} \u062D\u0631\u0641\u0627\u064B \u0643\u062D\u062F \u0623\u0642\u0635\u0649`);
  return s;
}, "text");
var url = /* @__PURE__ */ __name((v) => {
  const s = String(v ?? "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    if (u.protocol !== "https:") throw new Error();
    return u.toString();
  } catch {
    throw new SettingsError("\u0631\u0627\u0628\u0637 \u0627\u0644\u062F\u0641\u0639: \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0631\u0627\u0628\u0637\u0627\u064B \u0643\u0627\u0645\u0644\u0627\u064B \u064A\u0628\u062F\u0623 \u0628\u0640 https://");
  }
}, "url");
function validate(patch, current) {
  const next = { ...current };
  if ("requireAccount" in patch) next.requireAccount = patch.requireAccount === true;
  if ("freeGames" in patch) next.freeGames = int(patch.freeGames, 0, 1e3, "\u0639\u062F\u062F \u0627\u0644\u0623\u0644\u0639\u0627\u0628 \u0627\u0644\u0645\u062C\u0627\u0646\u064A\u0629");
  if ("subscriptionDays" in patch) next.subscriptionDays = int(patch.subscriptionDays, 1, 3650, "\u0645\u062F\u0629 \u0627\u0644\u0627\u0634\u062A\u0631\u0627\u0643");
  if ("priceLabel" in patch) next.priceLabel = text(patch.priceLabel, 60, "\u0646\u0635 \u0627\u0644\u0633\u0639\u0631");
  if ("paymentUrl" in patch) next.paymentUrl = url(patch.paymentUrl);
  if ("freeMaxPlayers" in patch) next.freeMaxPlayers = int(patch.freeMaxPlayers, 2, 8, "\u062D\u062F \u0627\u0644\u0644\u0627\u0639\u0628\u064A\u0646 \u0644\u0644\u0645\u062C\u0627\u0646\u064A");
  if ("hardItemsPaidOnly" in patch) next.hardItemsPaidOnly = patch.hardItemsPaidOnly === true;
  if ("presenterPaidOnly" in patch) next.presenterPaidOnly = patch.presenterPaidOnly === true;
  if ("announcement" in patch) next.announcement = text(patch.announcement, 200, "\u0627\u0644\u0625\u0639\u0644\u0627\u0646");
  if ("maintenance" in patch) next.maintenance = patch.maintenance === true;
  if ("paymentProvider" in patch) {
    const p = String(patch.paymentProvider);
    if (!["none", "moyasar", "tap", "stripe"].includes(p)) throw new SettingsError("\u0645\u0632\u0648\u0651\u062F \u0627\u0644\u062F\u0641\u0639 \u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641");
    next.paymentProvider = p;
  }
  if ("paymentSecretKey" in patch) {
    if (patch.paymentSecretKey === null) next.paymentSecretKey = "";
    else {
      const key = String(patch.paymentSecretKey ?? "").trim();
      if (key && !key.includes("\u2022")) {
        if (key.length > 300 || /\s/.test(key)) throw new SettingsError("\u0627\u0644\u0645\u0641\u062A\u0627\u062D \u0627\u0644\u0633\u0631\u064A \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
        next.paymentSecretKey = key;
      }
    }
  }
  if ("currency" in patch) {
    const c = String(patch.currency).toUpperCase();
    if (!SUPPORTED_CURRENCIES.includes(c)) throw new SettingsError("\u0639\u0645\u0644\u0629 \u063A\u064A\u0631 \u0645\u062F\u0639\u0648\u0645\u0629");
    const major = toMajor(next.priceMinor, next.currency);
    next.currency = c;
    next.priceMinor = toMinor(major, c);
  }
  if ("price" in patch) {
    const major = Number(patch.price);
    if (!Number.isFinite(major) || major < 0 || major > 1e5) throw new SettingsError("\u0627\u0644\u0633\u0639\u0631: \u0631\u0642\u0645 \u0645\u0646 0 \u0625\u0644\u0649 100000");
    next.priceMinor = toMinor(major, next.currency);
  }
  if ("priceMinor" in patch && !("price" in patch)) next.priceMinor = int(patch.priceMinor, 0, 1e9, "\u0627\u0644\u0633\u0639\u0631");
  if ("paymentDescription" in patch) next.paymentDescription = text(patch.paymentDescription, 80, "\u0648\u0635\u0641 \u0627\u0644\u062F\u0641\u0639") || DEFAULTS.paymentDescription;
  if ("siteUrl" in patch) {
    const raw = String(patch.siteUrl ?? "").trim();
    if (!raw) next.siteUrl = "";
    else {
      try {
        const u = new URL(raw);
        if (u.protocol !== "https:") throw new Error();
        next.siteUrl = u.origin;
      } catch {
        throw new SettingsError("\u0631\u0627\u0628\u0637 \u0627\u0644\u0645\u0648\u0642\u0639: \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0631\u0627\u0628\u0637\u0627\u064B \u0643\u0627\u0645\u0644\u0627\u064B \u064A\u0628\u062F\u0623 \u0628\u0640 https://");
      }
    }
  }
  return next;
}
__name(validate, "validate");
function masked(s) {
  const k = s.paymentSecretKey;
  return {
    ...s,
    paymentSecretKey: k ? `${k.slice(0, Math.min(8, Math.floor(k.length / 3)))}\u2022\u2022\u2022\u2022${k.slice(-4)}` : "",
    hasSecretKey: !!k,
    price: toMajor(s.priceMinor, s.currency)
  };
}
__name(masked, "masked");

// src/worker/http.ts
var SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()"
};
function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...SECURITY_HEADERS, ...extra }
  });
}
__name(json, "json");
var clientIp = /* @__PURE__ */ __name((req) => req.headers.get("CF-Connecting-IP") ?? req.headers.get("X-Forwarded-For")?.split(",")[0].trim() ?? "local", "clientIp");

// src/worker/stores.ts
async function sha256Hex(text2) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text2));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
__name(sha256Hex, "sha256Hex");
function randomToken(bytes) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return btoa(String.fromCharCode(...a)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
__name(randomToken, "randomToken");
function randomInt(max) {
  const limit = Math.floor(4294967296 / max) * max;
  const a = new Uint32Array(1);
  do
    crypto.getRandomValues(a);
  while (a[0] >= limit);
  return a[0] % max;
}
__name(randomInt, "randomInt");
var SETTINGS_CACHE_MS = 3e3;
var D1Settings = class {
  constructor(db, env) {
    this.db = db;
    this.env = env;
  }
  db;
  env;
  static {
    __name(this, "D1Settings");
  }
  cache = null;
  async get() {
    if (this.cache && Date.now() - this.cache.at < SETTINGS_CACHE_MS) return this.cache.value;
    const row = await this.db.prepare("SELECT json FROM settings WHERE id = 1").first();
    const defaults = envDefaults(this.env);
    let value = defaults;
    if (row) {
      try {
        value = validate(JSON.parse(row.json), defaults);
      } catch {
      }
    }
    this.cache = { value, at: Date.now() };
    return value;
  }
  async update(patch) {
    const next = validate(patch, await this.get());
    await this.db.prepare("INSERT INTO settings (id, json, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at").bind(JSON.stringify(next), Date.now()).run();
    this.cache = { value: next, at: Date.now() };
    return next;
  }
};
var D1RateLimit = class {
  constructor(db) {
    this.db = db;
  }
  db;
  static {
    __name(this, "D1RateLimit");
  }
  /** Fixed window: true while `key` has been hit at most `max` times in the current window. */
  async take(key, max, windowMs) {
    const now = Date.now();
    const row = await this.db.prepare(
      `INSERT INTO rate_limits (key, count, reset) VALUES (?1, 1, ?2 + ?3)
         ON CONFLICT(key) DO UPDATE SET
           count = CASE WHEN reset <= ?2 THEN 1 ELSE count + 1 END,
           reset = CASE WHEN reset <= ?2 THEN ?2 + ?3 ELSE reset END
         RETURNING count`
    ).bind(key, now, windowMs).first();
    return (row?.count ?? 1) <= max;
  }
  /** Forget expired windows. */
  async sweep() {
    await this.db.prepare("DELETE FROM rate_limits WHERE reset <= ?").bind(Date.now()).run();
  }
};
var D1Accounts = class {
  constructor(db, freeGames, now = Date.now) {
    this.db = db;
    this.freeGames = freeGames;
    this.now = now;
  }
  db;
  freeGames;
  now;
  static {
    __name(this, "D1Accounts");
  }
  async row(email) {
    return this.db.prepare("SELECT * FROM accounts WHERE email = ?").bind(email).first();
  }
  async toView(a) {
    const paid = !!a.paid_until && a.paid_until > this.now();
    return { email: a.email, gamesStarted: a.games_started, freeLeft: Math.max(0, await this.freeGames() - a.games_started), paid };
  }
  async view(email) {
    const a = await this.row(email);
    if (!a) throw new AccountError("\u0644\u0627 \u064A\u0648\u062C\u062F \u062D\u0633\u0627\u0628 \u0628\u0647\u0630\u0627 \u0627\u0644\u0628\u0631\u064A\u062F");
    return this.toView(a);
  }
  /** Make a 6-digit code for this email. Returns the code so the caller can send it. */
  async requestCode(rawEmail) {
    const email = normalizeEmail(rawEmail);
    const prev = await this.db.prepare("SELECT sent_at FROM login_codes WHERE email = ?").bind(email).first();
    if (prev && this.now() - prev.sent_at < CODE_RESEND_MS) throw new AccountError("\u0627\u0646\u062A\u0638\u0631 \u0642\u0644\u064A\u0644\u0627\u064B \u0642\u0628\u0644 \u0637\u0644\u0628 \u0631\u0645\u0632 \u062C\u062F\u064A\u062F");
    const code = String(randomInt(1e6)).padStart(6, "0");
    await this.db.prepare(
      `INSERT INTO login_codes (email, code_hash, expires, sent_at, attempts) VALUES (?, ?, ?, ?, 0)
         ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, expires = excluded.expires, sent_at = excluded.sent_at, attempts = 0`
    ).bind(email, await sha256Hex(code), this.now() + CODE_TTL_MS, this.now()).run();
    return { email, code };
  }
  /** Check the code; on success returns a session token for the browser to keep. */
  async verifyCode(rawEmail, code) {
    const email = normalizeEmail(rawEmail);
    const pending = await this.db.prepare("SELECT * FROM login_codes WHERE email = ?").bind(email).first();
    if (!pending || pending.expires < this.now()) throw new AccountError("\u0627\u0646\u062A\u0647\u062A \u0635\u0644\u0627\u062D\u064A\u0629 \u0627\u0644\u0631\u0645\u0632\u060C \u0627\u0637\u0644\u0628 \u0631\u0645\u0632\u0627\u064B \u062C\u062F\u064A\u062F\u0627\u064B");
    if (pending.attempts >= MAX_CODE_ATTEMPTS) throw new AccountError("\u0645\u062D\u0627\u0648\u0644\u0627\u062A \u0643\u062B\u064A\u0631\u0629\u060C \u0627\u0637\u0644\u0628 \u0631\u0645\u0632\u0627\u064B \u062C\u062F\u064A\u062F\u0627\u064B");
    await this.db.prepare("UPDATE login_codes SET attempts = attempts + 1 WHERE email = ?").bind(email).run();
    if (await sha256Hex(String(code ?? "").trim()) !== pending.code_hash) throw new AccountError("\u0627\u0644\u0631\u0645\u0632 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D");
    const token = randomToken(32);
    await this.db.batch([
      this.db.prepare("DELETE FROM login_codes WHERE email = ?").bind(email),
      this.db.prepare("INSERT OR IGNORE INTO accounts (email, created_at, games_started, paid_until) VALUES (?, ?, 0, NULL)").bind(email, this.now()),
      this.db.prepare("INSERT INTO sessions (token_hash, email, created_at) VALUES (?, ?, ?)").bind(await sha256Hex(token), email, this.now())
    ]);
    return { token, account: await this.view(email) };
  }
  /** The account for a session token, or null. */
  async fromToken(token) {
    if (!token) return null;
    const row = await this.db.prepare("SELECT a.* FROM sessions s JOIN accounts a ON a.email = s.email WHERE s.token_hash = ?").bind(await sha256Hex(String(token))).first();
    return row ? this.toView(row) : null;
  }
  async logout(token) {
    await this.db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256Hex(String(token))).run();
  }
  async isPaid(email) {
    if (!email) return false;
    const a = await this.row(email);
    return !!a?.paid_until && a.paid_until > this.now();
  }
  /** Throws payment_required if this account has no free games left and has not paid. */
  async assertCanPlay(email) {
    const v = await this.view(email);
    if (!v.paid && v.freeLeft <= 0) {
      throw new AccountError(`\u0627\u0646\u062A\u0647\u062A \u0623\u0644\u0639\u0627\u0628\u0643 \u0627\u0644\u0645\u062C\u0627\u0646\u064A\u0629 (${await this.freeGames()}). \u0627\u0634\u062A\u0631\u0643 \u0644\u062A\u0643\u0645\u0644 \u0627\u0644\u0644\u0639\u0628`, "payment_required");
    }
  }
  /** Count one started game against the account (atomic: two rooms cannot both use the last free game). */
  async recordGame(email) {
    const free = await this.freeGames();
    const res = await this.db.prepare("UPDATE accounts SET games_started = games_started + 1 WHERE email = ? AND ((paid_until IS NOT NULL AND paid_until > ?) OR games_started < ?)").bind(email, this.now(), free).run();
    if (!res.meta.changes) throw new AccountError(`\u0627\u0646\u062A\u0647\u062A \u0623\u0644\u0639\u0627\u0628\u0643 \u0627\u0644\u0645\u062C\u0627\u0646\u064A\u0629 (${free}). \u0627\u0634\u062A\u0631\u0643 \u0644\u062A\u0643\u0645\u0644 \u0627\u0644\u0644\u0639\u0628`, "payment_required");
  }
  async grantPaid(rawEmail, days) {
    const email = normalizeEmail(rawEmail);
    await this.db.prepare("INSERT OR IGNORE INTO accounts (email, created_at, games_started, paid_until) VALUES (?, ?, 0, NULL)").bind(email, this.now()).run();
    const a = await this.row(email);
    const from = Math.max(this.now(), a.paid_until ?? 0);
    await this.db.prepare("UPDATE accounts SET paid_until = ? WHERE email = ?").bind(from + days * 24 * 60 * 60 * 1e3, email).run();
    return this.view(email);
  }
  async revokePaid(rawEmail) {
    const email = normalizeEmail(rawEmail);
    if (!await this.row(email)) throw new AccountError("\u0644\u0627 \u064A\u0648\u062C\u062F \u062D\u0633\u0627\u0628 \u0628\u0647\u0630\u0627 \u0627\u0644\u0628\u0631\u064A\u062F");
    await this.db.prepare("UPDATE accounts SET paid_until = NULL WHERE email = ?").bind(email).run();
    return this.view(email);
  }
  async list(query = "", limit = 200) {
    const q = `%${query.trim().toLowerCase().replace(/[%_]/g, "")}%`;
    const { results } = await this.db.prepare("SELECT * FROM accounts WHERE email LIKE ? ORDER BY created_at DESC LIMIT ?").bind(q, limit).all();
    return Promise.all(results.map(async (a) => ({ ...await this.toView(a), createdAt: a.created_at, paidUntil: a.paid_until })));
  }
  async summary() {
    const free = await this.freeGames();
    const now = this.now();
    const r = await this.db.prepare(
      `SELECT COUNT(*) AS accounts,
                SUM(CASE WHEN paid_until > ?1 THEN 1 ELSE 0 END) AS paid,
                SUM(CASE WHEN (paid_until IS NULL OR paid_until <= ?1) AND games_started >= ?2 THEN 1 ELSE 0 END) AS exhausted,
                COALESCE(SUM(games_started), 0) AS gamesStarted
         FROM accounts`
    ).bind(now, free).first();
    return { accounts: r?.accounts ?? 0, paid: r?.paid ?? 0, exhausted: r?.exhausted ?? 0, gamesStarted: r?.gamesStarted ?? 0 };
  }
};
var toOrder = /* @__PURE__ */ __name((r) => ({
  orderId: r.order_id,
  email: r.email,
  provider: r.provider,
  providerRef: r.provider_ref,
  amountMinor: r.amount_minor,
  currency: r.currency,
  days: r.days,
  status: r.status,
  createdAt: r.created_at,
  paidAt: r.paid_at,
  ...r.note ? { note: r.note } : {}
}), "toOrder");
var D1Orders = class {
  constructor(db) {
    this.db = db;
  }
  db;
  static {
    __name(this, "D1Orders");
  }
  async get(id) {
    const r = await this.db.prepare("SELECT * FROM orders WHERE order_id = ?").bind(id).first();
    return r ? toOrder(r) : void 0;
  }
  async byProviderRef(ref) {
    const r = await this.db.prepare("SELECT * FROM orders WHERE provider_ref = ?").bind(ref).first();
    return r ? toOrder(r) : void 0;
  }
  async put(o) {
    await this.db.prepare(
      `INSERT INTO orders (order_id, email, provider, provider_ref, amount_minor, currency, days, status, created_at, paid_at, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(order_id) DO UPDATE SET provider_ref = excluded.provider_ref, status = excluded.status,
           paid_at = excluded.paid_at, note = excluded.note`
    ).bind(o.orderId, o.email, o.provider, o.providerRef, o.amountMinor, o.currency, o.days, o.status, o.createdAt, o.paidAt, o.note ?? null).run();
  }
  /**
   * Mark paid only if it is not paid yet. Returns false when another request already did it,
   * so the subscription is granted once even when the return page and the webhook race.
   */
  async markPaidOnce(orderId, providerRef, paidAt) {
    const res = await this.db.prepare("UPDATE orders SET status = 'paid', provider_ref = ?, paid_at = ?, note = NULL WHERE order_id = ? AND status != 'paid'").bind(providerRef, paidAt, orderId).run();
    return res.meta.changes > 0;
  }
  async recent(limit = 100) {
    const { results } = await this.db.prepare("SELECT * FROM orders ORDER BY created_at DESC LIMIT ?").bind(limit).all();
    return results.map(toOrder);
  }
  async summary() {
    const { results } = await this.db.prepare("SELECT currency, SUM(amount_minor) AS total, COUNT(*) AS n FROM orders WHERE status = 'paid' GROUP BY currency").all();
    const pending = await this.db.prepare("SELECT COUNT(*) AS n FROM orders WHERE status = 'pending'").first();
    const revenueMinor = {};
    let paidCount = 0;
    for (const r of results) {
      revenueMinor[r.currency] = r.total;
      paidCount += r.n;
    }
    return { paidCount, pendingCount: pending?.n ?? 0, revenueMinor };
  }
};
var D1Live = class {
  constructor(db) {
    this.db = db;
  }
  db;
  static {
    __name(this, "D1Live");
  }
  async upsertRoom(code, phase, playersOnline, screens) {
    await this.db.prepare(
      `INSERT INTO rooms (code, phase, players_online, screens, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(code) DO UPDATE SET phase = excluded.phase, players_online = excluded.players_online,
           screens = excluded.screens, updated_at = excluded.updated_at`
    ).bind(code, phase, playersOnline, screens, Date.now()).run();
  }
  async removeRoom(code) {
    await this.db.prepare("DELETE FROM rooms WHERE code = ?").bind(code).run();
  }
  async bump(name) {
    await this.db.prepare("INSERT INTO counters (name, value) VALUES (?, 1) ON CONFLICT(name) DO UPDATE SET value = value + 1").bind(name).run();
  }
  async stats() {
    const since = Date.now() - 3 * 60 * 60 * 1e3;
    const r = await this.db.prepare(
      `SELECT COUNT(*) AS rooms,
                SUM(CASE WHEN phase IN ('hiding','asking','guessing') THEN 1 ELSE 0 END) AS roomsPlaying,
                COALESCE(SUM(players_online), 0) AS playersOnline,
                COALESCE(SUM(screens), 0) AS screens
         FROM rooms WHERE updated_at > ?`
    ).bind(since).first();
    const { results } = await this.db.prepare("SELECT name, value FROM counters").all();
    const c = Object.fromEntries(results.map((x) => [x.name, x.value]));
    return {
      rooms: r?.rooms ?? 0,
      roomsPlaying: r?.roomsPlaying ?? 0,
      playersOnline: r?.playersOnline ?? 0,
      screens: r?.screens ?? 0,
      roomsCreated: c.roomsCreated ?? 0,
      gamesStarted: c.gamesStarted ?? 0,
      startedAt: c.startedAt ?? Date.now()
    };
  }
  /** Question log: fire-and-forget, never blocks or fails the game. */
  async logQuestion(typed, questionId) {
    await this.db.prepare("INSERT INTO question_log (at, typed, question_id) VALUES (?, ?, ?)").bind((/* @__PURE__ */ new Date()).toISOString(), typed, questionId).run();
  }
};

// src/worker/admin.ts
var SESSION_MS = 12 * 60 * 60 * 1e3;
async function same(a, b) {
  const [x, y] = await Promise.all([sha256Hex(a), sha256Hex(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}
__name(same, "same");
async function body(req) {
  if (Number(req.headers.get("content-length") ?? 0) > 8192) return null;
  try {
    const b = await req.json();
    return b && typeof b === "object" ? b : {};
  } catch {
    return null;
  }
}
__name(body, "body");
async function handleAdmin(req, path, d) {
  const noStore = { "Cache-Control": "no-store" };
  const reply = /* @__PURE__ */ __name((data, status = 200) => json(data, status, noStore), "reply");
  if (!d.password) return reply({ ok: false, error: "\u0644\u0648\u062D\u0629 \u0627\u0644\u062A\u062D\u0643\u0645 \u063A\u064A\u0631 \u0645\u0641\u0639\u0651\u0644\u0629. \u0639\u064A\u0651\u0646 ADMIN_PASSWORD \u0639\u0644\u0649 \u0627\u0644\u062E\u0627\u062F\u0645" }, 404);
  if (path === "/login" && req.method === "POST") {
    if (!await d.limits.take(`admin-login:${d.ip}`, 5, 10 * 6e4)) return reply({ ok: false, error: "\u0645\u062D\u0627\u0648\u0644\u0627\u062A \u0643\u062B\u064A\u0631\u0629\u060C \u0627\u0646\u062A\u0638\u0631 \u0661\u0660 \u062F\u0642\u0627\u0626\u0642" }, 429);
    const b = await body(req);
    if (!b) return reply({ ok: false, error: "\u0637\u0644\u0628 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D" }, 400);
    if (!await same(String(b.password ?? ""), d.password)) return reply({ ok: false, error: "\u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629" }, 401);
    const token2 = randomToken(32);
    await d.db.prepare("INSERT INTO admin_sessions (token_hash, expires) VALUES (?, ?)").bind(await sha256Hex(token2), Date.now() + SESSION_MS).run();
    await d.db.prepare("DELETE FROM admin_sessions WHERE expires < ?").bind(Date.now()).run();
    return reply({ ok: true, token: token2 });
  }
  const token = String(req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const tokenHash = await sha256Hex(token);
  const session = token ? await d.db.prepare("SELECT expires FROM admin_sessions WHERE token_hash = ?").bind(tokenHash).first() : null;
  if (!session || session.expires < Date.now()) return reply({ ok: false, error: "\u0627\u0646\u062A\u0647\u062A \u0627\u0644\u062C\u0644\u0633\u0629\u060C \u0633\u062C\u0651\u0644 \u0627\u0644\u062F\u062E\u0648\u0644 \u0645\u0631\u0629 \u0623\u062E\u0631\u0649" }, 401);
  try {
    if (path === "/logout" && req.method === "POST") {
      await d.db.prepare("DELETE FROM admin_sessions WHERE token_hash = ?").bind(tokenHash).run();
      return reply({ ok: true });
    }
    if (path === "/overview" && req.method === "GET") {
      const [settings, live, accounts, payments] = await Promise.all([d.settings.get(), d.live.stats(), d.accounts.summary(), d.orders.summary()]);
      return reply({ ok: true, settings: masked(settings), live, accounts, payments });
    }
    if (path === "/settings" && req.method === "PUT") {
      const b = await body(req);
      if (!b) return reply({ ok: false, error: "\u0637\u0644\u0628 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D" }, 400);
      return reply({ ok: true, settings: masked(await d.settings.update(b)) });
    }
    if (path === "/accounts" && req.method === "GET") {
      const q = new URL(req.url).searchParams.get("q") ?? "";
      return reply({ ok: true, accounts: await d.accounts.list(q.slice(0, 100)) });
    }
    if (path === "/accounts/grant" && req.method === "POST") {
      const b = await body(req) ?? {};
      const days = Number(b.days ?? (await d.settings.get()).subscriptionDays);
      if (!Number.isInteger(days) || days < 1 || days > 3650) return reply({ ok: false, error: "\u0639\u062F\u062F \u0627\u0644\u0623\u064A\u0627\u0645 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D" }, 400);
      return reply({ ok: true, account: await d.accounts.grantPaid(String(b.email ?? ""), days) });
    }
    if (path === "/accounts/revoke" && req.method === "POST") {
      const b = await body(req) ?? {};
      return reply({ ok: true, account: await d.accounts.revokePaid(String(b.email ?? "")) });
    }
    if (path === "/payments" && req.method === "GET") {
      const p = await d.payments();
      const s = await d.settings.get();
      return reply({
        ok: true,
        enabled: p.enabled(),
        webhookUrl: s.paymentProvider === "none" ? "" : p.webhookUrl(),
        summary: await d.orders.summary(),
        orders: await d.orders.recent(100)
      });
    }
    if (path === "/payments/test" && req.method === "POST") {
      const provider = (await d.payments()).provider();
      if (!provider) return reply({ ok: false, error: "\u0627\u062E\u062A\u0631 \u0645\u0632\u0648\u0651\u062F \u0627\u0644\u062F\u0641\u0639 \u0648\u0627\u062D\u0641\u0638 \u0627\u0644\u0645\u0641\u062A\u0627\u062D \u0627\u0644\u0633\u0631\u064A \u0623\u0648\u0644\u0627\u064B" });
      const r = await provider.testConnection();
      return reply(r.ok ? { ok: true, message: r.message } : { ok: false, error: r.message });
    }
    if (path === "/payments/confirm" && req.method === "POST") {
      const b = await body(req) ?? {};
      return reply({ ok: true, status: await (await d.payments()).confirm(String(b.orderId ?? "")) });
    }
  } catch (err) {
    if (err instanceof SettingsError || err instanceof AccountError || err instanceof PaymentError) return reply({ ok: false, error: err.message }, 400);
    console.error("admin error", err);
    return reply({ ok: false, error: "\u062E\u0637\u0623 \u0641\u064A \u0627\u0644\u062E\u0627\u062F\u0645" }, 500);
  }
  return reply({ ok: false, error: "\u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" }, 404);
}
__name(handleAdmin, "handleAdmin");

// src/worker/room.ts
import { DurableObject } from "cloudflare:workers";

// content/items.json
var items_default = [
  {
    id: "cat",
    name: "\u0642\u0637\u0629",
    aliases: [
      "\u0642\u0637\u0647",
      "\u0628\u0633\u0629",
      "\u0628\u0633",
      "\u0642\u0637",
      "\u0647\u0631\u0629"
    ],
    icon: "\u{1F431}",
    category: "\u062D\u064A\u0648\u0627\u0646\u0627\u062A",
    yes: [
      "living",
      "animal",
      "pet",
      "fur",
      "legs",
      "sound",
      "soft"
    ],
    sometimes: [
      "home",
      "outdoor",
      "play",
      "handheld",
      "light",
      "kids",
      "daily"
    ]
  },
  {
    id: "dog",
    name: "\u0643\u0644\u0628",
    aliases: [
      "\u062C\u0631\u0648",
      "\u0643\u0644\u0627\u0628"
    ],
    icon: "\u{1F436}",
    category: "\u062D\u064A\u0648\u0627\u0646\u0627\u062A",
    yes: [
      "living",
      "animal",
      "pet",
      "fur",
      "legs",
      "sound",
      "outdoor"
    ],
    sometimes: [
      "home",
      "soft",
      "play",
      "dangerous",
      "big",
      "kids"
    ]
  },
  {
    id: "camel",
    name: "\u062C\u0645\u0644",
    aliases: [
      "\u0628\u0639\u064A\u0631",
      "\u0646\u0627\u0642\u0629",
      "\u0646\u0627\u0642\u0647"
    ],
    icon: "\u{1F42A}",
    category: "\u062D\u064A\u0648\u0627\u0646\u0627\u062A",
    yes: [
      "living",
      "animal",
      "legs",
      "sound",
      "big",
      "heavy",
      "desert",
      "farm",
      "fur"
    ],
    sometimes: [
      "edible",
      "cooked",
      "expensive",
      "travel"
    ]
  },
  {
    id: "fish",
    name: "\u0633\u0645\u0643\u0629",
    aliases: [
      "\u0633\u0645\u0643",
      "\u0633\u0645\u0643\u0647"
    ],
    icon: "\u{1F41F}",
    category: "\u062D\u064A\u0648\u0627\u0646\u0627\u062A",
    yes: [
      "living",
      "animal",
      "sea"
    ],
    sometimes: [
      "edible",
      "cooked",
      "pet",
      "small",
      "home",
      "fridge",
      "smell",
      "handheld",
      "light",
      "many_colors",
      "kitchen"
    ]
  },
  {
    id: "bird",
    name: "\u0639\u0635\u0641\u0648\u0631",
    aliases: [
      "\u0637\u064A\u0631",
      "\u0637\u0627\u0626\u0631",
      "\u0639\u0635\u0641\u0648\u0631\u0647"
    ],
    icon: "\u{1F426}",
    category: "\u062D\u064A\u0648\u0627\u0646\u0627\u062A",
    yes: [
      "living",
      "animal",
      "flies",
      "sound",
      "legs",
      "small",
      "fur",
      "eggs",
      "outdoor",
      "light"
    ],
    sometimes: [
      "pet",
      "home",
      "handheld",
      "many_colors",
      "daily"
    ]
  },
  {
    id: "horse",
    name: "\u062D\u0635\u0627\u0646",
    aliases: [
      "\u062E\u064A\u0644",
      "\u0641\u0631\u0633"
    ],
    icon: "\u{1F434}",
    category: "\u062D\u064A\u0648\u0627\u0646\u0627\u062A",
    yes: [
      "living",
      "animal",
      "big",
      "heavy",
      "legs",
      "sound",
      "fur",
      "farm",
      "outdoor"
    ],
    sometimes: [
      "expensive",
      "sport",
      "play",
      "travel"
    ]
  },
  {
    id: "cow",
    name: "\u0628\u0642\u0631\u0629",
    aliases: [
      "\u0628\u0642\u0631\u0647",
      "\u062B\u0648\u0631",
      "\u0628\u0642\u0631"
    ],
    icon: "\u{1F404}",
    category: "\u062D\u064A\u0648\u0627\u0646\u0627\u062A",
    yes: [
      "living",
      "animal",
      "big",
      "heavy",
      "legs",
      "sound",
      "fur",
      "farm",
      "outdoor"
    ],
    sometimes: [
      "edible",
      "cooked"
    ]
  },
  {
    id: "sheep",
    name: "\u062E\u0631\u0648\u0641",
    aliases: [
      "\u063A\u0646\u0645",
      "\u062E\u0627\u0631\u0648\u0641",
      "\u0646\u0639\u062C\u0629"
    ],
    icon: "\u{1F411}",
    category: "\u062D\u064A\u0648\u0627\u0646\u0627\u062A",
    yes: [
      "living",
      "animal",
      "legs",
      "sound",
      "fur",
      "farm",
      "outdoor",
      "soft"
    ],
    sometimes: [
      "edible",
      "cooked",
      "desert",
      "gift"
    ]
  },
  {
    id: "chicken",
    name: "\u062F\u062C\u0627\u062C\u0629",
    aliases: [
      "\u062F\u062C\u0627\u062C",
      "\u062F\u062C\u0627\u062C\u0647",
      "\u0641\u0631\u062E\u0629"
    ],
    icon: "\u{1F414}",
    category: "\u062D\u064A\u0648\u0627\u0646\u0627\u062A",
    yes: [
      "living",
      "animal",
      "legs",
      "sound",
      "fur",
      "eggs",
      "farm"
    ],
    sometimes: [
      "edible",
      "cooked",
      "fridge",
      "flies",
      "kitchen"
    ]
  },
  {
    id: "lion",
    name: "\u0623\u0633\u062F",
    aliases: [
      "\u0627\u0633\u062F",
      "\u0633\u0628\u0639"
    ],
    icon: "\u{1F981}",
    category: "\u062D\u064A\u0648\u0627\u0646\u0627\u062A",
    yes: [
      "living",
      "animal",
      "legs",
      "sound",
      "fur",
      "dangerous",
      "big",
      "outdoor",
      "heavy"
    ],
    sometimes: []
  },
  {
    id: "elephant",
    name: "\u0641\u064A\u0644",
    aliases: [
      "\u0641\u064A\u0644\u0647",
      "\u0627\u0641\u064A\u0627\u0644"
    ],
    icon: "\u{1F418}",
    category: "\u062D\u064A\u0648\u0627\u0646\u0627\u062A",
    yes: [
      "living",
      "animal",
      "legs",
      "sound",
      "big",
      "heavy",
      "outdoor",
      "long"
    ],
    sometimes: [
      "dangerous"
    ]
  },
  {
    id: "giraffe",
    name: "\u0632\u0631\u0627\u0641\u0629",
    aliases: [
      "\u0632\u0631\u0627\u0641\u0647"
    ],
    icon: "\u{1F992}",
    category: "\u062D\u064A\u0648\u0627\u0646\u0627\u062A",
    yes: [
      "living",
      "animal",
      "legs",
      "big",
      "heavy",
      "outdoor",
      "long",
      "fur"
    ],
    sometimes: []
  },
  {
    id: "monkey",
    name: "\u0642\u0631\u062F",
    aliases: [
      "\u0642\u0631\u062F\u0647",
      "\u0633\u0639\u062F\u0627\u0646"
    ],
    icon: "\u{1F412}",
    category: "\u062D\u064A\u0648\u0627\u0646\u0627\u062A",
    yes: [
      "living",
      "animal",
      "legs",
      "sound",
      "fur",
      "outdoor"
    ],
    sometimes: [
      "play",
      "dangerous"
    ]
  },
  {
    id: "rabbit",
    name: "\u0623\u0631\u0646\u0628",
    aliases: [
      "\u0627\u0631\u0646\u0628",
      "\u0627\u0631\u0627\u0646\u0628"
    ],
    icon: "\u{1F430}",
    category: "\u062D\u064A\u0648\u0627\u0646\u0627\u062A",
    yes: [
      "living",
      "animal",
      "legs",
      "fur",
      "soft",
      "handheld",
      "light"
    ],
    sometimes: [
      "pet",
      "home",
      "outdoor",
      "kids",
      "play",
      "farm",
      "edible"
    ]
  },
  {
    id: "turtle",
    name: "\u0633\u0644\u062D\u0641\u0627\u0629",
    aliases: [
      "\u0633\u0644\u062D\u0641\u0627\u0647",
      "\u0633\u0644\u062D\u0641\u0627\u062A"
    ],
    icon: "\u{1F422}",
    category: "\u062D\u064A\u0648\u0627\u0646\u0627\u062A",
    yes: [
      "living",
      "animal",
      "legs",
      "eggs"
    ],
    sometimes: [
      "sea",
      "pet",
      "home",
      "outdoor",
      "handheld",
      "small"
    ]
  },
  {
    id: "snake",
    name: "\u062B\u0639\u0628\u0627\u0646",
    aliases: [
      "\u062D\u064A\u0629",
      "\u0627\u0641\u0639\u0649",
      "\u062D\u064A\u0647"
    ],
    icon: "\u{1F40D}",
    category: "\u062D\u064A\u0648\u0627\u0646\u0627\u062A",
    yes: [
      "living",
      "animal",
      "long",
      "eggs",
      "outdoor",
      "dangerous"
    ],
    sometimes: [
      "desert"
    ]
  },
  {
    id: "bee",
    name: "\u0646\u062D\u0644\u0629",
    aliases: [
      "\u0646\u062D\u0644",
      "\u0646\u062D\u0644\u0647"
    ],
    icon: "\u{1F41D}",
    category: "\u062D\u064A\u0648\u0627\u0646\u0627\u062A",
    yes: [
      "living",
      "animal",
      "flies",
      "small",
      "light",
      "sound",
      "legs",
      "outdoor"
    ],
    sometimes: [
      "farm",
      "dangerous"
    ]
  },
  {
    id: "butterfly",
    name: "\u0641\u0631\u0627\u0634\u0629",
    aliases: [
      "\u0641\u0631\u0627\u0634\u0647"
    ],
    icon: "\u{1F98B}",
    category: "\u062D\u064A\u0648\u0627\u0646\u0627\u062A",
    yes: [
      "living",
      "animal",
      "flies",
      "small",
      "light",
      "legs",
      "outdoor",
      "many_colors"
    ],
    sometimes: []
  },
  {
    id: "falcon",
    name: "\u0635\u0642\u0631",
    aliases: [
      "\u0634\u0627\u0647\u064A\u0646",
      "\u0635\u0642\u0648\u0631"
    ],
    icon: "\u{1F985}",
    category: "\u062D\u064A\u0648\u0627\u0646\u0627\u062A",
    yes: [
      "living",
      "animal",
      "flies",
      "legs",
      "fur",
      "sound",
      "eggs",
      "outdoor",
      "expensive"
    ],
    sometimes: [
      "pet",
      "dangerous",
      "sport",
      "desert"
    ]
  },
  {
    id: "whale",
    name: "\u062D\u0648\u062A",
    aliases: [
      "\u062D\u064A\u062A\u0627\u0646"
    ],
    icon: "\u{1F40B}",
    category: "\u062D\u064A\u0648\u0627\u0646\u0627\u062A",
    yes: [
      "living",
      "animal",
      "sea",
      "big",
      "heavy"
    ],
    sometimes: [
      "dangerous",
      "sound"
    ]
  },
  {
    id: "duck",
    name: "\u0628\u0637\u0629",
    aliases: [
      "\u0628\u0637\u0647",
      "\u0628\u0637"
    ],
    icon: "\u{1F986}",
    category: "\u062D\u064A\u0648\u0627\u0646\u0627\u062A",
    yes: [
      "living",
      "animal",
      "flies",
      "legs",
      "fur",
      "sound",
      "eggs",
      "sea",
      "farm"
    ],
    sometimes: [
      "edible",
      "pet",
      "kids"
    ]
  },
  {
    id: "ant",
    name: "\u0646\u0645\u0644\u0629",
    aliases: [
      "\u0646\u0645\u0644",
      "\u0646\u0645\u0644\u0647"
    ],
    icon: "\u{1F41C}",
    category: "\u062D\u064A\u0648\u0627\u0646\u0627\u062A",
    yes: [
      "living",
      "animal",
      "legs",
      "small",
      "light"
    ],
    sometimes: [
      "home",
      "outdoor",
      "daily"
    ]
  },
  {
    id: "palm",
    name: "\u0646\u062E\u0644\u0629",
    aliases: [
      "\u0646\u062E\u0644\u0647",
      "\u0646\u062E\u0644"
    ],
    icon: "\u{1F334}",
    category: "\u0646\u0628\u0627\u062A\u0627\u062A",
    yes: [
      "living",
      "plant",
      "grown",
      "big",
      "heavy",
      "outdoor",
      "long"
    ],
    sometimes: [
      "farm",
      "desert",
      "wood"
    ]
  },
  {
    id: "rose",
    name: "\u0648\u0631\u062F\u0629",
    aliases: [
      "\u0648\u0631\u062F\u0647",
      "\u0648\u0631\u062F",
      "\u0632\u0647\u0631\u0629",
      "\u0632\u0647\u0631\u0647"
    ],
    icon: "\u{1F339}",
    category: "\u0646\u0628\u0627\u062A\u0627\u062A",
    yes: [
      "living",
      "plant",
      "grown",
      "smell",
      "handheld",
      "light",
      "many_colors"
    ],
    sometimes: [
      "sharp",
      "home",
      "outdoor",
      "gift"
    ]
  },
  {
    id: "cactus",
    name: "\u0635\u0628\u0627\u0631",
    aliases: [
      "\u0635\u0628\u0627\u0631\u0629",
      "\u0635\u0628\u0627\u0631\u0647"
    ],
    icon: "\u{1F335}",
    category: "\u0646\u0628\u0627\u062A\u0627\u062A",
    yes: [
      "living",
      "plant",
      "grown",
      "sharp",
      "desert"
    ],
    sometimes: [
      "home",
      "outdoor",
      "small"
    ]
  },
  {
    id: "tree",
    name: "\u0634\u062C\u0631\u0629",
    aliases: [
      "\u0634\u062C\u0631\u0647",
      "\u0634\u062C\u0631"
    ],
    icon: "\u{1F333}",
    category: "\u0646\u0628\u0627\u062A\u0627\u062A",
    yes: [
      "living",
      "plant",
      "grown",
      "big",
      "heavy",
      "outdoor",
      "wood"
    ],
    sometimes: [
      "farm"
    ]
  },
  {
    id: "mint",
    name: "\u0646\u0639\u0646\u0627\u0639",
    aliases: [
      "\u0646\u0639\u0646\u0639"
    ],
    icon: "\u{1F33F}",
    category: "\u0646\u0628\u0627\u062A\u0627\u062A",
    yes: [
      "living",
      "plant",
      "grown",
      "edible",
      "smell",
      "light",
      "handheld",
      "kitchen"
    ],
    sometimes: [
      "farm",
      "fridge",
      "home",
      "drinkable"
    ]
  },
  {
    id: "wheat",
    name: "\u0642\u0645\u062D",
    aliases: [
      "\u0633\u0646\u0628\u0644\u0629",
      "\u062D\u0646\u0637\u0629"
    ],
    icon: "\u{1F33E}",
    category: "\u0646\u0628\u0627\u062A\u0627\u062A",
    yes: [
      "living",
      "plant",
      "grown",
      "farm",
      "outdoor",
      "light"
    ],
    sometimes: [
      "edible"
    ]
  },
  {
    id: "apple",
    name: "\u062A\u0641\u0627\u062D\u0629",
    aliases: [
      "\u062A\u0641\u0627\u062D\u0647",
      "\u062A\u0641\u0627\u062D"
    ],
    icon: "\u{1F34E}",
    category: "\u0641\u0648\u0627\u0643\u0647",
    yes: [
      "grown",
      "fruit",
      "edible",
      "sweet",
      "round",
      "kitchen",
      "home",
      "handheld",
      "light"
    ],
    sometimes: [
      "small",
      "fridge",
      "many_colors",
      "daily"
    ]
  },
  {
    id: "banana",
    name: "\u0645\u0648\u0632\u0629",
    aliases: [
      "\u0645\u0648\u0632\u0647",
      "\u0645\u0648\u0632"
    ],
    icon: "\u{1F34C}",
    category: "\u0641\u0648\u0627\u0643\u0647",
    yes: [
      "grown",
      "fruit",
      "edible",
      "sweet",
      "kitchen",
      "home",
      "handheld",
      "light",
      "soft",
      "long"
    ],
    sometimes: [
      "daily"
    ]
  },
  {
    id: "dates",
    name: "\u062A\u0645\u0631",
    aliases: [
      "\u062A\u0645\u0631\u0629",
      "\u062A\u0645\u0631\u0647",
      "\u0631\u0637\u0628"
    ],
    icon: "\u{1F330}",
    category: "\u0641\u0648\u0627\u0643\u0647",
    yes: [
      "grown",
      "fruit",
      "edible",
      "sweet",
      "small",
      "kitchen",
      "home",
      "handheld",
      "light",
      "every_home",
      "daily",
      "desert"
    ],
    sometimes: [
      "soft",
      "gift"
    ]
  },
  {
    id: "orange",
    name: "\u0628\u0631\u062A\u0642\u0627\u0644\u0629",
    aliases: [
      "\u0628\u0631\u062A\u0642\u0627\u0644",
      "\u0628\u0631\u062A\u0642\u0627\u0644\u0647"
    ],
    icon: "\u{1F34A}",
    category: "\u0641\u0648\u0627\u0643\u0647",
    yes: [
      "grown",
      "fruit",
      "edible",
      "sweet",
      "round",
      "kitchen",
      "home",
      "handheld",
      "light",
      "smell"
    ],
    sometimes: [
      "fridge",
      "drinkable"
    ]
  },
  {
    id: "grapes",
    name: "\u0639\u0646\u0628",
    aliases: [
      "\u0639\u0646\u0628\u0629",
      "\u0639\u0646\u0628\u0647"
    ],
    icon: "\u{1F347}",
    category: "\u0641\u0648\u0627\u0643\u0647",
    yes: [
      "grown",
      "fruit",
      "edible",
      "sweet",
      "kitchen",
      "home",
      "handheld",
      "light",
      "multi_part"
    ],
    sometimes: [
      "fridge",
      "many_colors",
      "small"
    ]
  },
  {
    id: "watermelon",
    name: "\u0628\u0637\u064A\u062E",
    aliases: [
      "\u0628\u0637\u064A\u062E\u0629",
      "\u062D\u0628\u062D\u0628",
      "\u062C\u062D"
    ],
    icon: "\u{1F349}",
    category: "\u0641\u0648\u0627\u0643\u0647",
    yes: [
      "grown",
      "fruit",
      "edible",
      "sweet",
      "round",
      "heavy",
      "kitchen",
      "home"
    ],
    sometimes: [
      "fridge"
    ]
  },
  {
    id: "strawberry",
    name: "\u0641\u0631\u0627\u0648\u0644\u0629",
    aliases: [
      "\u0641\u0631\u0627\u0648\u0644\u0647",
      "\u0641\u0631\u0627\u0648\u0644\u0627"
    ],
    icon: "\u{1F353}",
    category: "\u0641\u0648\u0627\u0643\u0647",
    yes: [
      "grown",
      "fruit",
      "edible",
      "sweet",
      "small",
      "kitchen",
      "home",
      "handheld",
      "light"
    ],
    sometimes: [
      "fridge"
    ]
  },
  {
    id: "mango",
    name: "\u0645\u0627\u0646\u062C\u0648",
    aliases: [
      "\u0645\u0627\u0646\u062C\u0627",
      "\u0645\u0646\u062C\u0627"
    ],
    icon: "\u{1F96D}",
    category: "\u0641\u0648\u0627\u0643\u0647",
    yes: [
      "grown",
      "fruit",
      "edible",
      "sweet",
      "kitchen",
      "home",
      "handheld",
      "light",
      "smell"
    ],
    sometimes: [
      "fridge"
    ]
  },
  {
    id: "lemon",
    name: "\u0644\u064A\u0645\u0648\u0646",
    aliases: [
      "\u0644\u064A\u0645\u0648\u0646\u0629",
      "\u0644\u064A\u0645\u0648\u0646\u0647",
      "\u0644\u0648\u0645\u064A"
    ],
    icon: "\u{1F34B}",
    category: "\u0641\u0648\u0627\u0643\u0647",
    yes: [
      "grown",
      "fruit",
      "edible",
      "round",
      "small",
      "kitchen",
      "home",
      "handheld",
      "light",
      "smell"
    ],
    sometimes: [
      "drinkable",
      "fridge"
    ]
  },
  {
    id: "pineapple",
    name: "\u0623\u0646\u0627\u0646\u0627\u0633",
    aliases: [
      "\u0627\u0646\u0627\u0646\u0627\u0633"
    ],
    icon: "\u{1F34D}",
    category: "\u0641\u0648\u0627\u0643\u0647",
    yes: [
      "grown",
      "fruit",
      "edible",
      "sweet",
      "kitchen",
      "home",
      "handheld"
    ],
    sometimes: [
      "smell",
      "expensive",
      "sharp"
    ]
  },
  {
    id: "tomato",
    name: "\u0637\u0645\u0627\u0637\u0645",
    aliases: [
      "\u0637\u0645\u0627\u0637\u0629",
      "\u0628\u0646\u062F\u0648\u0631\u0629",
      "\u0637\u0645\u0627\u0637"
    ],
    icon: "\u{1F345}",
    category: "\u062E\u0636\u0627\u0631",
    yes: [
      "grown",
      "vegetable",
      "edible",
      "kitchen",
      "home",
      "handheld",
      "light",
      "round",
      "cooked",
      "every_home"
    ],
    sometimes: [
      "fridge",
      "daily",
      "small"
    ]
  },
  {
    id: "cucumber",
    name: "\u062E\u064A\u0627\u0631",
    aliases: [
      "\u062E\u064A\u0627\u0631\u0647"
    ],
    icon: "\u{1F952}",
    category: "\u062E\u0636\u0627\u0631",
    yes: [
      "grown",
      "vegetable",
      "edible",
      "kitchen",
      "home",
      "handheld",
      "light",
      "long"
    ],
    sometimes: [
      "fridge"
    ]
  },
  {
    id: "potato",
    name: "\u0628\u0637\u0627\u0637\u0633",
    aliases: [
      "\u0628\u0637\u0627\u0637\u0627",
      "\u0628\u0637\u0627\u0637\u0629"
    ],
    icon: "\u{1F954}",
    category: "\u062E\u0636\u0627\u0631",
    yes: [
      "grown",
      "vegetable",
      "edible",
      "kitchen",
      "home",
      "handheld",
      "light",
      "cooked"
    ],
    sometimes: []
  },
  {
    id: "carrot",
    name: "\u062C\u0632\u0631",
    aliases: [
      "\u062C\u0632\u0631\u0629",
      "\u062C\u0632\u0631\u0647"
    ],
    icon: "\u{1F955}",
    category: "\u062E\u0636\u0627\u0631",
    yes: [
      "grown",
      "vegetable",
      "edible",
      "kitchen",
      "home",
      "handheld",
      "light",
      "long"
    ],
    sometimes: [
      "fridge",
      "sweet",
      "cooked"
    ]
  },
  {
    id: "onion",
    name: "\u0628\u0635\u0644",
    aliases: [
      "\u0628\u0635\u0644\u0629",
      "\u0628\u0635\u0644\u0647"
    ],
    icon: "\u{1F9C5}",
    category: "\u062E\u0636\u0627\u0631",
    yes: [
      "grown",
      "vegetable",
      "edible",
      "kitchen",
      "home",
      "handheld",
      "light",
      "round",
      "smell",
      "cooked",
      "every_home"
    ],
    sometimes: []
  },
  {
    id: "lettuce",
    name: "\u062E\u0633",
    aliases: [
      "\u062E\u0633\u0629",
      "\u062E\u0633\u0647"
    ],
    icon: "\u{1F96C}",
    category: "\u062E\u0636\u0627\u0631",
    yes: [
      "grown",
      "vegetable",
      "edible",
      "kitchen",
      "home",
      "handheld",
      "light",
      "soft"
    ],
    sometimes: [
      "fridge"
    ]
  },
  {
    id: "corn",
    name: "\u0630\u0631\u0629",
    aliases: [
      "\u0630\u0631\u0647",
      "\u0639\u0631\u0646\u0648\u0633"
    ],
    icon: "\u{1F33D}",
    category: "\u062E\u0636\u0627\u0631",
    yes: [
      "grown",
      "vegetable",
      "edible",
      "kitchen",
      "home",
      "handheld",
      "light",
      "long",
      "cooked"
    ],
    sometimes: [
      "sweet",
      "hot"
    ]
  },
  {
    id: "eggplant",
    name: "\u0628\u0627\u0630\u0646\u062C\u0627\u0646",
    aliases: [
      "\u0628\u062A\u0646\u062C\u0627\u0646",
      "\u0628\u0627\u062F\u0646\u062C\u0627\u0646"
    ],
    icon: "\u{1F346}",
    category: "\u062E\u0636\u0627\u0631",
    yes: [
      "grown",
      "vegetable",
      "edible",
      "kitchen",
      "home",
      "handheld",
      "light",
      "cooked"
    ],
    sometimes: [
      "long"
    ]
  },
  {
    id: "bread",
    name: "\u062E\u0628\u0632",
    aliases: [
      "\u0639\u064A\u0634",
      "\u0631\u063A\u064A\u0641",
      "\u062E\u0628\u0632\u0629"
    ],
    icon: "\u{1F35E}",
    category: "\u0637\u0639\u0627\u0645",
    yes: [
      "edible",
      "kitchen",
      "home",
      "soft",
      "light",
      "handheld",
      "every_home",
      "daily",
      "man_made",
      "cooked"
    ],
    sometimes: [
      "round",
      "hot"
    ]
  },
  {
    id: "milk",
    name: "\u062D\u0644\u064A\u0628",
    aliases: [
      "\u0644\u0628\u0646"
    ],
    icon: "\u{1F95B}",
    category: "\u0637\u0639\u0627\u0645",
    yes: [
      "drinkable",
      "liquid",
      "kitchen",
      "home",
      "fridge",
      "every_home"
    ],
    sometimes: [
      "daily",
      "hot",
      "sweet"
    ]
  },
  {
    id: "egg",
    name: "\u0628\u064A\u0636\u0629",
    aliases: [
      "\u0628\u064A\u0636",
      "\u0628\u064A\u0636\u0647"
    ],
    icon: "\u{1F95A}",
    category: "\u0637\u0639\u0627\u0645",
    yes: [
      "edible",
      "cooked",
      "kitchen",
      "home",
      "small",
      "handheld",
      "light",
      "breakable",
      "fridge",
      "round",
      "every_home"
    ],
    sometimes: [
      "daily"
    ]
  },
  {
    id: "rice",
    name: "\u0623\u0631\u0632",
    aliases: [
      "\u0631\u0632",
      "\u0627\u0631\u0632"
    ],
    icon: "\u{1F35A}",
    category: "\u0637\u0639\u0627\u0645",
    yes: [
      "edible",
      "cooked",
      "kitchen",
      "home",
      "every_home",
      "daily",
      "hot",
      "grown"
    ],
    sometimes: []
  },
  {
    id: "cheese",
    name: "\u062C\u0628\u0646",
    aliases: [
      "\u062C\u0628\u0646\u0629",
      "\u062C\u0628\u0646\u0647"
    ],
    icon: "\u{1F9C0}",
    category: "\u0637\u0639\u0627\u0645",
    yes: [
      "edible",
      "kitchen",
      "home",
      "fridge",
      "soft",
      "smell",
      "man_made"
    ],
    sometimes: []
  },
  {
    id: "honey",
    name: "\u0639\u0633\u0644",
    aliases: [
      "\u0639\u0633\u0644 \u0633\u062F\u0631"
    ],
    icon: "\u{1F36F}",
    category: "\u0637\u0639\u0627\u0645",
    yes: [
      "edible",
      "sweet",
      "liquid",
      "kitchen",
      "home",
      "expensive"
    ],
    sometimes: [
      "gift"
    ]
  },
  {
    id: "chocolate",
    name: "\u0634\u0648\u0643\u0648\u0644\u0627\u062A\u0629",
    aliases: [
      "\u0634\u0648\u0643\u0648\u0644\u0627\u062A\u0647",
      "\u0634\u0648\u0643\u0644\u062A",
      "\u0634\u0648\u0643\u0644\u0627\u062A\u0647",
      "\u0634\u0643\u0648\u0644\u0627\u062A\u0647"
    ],
    icon: "\u{1F36B}",
    category: "\u0637\u0639\u0627\u0645",
    yes: [
      "edible",
      "sweet",
      "handheld",
      "light",
      "man_made",
      "kids"
    ],
    sometimes: [
      "gift",
      "fridge"
    ]
  },
  {
    id: "icecream",
    name: "\u0622\u064A\u0633 \u0643\u0631\u064A\u0645",
    aliases: [
      "\u0627\u064A\u0633\u0643\u0631\u064A\u0645",
      "\u0628\u0648\u0638\u0629",
      "\u0627\u064A\u0633 \u0643\u0631\u064A\u0645",
      "\u0622\u064A\u0633\u0643\u0631\u064A\u0645"
    ],
    icon: "\u{1F366}",
    category: "\u0637\u0639\u0627\u0645",
    yes: [
      "edible",
      "sweet",
      "fridge",
      "soft",
      "kids",
      "man_made",
      "many_colors"
    ],
    sometimes: []
  },
  {
    id: "pizza",
    name: "\u0628\u064A\u062A\u0632\u0627",
    aliases: [
      "\u0628\u064A\u062A\u0632\u0647"
    ],
    icon: "\u{1F355}",
    category: "\u0637\u0639\u0627\u0645",
    yes: [
      "edible",
      "cooked",
      "hot",
      "round",
      "smell",
      "man_made"
    ],
    sometimes: [
      "multi_part"
    ]
  },
  {
    id: "cake",
    name: "\u0643\u064A\u0643\u0629",
    aliases: [
      "\u0643\u064A\u0643",
      "\u0643\u064A\u0643\u0647",
      "\u0643\u0639\u0643\u0629",
      "\u062A\u0648\u0631\u062A\u0629"
    ],
    icon: "\u{1F382}",
    category: "\u0637\u0639\u0627\u0645",
    yes: [
      "edible",
      "sweet",
      "cooked",
      "soft",
      "man_made",
      "gift"
    ],
    sometimes: [
      "many_colors",
      "fridge"
    ]
  },
  {
    id: "coffee",
    name: "\u0642\u0647\u0648\u0629",
    aliases: [
      "\u0642\u0647\u0648\u0647",
      "\u0643\u0648\u0641\u064A"
    ],
    icon: "\u2615",
    category: "\u0637\u0639\u0627\u0645",
    yes: [
      "drinkable",
      "hot",
      "liquid",
      "smell",
      "every_home",
      "daily"
    ],
    sometimes: [
      "kitchen",
      "home",
      "sweet"
    ]
  },
  {
    id: "tea",
    name: "\u0634\u0627\u064A",
    aliases: [
      "\u0634\u0627\u0647\u064A"
    ],
    icon: "\u{1F375}",
    category: "\u0637\u0639\u0627\u0645",
    yes: [
      "drinkable",
      "hot",
      "liquid",
      "every_home",
      "daily",
      "kitchen",
      "home"
    ],
    sometimes: [
      "sweet",
      "smell"
    ]
  },
  {
    id: "water",
    name: "\u0645\u0627\u0621",
    aliases: [
      "\u0645\u0648\u064A\u0629",
      "\u0645\u0648\u064A\u0647",
      "\u0645\u064A"
    ],
    icon: "\u{1F4A7}",
    category: "\u0637\u0639\u0627\u0645",
    yes: [
      "drinkable",
      "liquid",
      "every_home",
      "daily",
      "transparent"
    ],
    sometimes: [
      "fridge",
      "kitchen",
      "home",
      "outdoor"
    ]
  },
  {
    id: "juice",
    name: "\u0639\u0635\u064A\u0631",
    aliases: [
      "\u0639\u0635\u064A\u0631\u0627\u062A"
    ],
    icon: "\u{1F9C3}",
    category: "\u0637\u0639\u0627\u0645",
    yes: [
      "drinkable",
      "sweet",
      "liquid",
      "fridge",
      "many_colors"
    ],
    sometimes: [
      "kids"
    ]
  },
  {
    id: "burger",
    name: "\u0628\u0631\u062C\u0631",
    aliases: [
      "\u0628\u0631\u063A\u0631",
      "\u0647\u0645\u0628\u0631\u062C\u0631"
    ],
    icon: "\u{1F354}",
    category: "\u0637\u0639\u0627\u0645",
    yes: [
      "edible",
      "cooked",
      "hot",
      "man_made",
      "multi_part",
      "smell"
    ],
    sometimes: []
  },
  {
    id: "spoon",
    name: "\u0645\u0644\u0639\u0642\u0629",
    aliases: [
      "\u0645\u0639\u0644\u0642\u0629",
      "\u0645\u0644\u0639\u0642\u0647",
      "\u0645\u0639\u0644\u0642\u0647",
      "\u062E\u0627\u0634\u0648\u0642\u0629",
      "\u062E\u0627\u0634\u0648\u0642\u0647",
      "\u0645\u063A\u0631\u0641\u0629",
      "\u0645\u063A\u0631\u0641\u0647"
    ],
    icon: "\u{1F944}",
    category: "\u0645\u0637\u0628\u062E",
    yes: [
      "man_made",
      "kitchen",
      "home",
      "handheld",
      "light",
      "every_home",
      "daily"
    ],
    sometimes: [
      "metal",
      "plastic",
      "small"
    ]
  },
  {
    id: "knife",
    name: "\u0633\u0643\u064A\u0646",
    aliases: [
      "\u0633\u0643\u064A\u0646\u0629",
      "\u0633\u0643\u064A\u0646\u0647"
    ],
    icon: "\u{1F52A}",
    category: "\u0645\u0637\u0628\u062E",
    yes: [
      "man_made",
      "metal",
      "sharp",
      "kitchen",
      "home",
      "handheld",
      "every_home",
      "dangerous"
    ],
    sometimes: [
      "wood",
      "plastic",
      "long"
    ]
  },
  {
    id: "cup",
    name: "\u0643\u0648\u0628",
    aliases: [
      "\u0643\u0627\u0633\u0629",
      "\u0643\u0627\u0633\u0647",
      "\u0643\u0627\u0633",
      "\u0641\u0646\u062C\u0627\u0646",
      "\u0643\u0623\u0633"
    ],
    icon: "\u{1F964}",
    category: "\u0645\u0637\u0628\u062E",
    yes: [
      "man_made",
      "kitchen",
      "home",
      "round",
      "handheld",
      "light",
      "every_home",
      "daily",
      "container"
    ],
    sometimes: [
      "glass",
      "plastic",
      "breakable",
      "transparent",
      "many_colors"
    ]
  },
  {
    id: "fridge_item",
    name: "\u062B\u0644\u0627\u062C\u0629",
    aliases: [
      "\u062B\u0644\u0627\u062C\u0647",
      "\u0628\u0631\u0627\u062F"
    ],
    icon: "\u{1F9CA}",
    category: "\u0645\u0637\u0628\u062E",
    yes: [
      "man_made",
      "electric",
      "big",
      "heavy",
      "kitchen",
      "home",
      "every_home",
      "metal",
      "opens",
      "container",
      "expensive"
    ],
    sometimes: [
      "sound",
      "light_source"
    ]
  },
  {
    id: "plate",
    name: "\u0635\u062D\u0646",
    aliases: [
      "\u0637\u0628\u0642",
      "\u0635\u062D\u0648\u0646"
    ],
    icon: "\u{1F37D}\uFE0F",
    category: "\u0645\u0637\u0628\u062E",
    yes: [
      "man_made",
      "kitchen",
      "home",
      "round",
      "handheld",
      "light",
      "every_home",
      "daily"
    ],
    sometimes: [
      "breakable",
      "glass",
      "plastic",
      "many_colors"
    ]
  },
  {
    id: "pot",
    name: "\u0642\u062F\u0631",
    aliases: [
      "\u062C\u062F\u0631",
      "\u0637\u0646\u062C\u0631\u0629",
      "\u0637\u0646\u062C\u0631\u0647"
    ],
    icon: "\u{1F372}",
    category: "\u0645\u0637\u0628\u062E",
    yes: [
      "man_made",
      "metal",
      "kitchen",
      "home",
      "every_home",
      "container",
      "hot"
    ],
    sometimes: [
      "heavy",
      "big",
      "opens"
    ]
  },
  {
    id: "pan",
    name: "\u0645\u0642\u0644\u0627\u0629",
    aliases: [
      "\u0645\u0642\u0644\u0627\u064A\u0647",
      "\u0637\u0627\u0648\u0629",
      "\u0645\u0642\u0644\u0627\u0647"
    ],
    icon: "\u{1F373}",
    category: "\u0645\u0637\u0628\u062E",
    yes: [
      "man_made",
      "metal",
      "kitchen",
      "home",
      "handheld",
      "hot",
      "round"
    ],
    sometimes: []
  },
  {
    id: "oven",
    name: "\u0641\u0631\u0646",
    aliases: [
      "\u0637\u0628\u0627\u062E\u0629",
      "\u0641\u0631\u0646 \u063A\u0627\u0632"
    ],
    icon: "\u{1F525}",
    category: "\u0645\u0637\u0628\u062E",
    yes: [
      "man_made",
      "big",
      "heavy",
      "kitchen",
      "home",
      "hot",
      "metal",
      "opens",
      "container",
      "every_home"
    ],
    sometimes: [
      "electric",
      "buttons",
      "light_source"
    ]
  },
  {
    id: "microwave",
    name: "\u0645\u0627\u064A\u0643\u0631\u0648\u064A\u0641",
    aliases: [
      "\u0645\u064A\u0643\u0631\u0648\u064A\u0641",
      "\u0645\u0627\u064A\u0643\u0631\u0648\u0648\u064A\u0641"
    ],
    icon: "\u{1F4DF}",
    category: "\u0645\u0637\u0628\u062E",
    yes: [
      "man_made",
      "electric",
      "kitchen",
      "home",
      "hot",
      "opens",
      "buttons",
      "container",
      "heavy"
    ],
    sometimes: [
      "sound",
      "light_source"
    ]
  },
  {
    id: "blender",
    name: "\u062E\u0644\u0627\u0637",
    aliases: [
      "\u062E\u0644\u0627\u0637\u0647"
    ],
    icon: "\u{1F300}",
    category: "\u0645\u0637\u0628\u062E",
    yes: [
      "man_made",
      "electric",
      "kitchen",
      "home",
      "sound",
      "multi_part",
      "buttons",
      "sharp"
    ],
    sometimes: [
      "plastic",
      "glass"
    ]
  },
  {
    id: "kettle",
    name: "\u063A\u0644\u0627\u064A\u0629",
    aliases: [
      "\u063A\u0644\u0627\u064A\u0647",
      "\u0643\u062A\u0644",
      "\u0633\u062E\u0627\u0646 \u0645\u0627\u0621"
    ],
    icon: "\u{1FAD6}",
    category: "\u0645\u0637\u0628\u062E",
    yes: [
      "man_made",
      "electric",
      "kitchen",
      "home",
      "hot",
      "container",
      "opens"
    ],
    sometimes: [
      "metal",
      "plastic"
    ]
  },
  {
    id: "fork",
    name: "\u0634\u0648\u0643\u0629",
    aliases: [
      "\u0634\u0648\u0643\u0647"
    ],
    icon: "\u{1F374}",
    category: "\u0645\u0637\u0628\u062E",
    yes: [
      "man_made",
      "kitchen",
      "home",
      "handheld",
      "light",
      "sharp",
      "every_home"
    ],
    sometimes: [
      "metal",
      "plastic"
    ]
  },
  {
    id: "dallah",
    name: "\u062F\u0644\u0629",
    aliases: [
      "\u062F\u0644\u0647",
      "\u062F\u0644\u0627\u0644"
    ],
    icon: "\u2615",
    category: "\u0645\u0637\u0628\u062E",
    yes: [
      "man_made",
      "metal",
      "hot",
      "container",
      "handheld"
    ],
    sometimes: [
      "kitchen",
      "home",
      "expensive",
      "gift"
    ]
  },
  {
    id: "tv",
    name: "\u062A\u0644\u0641\u0632\u064A\u0648\u0646",
    aliases: [
      "\u062A\u0644\u0641\u0627\u0632",
      "\u062A\u0644\u0641\u0632\u064A\u0648\u0646 \u0630\u0643\u064A"
    ],
    icon: "\u{1F4FA}",
    category: "\u0623\u062C\u0647\u0632\u0629",
    yes: [
      "man_made",
      "electric",
      "screen",
      "home",
      "sound",
      "light_source",
      "every_home",
      "daily",
      "expensive"
    ],
    sometimes: [
      "big",
      "play",
      "buttons",
      "breakable"
    ]
  },
  {
    id: "phone",
    name: "\u062C\u0648\u0627\u0644",
    aliases: [
      "\u0645\u0648\u0628\u0627\u064A\u0644",
      "\u0647\u0627\u062A\u0641",
      "\u062A\u0644\u0641\u0648\u0646",
      "\u062A\u0644\u064A\u0641\u0648\u0646",
      "\u0627\u064A\u0641\u0648\u0646"
    ],
    icon: "\u{1F4F1}",
    category: "\u0623\u062C\u0647\u0632\u0629",
    yes: [
      "man_made",
      "electric",
      "screen",
      "sound",
      "buttons",
      "handheld",
      "light",
      "personal",
      "daily",
      "expensive"
    ],
    sometimes: [
      "small",
      "play",
      "glass",
      "breakable",
      "many_colors",
      "light_source"
    ]
  },
  {
    id: "laptop",
    name: "\u0644\u0627\u0628\u062A\u0648\u0628",
    aliases: [
      "\u0643\u0645\u0628\u064A\u0648\u062A\u0631",
      "\u062D\u0627\u0633\u0648\u0628",
      "\u062D\u0627\u0633\u0628",
      "\u0644\u0627\u0628 \u062A\u0648\u0628"
    ],
    icon: "\u{1F4BB}",
    category: "\u0623\u062C\u0647\u0632\u0629",
    yes: [
      "man_made",
      "electric",
      "screen",
      "buttons",
      "opens",
      "sound",
      "expensive",
      "handheld"
    ],
    sometimes: [
      "personal",
      "school",
      "play"
    ]
  },
  {
    id: "camera",
    name: "\u0643\u0627\u0645\u064A\u0631\u0627",
    aliases: [
      "\u0643\u0627\u0645\u0631\u0647",
      "\u0643\u0645\u064A\u0631\u0627"
    ],
    icon: "\u{1F4F7}",
    category: "\u0623\u062C\u0647\u0632\u0629",
    yes: [
      "man_made",
      "electric",
      "buttons",
      "handheld",
      "expensive"
    ],
    sometimes: [
      "screen",
      "glass",
      "travel",
      "light_source"
    ]
  },
  {
    id: "headphones",
    name: "\u0633\u0645\u0627\u0639\u0629",
    aliases: [
      "\u0633\u0645\u0627\u0639\u0627\u062A",
      "\u0633\u0645\u0627\u0639\u0647",
      "\u0647\u064A\u062F\u0641\u0648\u0646"
    ],
    icon: "\u{1F3A7}",
    category: "\u0623\u062C\u0647\u0632\u0629",
    yes: [
      "man_made",
      "electric",
      "sound",
      "personal",
      "light",
      "handheld",
      "wearable"
    ],
    sometimes: [
      "many_colors",
      "expensive"
    ]
  },
  {
    id: "ac",
    name: "\u0645\u0643\u064A\u0641",
    aliases: [
      "\u0645\u0643\u064A\u0641 \u0647\u0648\u0627\u0621",
      "\u0633\u0628\u0644\u062A"
    ],
    icon: "\u2744\uFE0F",
    category: "\u0623\u062C\u0647\u0632\u0629",
    yes: [
      "man_made",
      "electric",
      "home",
      "big",
      "heavy",
      "sound",
      "every_home",
      "expensive"
    ],
    sometimes: []
  },
  {
    id: "washer",
    name: "\u063A\u0633\u0627\u0644\u0629",
    aliases: [
      "\u063A\u0633\u0627\u0644\u0647"
    ],
    icon: "\u{1F9FA}",
    category: "\u0623\u062C\u0647\u0632\u0629",
    yes: [
      "man_made",
      "electric",
      "home",
      "big",
      "heavy",
      "sound",
      "opens",
      "container",
      "cleaning",
      "buttons",
      "expensive"
    ],
    sometimes: [
      "bathroom"
    ]
  },
  {
    id: "vacuum",
    name: "\u0645\u0643\u0646\u0633\u0629 \u0643\u0647\u0631\u0628\u0627\u0626\u064A\u0629",
    aliases: [
      "\u0645\u0643\u0646\u0633\u0647 \u0643\u0647\u0631\u0628\u0627\u0626\u064A\u0647",
      "\u0645\u0643\u0646\u0633\u0629 \u0643\u0647\u0631\u0628\u0627\u0621"
    ],
    icon: "\u{1F50C}",
    category: "\u0623\u062C\u0647\u0632\u0629",
    yes: [
      "man_made",
      "electric",
      "home",
      "sound",
      "cleaning"
    ],
    sometimes: [
      "handheld",
      "heavy",
      "wheels"
    ]
  },
  {
    id: "remote",
    name: "\u0631\u064A\u0645\u0648\u062A",
    aliases: [
      "\u062C\u0647\u0627\u0632 \u062A\u062D\u0643\u0645",
      "\u0631\u064A\u0645\u0648\u062A \u0643\u0646\u062A\u0631\u0648\u0644"
    ],
    icon: "\u{1F39B}\uFE0F",
    category: "\u0623\u062C\u0647\u0632\u0629",
    yes: [
      "man_made",
      "electric",
      "buttons",
      "handheld",
      "light",
      "home",
      "plastic"
    ],
    sometimes: [
      "small",
      "daily",
      "play"
    ]
  },
  {
    id: "fan",
    name: "\u0645\u0631\u0648\u062D\u0629",
    aliases: [
      "\u0645\u0631\u0648\u062D\u0647",
      "\u0645\u0631\u0627\u0648\u062D"
    ],
    icon: "\u{1F300}",
    category: "\u0623\u062C\u0647\u0632\u0629",
    yes: [
      "man_made",
      "electric",
      "home",
      "sound"
    ],
    sometimes: [
      "plastic",
      "metal",
      "handheld"
    ]
  },
  {
    id: "console",
    name: "\u0628\u0644\u0627\u064A\u0633\u062A\u064A\u0634\u0646",
    aliases: [
      "\u0628\u0644\u0633\u062A\u064A\u0634\u0646",
      "\u0633\u0648\u0646\u064A",
      "\u0627\u0643\u0633 \u0628\u0648\u0643\u0633",
      "\u062C\u0647\u0627\u0632 \u0627\u0644\u0639\u0627\u0628"
    ],
    icon: "\u{1F3AE}",
    category: "\u0623\u062C\u0647\u0632\u0629",
    yes: [
      "man_made",
      "electric",
      "play",
      "buttons",
      "expensive",
      "kids",
      "home"
    ],
    sometimes: [
      "screen",
      "multi_part",
      "handheld"
    ]
  },
  {
    id: "chair",
    name: "\u0643\u0631\u0633\u064A",
    aliases: [
      "\u0643\u0631\u0633\u0649",
      "\u0643\u0631\u0627\u0633\u064A"
    ],
    icon: "\u{1FA91}",
    category: "\u0623\u062B\u0627\u062B",
    yes: [
      "man_made",
      "home",
      "legs",
      "every_home",
      "daily"
    ],
    sometimes: [
      "wood",
      "plastic",
      "metal",
      "soft"
    ]
  },
  {
    id: "bed",
    name: "\u0633\u0631\u064A\u0631",
    aliases: [
      "\u062A\u062E\u062A"
    ],
    icon: "\u{1F6CF}\uFE0F",
    category: "\u0623\u062B\u0627\u062B",
    yes: [
      "man_made",
      "home",
      "home_only",
      "big",
      "heavy",
      "soft",
      "legs",
      "bedroom",
      "every_home",
      "daily"
    ],
    sometimes: [
      "wood",
      "fabric",
      "metal",
      "expensive"
    ]
  },
  {
    id: "pillow",
    name: "\u0648\u0633\u0627\u062F\u0629",
    aliases: [
      "\u0648\u0633\u0627\u062F\u0647",
      "\u0645\u062E\u062F\u0629",
      "\u0645\u062E\u062F\u0647"
    ],
    icon: "\u{1F6CC}",
    category: "\u0623\u062B\u0627\u062B",
    yes: [
      "man_made",
      "home",
      "soft",
      "fabric",
      "light",
      "handheld",
      "bedroom",
      "every_home",
      "daily"
    ],
    sometimes: [
      "many_colors",
      "travel"
    ]
  },
  {
    id: "sofa",
    name: "\u0643\u0646\u0628",
    aliases: [
      "\u0643\u0646\u0628\u0629",
      "\u0643\u0646\u0628\u0647",
      "\u0643\u0646\u0628\u0627\u064A\u0647"
    ],
    icon: "\u{1F6CB}\uFE0F",
    category: "\u0623\u062B\u0627\u062B",
    yes: [
      "man_made",
      "home",
      "home_only",
      "big",
      "heavy",
      "soft",
      "fabric",
      "legs"
    ],
    sometimes: [
      "expensive"
    ]
  },
  {
    id: "table",
    name: "\u0637\u0627\u0648\u0644\u0629",
    aliases: [
      "\u0637\u0627\u0648\u0644\u0647",
      "\u0645\u0627\u0635\u0629",
      "\u0637\u0627\u0648\u0644\u0627\u062A"
    ],
    icon: "\u{1F7EB}",
    category: "\u0623\u062B\u0627\u062B",
    yes: [
      "man_made",
      "home",
      "legs",
      "every_home",
      "big"
    ],
    sometimes: [
      "wood",
      "plastic",
      "metal",
      "glass",
      "heavy"
    ]
  },
  {
    id: "wardrobe",
    name: "\u062E\u0632\u0627\u0646\u0629",
    aliases: [
      "\u062E\u0632\u0627\u0646\u0647",
      "\u062F\u0648\u0644\u0627\u0628",
      "\u0643\u0628\u062A"
    ],
    icon: "\u{1F5C4}\uFE0F",
    category: "\u0623\u062B\u0627\u062B",
    yes: [
      "man_made",
      "home",
      "home_only",
      "big",
      "heavy",
      "wood",
      "opens",
      "container",
      "bedroom"
    ],
    sometimes: [
      "metal"
    ]
  },
  {
    id: "door",
    name: "\u0628\u0627\u0628",
    aliases: [
      "\u0627\u0628\u0648\u0627\u0628"
    ],
    icon: "\u{1F6AA}",
    category: "\u0623\u062B\u0627\u062B",
    yes: [
      "man_made",
      "big",
      "opens",
      "every_home",
      "daily",
      "home"
    ],
    sometimes: [
      "wood",
      "metal",
      "glass",
      "heavy",
      "outdoor"
    ]
  },
  {
    id: "window",
    name: "\u0646\u0627\u0641\u0630\u0629",
    aliases: [
      "\u0646\u0627\u0641\u0630\u0647",
      "\u0634\u0628\u0627\u0643",
      "\u062F\u0631\u064A\u0634\u0629"
    ],
    icon: "\u{1FA9F}",
    category: "\u0623\u062B\u0627\u062B",
    yes: [
      "man_made",
      "glass",
      "transparent",
      "opens",
      "breakable",
      "every_home",
      "home"
    ],
    sometimes: [
      "outdoor",
      "big"
    ]
  },
  {
    id: "carpet",
    name: "\u0633\u062C\u0627\u062F\u0629",
    aliases: [
      "\u0633\u062C\u0627\u062F\u0647",
      "\u0632\u0648\u0644\u064A\u0629",
      "\u0645\u0648\u0643\u064A\u062A"
    ],
    icon: "\u{1F9F6}",
    category: "\u0623\u062B\u0627\u062B",
    yes: [
      "man_made",
      "fabric",
      "soft",
      "home",
      "every_home",
      "many_colors"
    ],
    sometimes: [
      "big",
      "heavy",
      "expensive"
    ]
  },
  {
    id: "mirror",
    name: "\u0645\u0631\u0622\u0629",
    aliases: [
      "\u0645\u0631\u0627\u064A\u0647",
      "\u0645\u0631\u0627\u064A\u0629",
      "\u0645\u0631\u0627\u064A\u0627"
    ],
    icon: "\u{1FA9E}",
    category: "\u0623\u062B\u0627\u062B",
    yes: [
      "man_made",
      "glass",
      "breakable",
      "home",
      "every_home"
    ],
    sometimes: [
      "bathroom",
      "bedroom",
      "handheld",
      "big"
    ]
  },
  {
    id: "lamp",
    name: "\u0644\u0645\u0628\u0629",
    aliases: [
      "\u0644\u0645\u0628\u0647",
      "\u0645\u0635\u0628\u0627\u062D",
      "\u0627\u0636\u0627\u0621\u0629"
    ],
    icon: "\u{1F4A1}",
    category: "\u0623\u062B\u0627\u062B",
    yes: [
      "man_made",
      "electric",
      "light_source",
      "glass",
      "home",
      "every_home",
      "daily",
      "breakable"
    ],
    sometimes: [
      "small"
    ]
  },
  {
    id: "curtain",
    name: "\u0633\u062A\u0627\u0631\u0629",
    aliases: [
      "\u0633\u062A\u0627\u0631\u0647",
      "\u0628\u0631\u062F\u0627\u064A\u0629",
      "\u0633\u062A\u0627\u0626\u0631"
    ],
    icon: "\u{1F3AD}",
    category: "\u0623\u062B\u0627\u062B",
    yes: [
      "man_made",
      "fabric",
      "home",
      "soft",
      "long"
    ],
    sometimes: [
      "many_colors",
      "bedroom"
    ]
  },
  {
    id: "toothbrush",
    name: "\u0641\u0631\u0634\u0627\u0629 \u0623\u0633\u0646\u0627\u0646",
    aliases: [
      "\u0641\u0631\u0634\u0629 \u0627\u0633\u0646\u0627\u0646",
      "\u0641\u0631\u0634\u0627\u0647 \u0627\u0633\u0646\u0627\u0646"
    ],
    icon: "\u{1FAA5}",
    category: "\u062D\u0645\u0627\u0645 \u0648\u062A\u0646\u0638\u064A\u0641",
    yes: [
      "man_made",
      "plastic",
      "bathroom",
      "personal",
      "handheld",
      "light",
      "daily",
      "every_home",
      "cleaning",
      "long"
    ],
    sometimes: [
      "many_colors",
      "electric",
      "health"
    ]
  },
  {
    id: "toothpaste",
    name: "\u0645\u0639\u062C\u0648\u0646 \u0623\u0633\u0646\u0627\u0646",
    aliases: [
      "\u0645\u0639\u062C\u0648\u0646"
    ],
    icon: "\u{1F9B7}",
    category: "\u062D\u0645\u0627\u0645 \u0648\u062A\u0646\u0638\u064A\u0641",
    yes: [
      "man_made",
      "bathroom",
      "handheld",
      "light",
      "daily",
      "every_home",
      "smell",
      "cleaning"
    ],
    sometimes: []
  },
  {
    id: "soap",
    name: "\u0635\u0627\u0628\u0648\u0646",
    aliases: [
      "\u0635\u0627\u0628\u0648\u0646\u0629",
      "\u0635\u0627\u0628\u0648\u0646\u0647"
    ],
    icon: "\u{1F9FC}",
    category: "\u062D\u0645\u0627\u0645 \u0648\u062A\u0646\u0638\u064A\u0641",
    yes: [
      "man_made",
      "bathroom",
      "cleaning",
      "smell",
      "handheld",
      "light",
      "every_home",
      "daily"
    ],
    sometimes: [
      "many_colors",
      "liquid",
      "small"
    ]
  },
  {
    id: "towel",
    name: "\u0645\u0646\u0634\u0641\u0629",
    aliases: [
      "\u0645\u0646\u0634\u0641\u0647",
      "\u0641\u0648\u0637\u0629",
      "\u0628\u0634\u0643\u064A\u0631"
    ],
    icon: "\u{1F6C1}",
    category: "\u062D\u0645\u0627\u0645 \u0648\u062A\u0646\u0638\u064A\u0641",
    yes: [
      "man_made",
      "fabric",
      "soft",
      "bathroom",
      "personal",
      "every_home",
      "daily"
    ],
    sometimes: [
      "many_colors",
      "travel"
    ]
  },
  {
    id: "shampoo",
    name: "\u0634\u0627\u0645\u0628\u0648",
    aliases: [
      "\u0634\u0627\u0645\u0628\u0648\u0648"
    ],
    icon: "\u{1F9F4}",
    category: "\u062D\u0645\u0627\u0645 \u0648\u062A\u0646\u0638\u064A\u0641",
    yes: [
      "man_made",
      "liquid",
      "bathroom",
      "cleaning",
      "smell",
      "plastic",
      "container",
      "handheld",
      "personal"
    ],
    sometimes: []
  },
  {
    id: "broom",
    name: "\u0645\u0643\u0646\u0633\u0629",
    aliases: [
      "\u0645\u0643\u0646\u0633\u0647",
      "\u0645\u0642\u0634\u0629"
    ],
    icon: "\u{1F9F9}",
    category: "\u062D\u0645\u0627\u0645 \u0648\u062A\u0646\u0638\u064A\u0641",
    yes: [
      "man_made",
      "cleaning",
      "home",
      "long"
    ],
    sometimes: [
      "wood",
      "plastic",
      "handheld",
      "every_home"
    ]
  },
  {
    id: "comb",
    name: "\u0645\u0634\u0637",
    aliases: [
      "\u0645\u0634\u0627\u0637",
      "\u0641\u0631\u0634\u0627\u0629 \u0634\u0639\u0631"
    ],
    icon: "\u{1FAAE}",
    category: "\u062D\u0645\u0627\u0645 \u0648\u062A\u0646\u0638\u064A\u0641",
    yes: [
      "man_made",
      "plastic",
      "personal",
      "handheld",
      "light"
    ],
    sometimes: [
      "small",
      "bathroom",
      "bedroom",
      "many_colors"
    ]
  },
  {
    id: "clock",
    name: "\u0633\u0627\u0639\u0629",
    aliases: [
      "\u0633\u0627\u0639\u0647",
      "\u0633\u0627\u0639\u0629 \u064A\u062F"
    ],
    icon: "\u231A",
    category: "\u0645\u0644\u0627\u0628\u0633 \u0648\u0625\u0643\u0633\u0633\u0648\u0627\u0631\u0627\u062A",
    yes: [
      "man_made"
    ],
    sometimes: [
      "round",
      "sound",
      "electric",
      "wearable",
      "metal",
      "small",
      "glass",
      "home",
      "expensive",
      "gift",
      "daily",
      "personal",
      "buttons"
    ]
  },
  {
    id: "glasses",
    name: "\u0646\u0638\u0627\u0631\u0629",
    aliases: [
      "\u0646\u0638\u0627\u0631\u0647",
      "\u0646\u0638\u0627\u0631\u0627\u062A"
    ],
    icon: "\u{1F453}",
    category: "\u0645\u0644\u0627\u0628\u0633 \u0648\u0625\u0643\u0633\u0633\u0648\u0627\u0631\u0627\u062A",
    yes: [
      "man_made",
      "wearable",
      "personal",
      "handheld",
      "light",
      "breakable"
    ],
    sometimes: [
      "glass",
      "plastic",
      "metal",
      "small",
      "expensive",
      "transparent",
      "daily"
    ]
  },
  {
    id: "shirt",
    name: "\u0642\u0645\u064A\u0635",
    aliases: [
      "\u062A\u064A\u0634\u064A\u0631\u062A",
      "\u0628\u0644\u0648\u0632\u0629",
      "\u062A\u064A\u0634\u0631\u062A"
    ],
    icon: "\u{1F455}",
    category: "\u0645\u0644\u0627\u0628\u0633 \u0648\u0625\u0643\u0633\u0633\u0648\u0627\u0631\u0627\u062A",
    yes: [
      "man_made",
      "fabric",
      "wearable",
      "soft",
      "light",
      "personal",
      "every_home",
      "daily",
      "many_colors"
    ],
    sometimes: []
  },
  {
    id: "shoe",
    name: "\u062D\u0630\u0627\u0621",
    aliases: [
      "\u062C\u0632\u0645\u0629",
      "\u062C\u0632\u0645\u0647",
      "\u0646\u0639\u0627\u0644",
      "\u0643\u0646\u062F\u0631\u0629",
      "\u062C\u0648\u062A\u064A"
    ],
    icon: "\u{1F45F}",
    category: "\u0645\u0644\u0627\u0628\u0633 \u0648\u0625\u0643\u0633\u0633\u0648\u0627\u0631\u0627\u062A",
    yes: [
      "man_made",
      "wearable",
      "personal",
      "outdoor",
      "daily",
      "every_home",
      "many_colors",
      "multi_part"
    ],
    sometimes: [
      "fabric",
      "plastic",
      "expensive",
      "sport"
    ]
  },
  {
    id: "shemagh",
    name: "\u0634\u0645\u0627\u063A",
    aliases: [
      "\u063A\u062A\u0631\u0629",
      "\u063A\u062A\u0631\u0647"
    ],
    icon: "\u{1F9E3}",
    category: "\u0645\u0644\u0627\u0628\u0633 \u0648\u0625\u0643\u0633\u0633\u0648\u0627\u0631\u0627\u062A",
    yes: [
      "man_made",
      "fabric",
      "wearable",
      "soft",
      "light",
      "personal"
    ],
    sometimes: [
      "many_colors",
      "daily",
      "gift"
    ]
  },
  {
    id: "abaya",
    name: "\u0639\u0628\u0627\u0621\u0629",
    aliases: [
      "\u0639\u0628\u0627\u064A\u0647",
      "\u0639\u0628\u0627\u064A\u0629",
      "\u0628\u0634\u062A"
    ],
    icon: "\u{1F9E5}",
    category: "\u0645\u0644\u0627\u0628\u0633 \u0648\u0625\u0643\u0633\u0633\u0648\u0627\u0631\u0627\u062A",
    yes: [
      "man_made",
      "fabric",
      "wearable",
      "soft",
      "personal",
      "long"
    ],
    sometimes: [
      "expensive",
      "daily"
    ]
  },
  {
    id: "cap",
    name: "\u0642\u0628\u0639\u0629",
    aliases: [
      "\u0643\u0627\u0628",
      "\u0637\u0627\u0642\u064A\u0629",
      "\u0642\u0628\u0639\u0647"
    ],
    icon: "\u{1F9E2}",
    category: "\u0645\u0644\u0627\u0628\u0633 \u0648\u0625\u0643\u0633\u0633\u0648\u0627\u0631\u0627\u062A",
    yes: [
      "man_made",
      "fabric",
      "wearable",
      "light",
      "personal",
      "handheld"
    ],
    sometimes: [
      "many_colors",
      "outdoor",
      "sport"
    ]
  },
  {
    id: "ring",
    name: "\u062E\u0627\u062A\u0645",
    aliases: [
      "\u062F\u0628\u0644\u0629",
      "\u0645\u062D\u0628\u0633"
    ],
    icon: "\u{1F48D}",
    category: "\u0645\u0644\u0627\u0628\u0633 \u0648\u0625\u0643\u0633\u0633\u0648\u0627\u0631\u0627\u062A",
    yes: [
      "man_made",
      "metal",
      "wearable",
      "small",
      "light",
      "personal",
      "round",
      "handheld"
    ],
    sometimes: [
      "expensive",
      "gift"
    ]
  },
  {
    id: "bag",
    name: "\u062D\u0642\u064A\u0628\u0629",
    aliases: [
      "\u0634\u0646\u0637\u0629",
      "\u0634\u0646\u0637\u0647",
      "\u062D\u0642\u064A\u0628\u0647"
    ],
    icon: "\u{1F45C}",
    category: "\u0645\u0644\u0627\u0628\u0633 \u0648\u0625\u0643\u0633\u0633\u0648\u0627\u0631\u0627\u062A",
    yes: [
      "man_made",
      "container",
      "opens",
      "personal",
      "handheld"
    ],
    sometimes: [
      "fabric",
      "many_colors",
      "expensive",
      "travel",
      "school"
    ]
  },
  {
    id: "wallet",
    name: "\u0645\u062D\u0641\u0638\u0629",
    aliases: [
      "\u0645\u062D\u0641\u0638\u0647",
      "\u0628\u0648\u0643"
    ],
    icon: "\u{1F45B}",
    category: "\u0645\u0644\u0627\u0628\u0633 \u0648\u0625\u0643\u0633\u0633\u0648\u0627\u0631\u0627\u062A",
    yes: [
      "man_made",
      "container",
      "opens",
      "personal",
      "handheld",
      "light",
      "daily"
    ],
    sometimes: [
      "fabric",
      "expensive",
      "small"
    ]
  },
  {
    id: "perfume",
    name: "\u0639\u0637\u0631",
    aliases: [
      "\u0628\u0631\u0641\u0627\u0646",
      "\u0639\u0637\u0648\u0631",
      "\u062F\u0647\u0646 \u0639\u0648\u062F"
    ],
    icon: "\u{1F338}",
    category: "\u0645\u0644\u0627\u0628\u0633 \u0648\u0625\u0643\u0633\u0633\u0648\u0627\u0631\u0627\u062A",
    yes: [
      "man_made",
      "liquid",
      "smell",
      "personal",
      "handheld"
    ],
    sometimes: [
      "glass",
      "expensive",
      "gift",
      "transparent"
    ]
  },
  {
    id: "socks",
    name: "\u062C\u0648\u0627\u0631\u0628",
    aliases: [
      "\u062C\u0631\u0627\u0628",
      "\u062F\u0644\u0627\u063A",
      "\u0634\u0631\u0627\u0628\u0627\u062A"
    ],
    icon: "\u{1F9E6}",
    category: "\u0645\u0644\u0627\u0628\u0633 \u0648\u0625\u0643\u0633\u0633\u0648\u0627\u0631\u0627\u062A",
    yes: [
      "man_made",
      "fabric",
      "wearable",
      "soft",
      "light",
      "personal",
      "daily",
      "multi_part"
    ],
    sometimes: [
      "many_colors"
    ]
  },
  {
    id: "pen",
    name: "\u0642\u0644\u0645",
    aliases: [
      "\u0627\u0642\u0644\u0627\u0645",
      "\u0642\u0644\u0645 \u0631\u0635\u0627\u0635",
      "\u0642\u0644\u0645 \u062D\u0628\u0631"
    ],
    icon: "\u{1F58A}\uFE0F",
    category: "\u0645\u062F\u0631\u0633\u0629 \u0648\u0645\u0643\u062A\u0628",
    yes: [
      "man_made",
      "handheld",
      "light",
      "school",
      "long",
      "daily"
    ],
    sometimes: [
      "small",
      "plastic",
      "metal",
      "wood",
      "many_colors",
      "personal"
    ]
  },
  {
    id: "book",
    name: "\u0643\u062A\u0627\u0628",
    aliases: [
      "\u0643\u062A\u0628",
      "\u0631\u0648\u0627\u064A\u0629"
    ],
    icon: "\u{1F4D6}",
    category: "\u0645\u062F\u0631\u0633\u0629 \u0648\u0645\u0643\u062A\u0628",
    yes: [
      "man_made",
      "paper",
      "handheld",
      "opens",
      "school"
    ],
    sometimes: [
      "home",
      "gift",
      "play"
    ]
  },
  {
    id: "scissors",
    name: "\u0645\u0642\u0635",
    aliases: [
      "\u0645\u0642\u0635\u0627\u062A"
    ],
    icon: "\u2702\uFE0F",
    category: "\u0645\u062F\u0631\u0633\u0629 \u0648\u0645\u0643\u062A\u0628",
    yes: [
      "man_made",
      "metal",
      "sharp",
      "handheld",
      "opens",
      "school"
    ],
    sometimes: [
      "plastic",
      "every_home",
      "dangerous"
    ]
  },
  {
    id: "ruler",
    name: "\u0645\u0633\u0637\u0631\u0629",
    aliases: [
      "\u0645\u0633\u0637\u0631\u0647"
    ],
    icon: "\u{1F4CF}",
    category: "\u0645\u062F\u0631\u0633\u0629 \u0648\u0645\u0643\u062A\u0628",
    yes: [
      "man_made",
      "school",
      "long",
      "handheld",
      "light"
    ],
    sometimes: [
      "plastic",
      "wood",
      "metal"
    ]
  },
  {
    id: "eraser",
    name: "\u0645\u0645\u062D\u0627\u0629",
    aliases: [
      "\u0645\u0645\u062D\u0627\u0647",
      "\u0645\u062D\u0627\u064A\u0629",
      "\u0645\u062D\u0627\u064A\u0647",
      "\u0627\u0633\u062A\u064A\u0643\u0629"
    ],
    icon: "\u{1FA79}",
    category: "\u0645\u062F\u0631\u0633\u0629 \u0648\u0645\u0643\u062A\u0628",
    yes: [
      "man_made",
      "small",
      "light",
      "handheld",
      "school",
      "soft"
    ],
    sometimes: [
      "many_colors"
    ]
  },
  {
    id: "notebook",
    name: "\u062F\u0641\u062A\u0631",
    aliases: [
      "\u0643\u0631\u0627\u0633\u0629",
      "\u0643\u0634\u0643\u0648\u0644",
      "\u062F\u0641\u0627\u062A\u0631"
    ],
    icon: "\u{1F4D2}",
    category: "\u0645\u062F\u0631\u0633\u0629 \u0648\u0645\u0643\u062A\u0628",
    yes: [
      "man_made",
      "paper",
      "light",
      "handheld",
      "school",
      "opens"
    ],
    sometimes: [
      "many_colors"
    ]
  },
  {
    id: "calculator",
    name: "\u0622\u0644\u0629 \u062D\u0627\u0633\u0628\u0629",
    aliases: [
      "\u062D\u0627\u0633\u0628\u0629",
      "\u0627\u0644\u0647 \u062D\u0627\u0633\u0628\u0647",
      "\u0627\u0644\u0629 \u062D\u0627\u0633\u0628\u0629"
    ],
    icon: "\u{1F9EE}",
    category: "\u0645\u062F\u0631\u0633\u0629 \u0648\u0645\u0643\u062A\u0628",
    yes: [
      "man_made",
      "electric",
      "buttons",
      "screen",
      "handheld",
      "school"
    ],
    sometimes: [
      "small"
    ]
  },
  {
    id: "backpack",
    name: "\u062D\u0642\u064A\u0628\u0629 \u0645\u062F\u0631\u0633\u064A\u0629",
    aliases: [
      "\u0634\u0646\u0637\u0629 \u0645\u062F\u0631\u0633\u0629",
      "\u0634\u0646\u0637\u0629 \u0638\u0647\u0631"
    ],
    icon: "\u{1F392}",
    category: "\u0645\u062F\u0631\u0633\u0629 \u0648\u0645\u0643\u062A\u0628",
    yes: [
      "man_made",
      "fabric",
      "container",
      "opens",
      "school",
      "kids",
      "wearable",
      "many_colors"
    ],
    sometimes: []
  },
  {
    id: "ball",
    name: "\u0643\u0631\u0629",
    aliases: [
      "\u0643\u0648\u0631\u0647",
      "\u0643\u0648\u0631\u0629",
      "\u0643\u0631\u0647",
      "\u0637\u0627\u0628\u0629"
    ],
    icon: "\u26BD",
    category: "\u0623\u0644\u0639\u0627\u0628 \u0648\u0631\u064A\u0627\u0636\u0629",
    yes: [
      "man_made",
      "round",
      "play",
      "sport",
      "outdoor",
      "light",
      "kids",
      "handheld"
    ],
    sometimes: [
      "soft",
      "plastic",
      "home",
      "many_colors"
    ]
  },
  {
    id: "doll",
    name: "\u062F\u0645\u064A\u0629",
    aliases: [
      "\u062F\u0645\u064A\u0647",
      "\u0639\u0631\u0648\u0633\u0629",
      "\u0639\u0631\u0648\u0633\u0647",
      "\u0628\u0627\u0631\u0628\u064A"
    ],
    icon: "\u{1F9F8}",
    category: "\u0623\u0644\u0639\u0627\u0628 \u0648\u0631\u064A\u0627\u0636\u0629",
    yes: [
      "man_made",
      "play",
      "kids",
      "soft",
      "handheld",
      "light"
    ],
    sometimes: [
      "plastic",
      "fabric",
      "gift",
      "many_colors"
    ]
  },
  {
    id: "balloon",
    name: "\u0628\u0627\u0644\u0648\u0646",
    aliases: [
      "\u0628\u0644\u0648\u0646\u0629",
      "\u0646\u0641\u0627\u062E\u0629",
      "\u0628\u0644\u0648\u0646"
    ],
    icon: "\u{1F388}",
    category: "\u0623\u0644\u0639\u0627\u0628 \u0648\u0631\u064A\u0627\u0636\u0629",
    yes: [
      "man_made",
      "light",
      "round",
      "play",
      "kids",
      "breakable",
      "many_colors"
    ],
    sometimes: [
      "gift",
      "sound"
    ]
  },
  {
    id: "kite",
    name: "\u0637\u0627\u0626\u0631\u0629 \u0648\u0631\u0642\u064A\u0629",
    aliases: [
      "\u0637\u064A\u0627\u0631\u0647 \u0648\u0631\u0642",
      "\u0637\u0627\u0626\u0631\u0629 \u0648\u0631\u0642"
    ],
    icon: "\u{1FA81}",
    category: "\u0623\u0644\u0639\u0627\u0628 \u0648\u0631\u064A\u0627\u0636\u0629",
    yes: [
      "man_made",
      "flies",
      "play",
      "outdoor",
      "light",
      "kids"
    ],
    sometimes: [
      "paper",
      "fabric",
      "many_colors"
    ]
  },
  {
    id: "blocks",
    name: "\u0645\u0643\u0639\u0628\u0627\u062A",
    aliases: [
      "\u0644\u064A\u063A\u0648",
      "\u0644\u064A\u0642\u0648",
      "\u0645\u0643\u0639\u0628"
    ],
    icon: "\u{1F9F1}",
    category: "\u0623\u0644\u0639\u0627\u0628 \u0648\u0631\u064A\u0627\u0636\u0629",
    yes: [
      "man_made",
      "play",
      "kids",
      "multi_part",
      "many_colors",
      "plastic"
    ],
    sometimes: [
      "small",
      "home"
    ]
  },
  {
    id: "cards",
    name: "\u0648\u0631\u0642 \u0644\u0639\u0628",
    aliases: [
      "\u0628\u0644\u0648\u062A",
      "\u0648\u0631\u0642 \u0628\u0644\u0648\u062A",
      "\u0643\u0648\u062A\u0634\u064A\u0646\u0629",
      "\u0634\u062F\u0629"
    ],
    icon: "\u{1F0CF}",
    category: "\u0623\u0644\u0639\u0627\u0628 \u0648\u0631\u064A\u0627\u0636\u0629",
    yes: [
      "man_made",
      "paper",
      "play",
      "multi_part",
      "light",
      "handheld"
    ],
    sometimes: [
      "home",
      "travel"
    ]
  },
  {
    id: "racket",
    name: "\u0645\u0636\u0631\u0628",
    aliases: [
      "\u0645\u0636\u0631\u0628 \u062A\u0646\u0633",
      "\u0631\u0627\u0643\u064A\u062A"
    ],
    icon: "\u{1F3F8}",
    category: "\u0623\u0644\u0639\u0627\u0628 \u0648\u0631\u064A\u0627\u0636\u0629",
    yes: [
      "man_made",
      "sport",
      "play",
      "handheld",
      "long",
      "light"
    ],
    sometimes: [
      "outdoor"
    ]
  },
  {
    id: "car",
    name: "\u0633\u064A\u0627\u0631\u0629",
    aliases: [
      "\u0633\u064A\u0627\u0631\u0647",
      "\u0639\u0631\u0628\u064A\u0629",
      "\u0639\u0631\u0628\u064A\u0647"
    ],
    icon: "\u{1F697}",
    category: "\u0645\u0648\u0627\u0635\u0644\u0627\u062A",
    yes: [
      "man_made",
      "vehicle",
      "wheels",
      "big",
      "heavy",
      "outdoor",
      "metal",
      "sound",
      "expensive",
      "daily",
      "travel"
    ],
    sometimes: [
      "electric",
      "glass",
      "many_colors"
    ]
  },
  {
    id: "bike",
    name: "\u062F\u0631\u0627\u062C\u0629",
    aliases: [
      "\u062F\u0631\u0627\u062C\u0647",
      "\u0633\u064A\u0643\u0644",
      "\u0628\u0633\u0643\u0644\u064A\u062A"
    ],
    icon: "\u{1F6B2}",
    category: "\u0645\u0648\u0627\u0635\u0644\u0627\u062A",
    yes: [
      "man_made",
      "vehicle",
      "wheels",
      "outdoor",
      "metal",
      "sport"
    ],
    sometimes: [
      "play",
      "kids"
    ]
  },
  {
    id: "plane",
    name: "\u0637\u0627\u0626\u0631\u0629",
    aliases: [
      "\u0637\u064A\u0627\u0631\u0647",
      "\u0637\u064A\u0627\u0631\u0629",
      "\u0637\u0627\u0626\u0631\u0647"
    ],
    icon: "\u2708\uFE0F",
    category: "\u0645\u0648\u0627\u0635\u0644\u0627\u062A",
    yes: [
      "man_made",
      "vehicle",
      "flies",
      "big",
      "heavy",
      "metal",
      "sound",
      "expensive",
      "travel"
    ],
    sometimes: [
      "wheels"
    ]
  },
  {
    id: "ship",
    name: "\u0633\u0641\u064A\u0646\u0629",
    aliases: [
      "\u0633\u0641\u064A\u0646\u0647",
      "\u0628\u0627\u062E\u0631\u0629",
      "\u0642\u0627\u0631\u0628"
    ],
    icon: "\u{1F6A2}",
    category: "\u0645\u0648\u0627\u0635\u0644\u0627\u062A",
    yes: [
      "man_made",
      "vehicle",
      "sea",
      "big",
      "heavy",
      "metal",
      "expensive",
      "travel"
    ],
    sometimes: [
      "sound"
    ]
  },
  {
    id: "train",
    name: "\u0642\u0637\u0627\u0631",
    aliases: [
      "\u0642\u0637\u0631",
      "\u0645\u062A\u0631\u0648"
    ],
    icon: "\u{1F686}",
    category: "\u0645\u0648\u0627\u0635\u0644\u0627\u062A",
    yes: [
      "man_made",
      "vehicle",
      "big",
      "heavy",
      "metal",
      "sound",
      "electric",
      "travel",
      "wheels",
      "long",
      "expensive"
    ],
    sometimes: []
  },
  {
    id: "bus",
    name: "\u062D\u0627\u0641\u0644\u0629",
    aliases: [
      "\u0628\u0627\u0635",
      "\u0627\u062A\u0648\u0628\u064A\u0633",
      "\u062D\u0627\u0641\u0644\u0647"
    ],
    icon: "\u{1F68C}",
    category: "\u0645\u0648\u0627\u0635\u0644\u0627\u062A",
    yes: [
      "man_made",
      "vehicle",
      "wheels",
      "big",
      "heavy",
      "metal",
      "sound",
      "outdoor",
      "travel"
    ],
    sometimes: [
      "school",
      "daily"
    ]
  },
  {
    id: "motorcycle",
    name: "\u062F\u0631\u0627\u062C\u0629 \u0646\u0627\u0631\u064A\u0629",
    aliases: [
      "\u0645\u0648\u062A\u0631",
      "\u0645\u0648\u062A\u0648",
      "\u062F\u0628\u0627\u0628",
      "\u062F\u0631\u0627\u062C\u0647 \u0646\u0627\u0631\u064A\u0647"
    ],
    icon: "\u{1F3CD}\uFE0F",
    category: "\u0645\u0648\u0627\u0635\u0644\u0627\u062A",
    yes: [
      "man_made",
      "vehicle",
      "wheels",
      "outdoor",
      "metal",
      "sound",
      "heavy",
      "expensive"
    ],
    sometimes: [
      "dangerous",
      "sport"
    ]
  },
  {
    id: "key",
    name: "\u0645\u0641\u062A\u0627\u062D",
    aliases: [
      "\u0645\u0641\u0627\u062A\u064A\u062D"
    ],
    icon: "\u{1F511}",
    category: "\u0623\u062F\u0648\u0627\u062A",
    yes: [
      "man_made",
      "metal",
      "small",
      "light",
      "handheld",
      "personal",
      "every_home",
      "daily"
    ],
    sometimes: []
  },
  {
    id: "hammer",
    name: "\u0645\u0637\u0631\u0642\u0629",
    aliases: [
      "\u0645\u0637\u0631\u0642\u0647",
      "\u0634\u0627\u0643\u0648\u0634"
    ],
    icon: "\u{1F528}",
    category: "\u0623\u062F\u0648\u0627\u062A",
    yes: [
      "man_made",
      "metal",
      "handheld"
    ],
    sometimes: [
      "wood",
      "dangerous",
      "every_home",
      "heavy"
    ]
  },
  {
    id: "screwdriver",
    name: "\u0645\u0641\u0643",
    aliases: [
      "\u0645\u0641\u0643\u0627\u062A",
      "\u062F\u0631\u0646\u0641\u064A\u0633"
    ],
    icon: "\u{1FA9B}",
    category: "\u0623\u062F\u0648\u0627\u062A",
    yes: [
      "man_made",
      "metal",
      "handheld",
      "long",
      "sharp"
    ],
    sometimes: [
      "plastic",
      "every_home"
    ]
  },
  {
    id: "candle",
    name: "\u0634\u0645\u0639\u0629",
    aliases: [
      "\u0634\u0645\u0639\u0647",
      "\u0634\u0645\u0648\u0639"
    ],
    icon: "\u{1F56F}\uFE0F",
    category: "\u0623\u062F\u0648\u0627\u062A",
    yes: [
      "man_made",
      "light_source",
      "hot",
      "handheld",
      "light"
    ],
    sometimes: [
      "smell",
      "gift",
      "many_colors"
    ]
  },
  {
    id: "umbrella",
    name: "\u0645\u0638\u0644\u0629",
    aliases: [
      "\u0645\u0638\u0644\u0647",
      "\u0634\u0645\u0633\u064A\u0629",
      "\u0634\u0645\u0633\u064A\u0647"
    ],
    icon: "\u2602\uFE0F",
    category: "\u0623\u062F\u0648\u0627\u062A",
    yes: [
      "man_made",
      "opens",
      "handheld",
      "outdoor",
      "long",
      "fabric"
    ],
    sometimes: [
      "many_colors",
      "travel"
    ]
  },
  {
    id: "rope",
    name: "\u062D\u0628\u0644",
    aliases: [
      "\u062D\u0628\u0627\u0644"
    ],
    icon: "\u{1FAA2}",
    category: "\u0623\u062F\u0648\u0627\u062A",
    yes: [
      "man_made",
      "long",
      "light"
    ],
    sometimes: [
      "fabric",
      "outdoor",
      "play",
      "sport"
    ]
  },
  {
    id: "flashlight",
    name: "\u0643\u0634\u0627\u0641",
    aliases: [
      "\u0645\u0635\u0628\u0627\u062D \u064A\u062F\u0648\u064A",
      "\u062A\u0648\u0631\u0634"
    ],
    icon: "\u{1F526}",
    category: "\u0623\u062F\u0648\u0627\u062A",
    yes: [
      "man_made",
      "electric",
      "light_source",
      "handheld",
      "buttons"
    ],
    sometimes: [
      "travel",
      "outdoor"
    ]
  },
  {
    id: "lighter",
    name: "\u0648\u0644\u0627\u0639\u0629",
    aliases: [
      "\u0648\u0644\u0627\u0639\u0647",
      "\u0642\u062F\u0627\u062D\u0629",
      "\u0643\u0628\u0631\u064A\u062A"
    ],
    icon: "\u{1F525}",
    category: "\u0623\u062F\u0648\u0627\u062A",
    yes: [
      "man_made",
      "hot",
      "handheld",
      "small",
      "light",
      "dangerous"
    ],
    sometimes: [
      "plastic",
      "metal"
    ]
  },
  {
    id: "battery",
    name: "\u0628\u0637\u0627\u0631\u064A\u0629",
    aliases: [
      "\u0628\u0637\u0627\u0631\u064A\u0647"
    ],
    icon: "\u{1F50B}",
    category: "\u0623\u062F\u0648\u0627\u062A",
    yes: [
      "man_made",
      "electric",
      "small",
      "light",
      "handheld"
    ],
    sometimes: [
      "metal"
    ]
  },
  {
    id: "ladder",
    name: "\u0633\u0644\u0645",
    aliases: [
      "\u0633\u0644\u0627\u0644\u0645"
    ],
    icon: "\u{1FA9C}",
    category: "\u0623\u062F\u0648\u0627\u062A",
    yes: [
      "man_made",
      "long",
      "big",
      "heavy"
    ],
    sometimes: [
      "metal",
      "wood",
      "outdoor",
      "home"
    ]
  },
  {
    id: "misbaha",
    name: "\u0633\u0628\u062D\u0629",
    aliases: [
      "\u0645\u0633\u0628\u062D\u0629",
      "\u0645\u0633\u0628\u0627\u062D",
      "\u0633\u0628\u062D\u0647"
    ],
    icon: "\u{1F4FF}",
    category: "\u0645\u062A\u0641\u0631\u0642\u0627\u062A",
    yes: [
      "man_made",
      "multi_part",
      "handheld",
      "light",
      "personal"
    ],
    sometimes: [
      "expensive",
      "gift",
      "many_colors",
      "daily"
    ]
  },
  {
    id: "mabkhara",
    name: "\u0645\u0628\u062E\u0631\u0629",
    aliases: [
      "\u0645\u0628\u062E\u0631\u0647",
      "\u0645\u0628\u062E\u0631",
      "\u0628\u062E\u0648\u0631"
    ],
    icon: "\u{1FA94}",
    category: "\u0645\u062A\u0641\u0631\u0642\u0627\u062A",
    yes: [
      "man_made",
      "smell",
      "hot",
      "handheld",
      "home"
    ],
    sometimes: [
      "wood",
      "metal",
      "gift",
      "expensive"
    ]
  },
  {
    id: "lantern",
    name: "\u0641\u0627\u0646\u0648\u0633",
    aliases: [
      "\u0641\u0627\u0646\u0648\u0633 \u0631\u0645\u0636\u0627\u0646",
      "\u0641\u0648\u0627\u0646\u064A\u0633"
    ],
    icon: "\u{1F3EE}",
    category: "\u0645\u062A\u0641\u0631\u0642\u0627\u062A",
    yes: [
      "man_made",
      "light_source",
      "handheld"
    ],
    sometimes: [
      "glass",
      "metal",
      "many_colors",
      "gift",
      "home",
      "outdoor"
    ]
  },
  {
    id: "watermelon_seeds",
    name: "\u0628\u0630\u0648\u0631 \u0627\u0644\u0628\u0637\u064A\u062E",
    aliases: [
      "\u0628\u0630\u0648\u0631 \u0628\u0637\u064A\u062E",
      "\u062D\u0628 \u0627\u0644\u0628\u0637\u064A\u062E",
      "\u0628\u0632\u0631 \u0628\u0637\u064A\u062E",
      "\u0628\u0630\u0648\u0631"
    ],
    icon: "\u{1F331}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "grown",
      "small",
      "light",
      "handheld",
      "multi_part"
    ],
    sometimes: [
      "edible",
      "kitchen",
      "home",
      "living"
    ],
    hard: true
  },
  {
    id: "bottle_cap",
    name: "\u063A\u0637\u0627\u0621 \u0639\u0644\u0628\u0629 \u0645\u0627\u0621",
    aliases: [
      "\u063A\u0637\u0627 \u0642\u0627\u0631\u0648\u0631\u0629",
      "\u063A\u0637\u0627\u0621 \u0642\u0627\u0631\u0648\u0631\u0629",
      "\u063A\u0637\u0627\u0621 \u0639\u0644\u0628\u0629",
      "\u063A\u0637\u0627 \u0639\u0644\u0628\u0647 \u0645\u0648\u064A\u0629",
      "\u063A\u0637\u0627\u0621"
    ],
    icon: "\u{1F535}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "plastic",
      "small",
      "light",
      "handheld",
      "round",
      "every_home",
      "daily"
    ],
    sometimes: [
      "kitchen",
      "many_colors"
    ],
    hard: true
  },
  {
    id: "bandage",
    name: "\u0636\u0645\u0627\u062F \u062C\u0631\u0648\u062D",
    aliases: [
      "\u0644\u0632\u0642\u0629 \u062C\u0631\u0648\u062D",
      "\u0644\u0632\u0642\u0647",
      "\u0628\u0644\u0627\u0633\u062A\u0631",
      "\u0636\u0645\u0627\u062F\u0629",
      "\u062C\u0631\u062D"
    ],
    icon: "\u{1FA79}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "small",
      "light",
      "handheld",
      "personal",
      "health",
      "every_home"
    ],
    sometimes: [
      "soft",
      "fabric",
      "plastic",
      "kids",
      "travel",
      "bathroom"
    ],
    hard: true
  },
  {
    id: "panadol",
    name: "\u0628\u0646\u0627\u062F\u0648\u0644",
    aliases: [
      "\u062D\u0628\u0648\u0628",
      "\u062D\u0628\u0629 \u0628\u0646\u0627\u062F\u0648\u0644",
      "\u0645\u0633\u0643\u0646",
      "\u0628\u0631\u0633\u064A\u062A\u0627\u0645\u0648\u0644",
      "\u062D\u0628\u0648\u0628 \u0635\u062F\u0627\u0639"
    ],
    icon: "\u{1F48A}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "small",
      "light",
      "handheld",
      "health",
      "multi_part",
      "every_home"
    ],
    sometimes: [
      "edible",
      "bathroom",
      "kitchen",
      "personal"
    ],
    hard: true
  },
  {
    id: "tennis_ball",
    name: "\u0643\u0631\u0629 \u062A\u0646\u0633",
    aliases: [
      "\u0643\u0648\u0631\u0647 \u062A\u0646\u0633",
      "\u0637\u0627\u0628\u0629 \u062A\u0646\u0633"
    ],
    icon: "\u{1F3BE}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "round",
      "play",
      "sport",
      "light",
      "handheld",
      "outdoor"
    ],
    sometimes: [
      "soft",
      "small",
      "kids"
    ],
    hard: true
  },
  {
    id: "nose_plug",
    name: "\u0633\u062F\u0627\u062F\u0629 \u0623\u0646\u0641",
    aliases: [
      "\u0633\u062F\u0627\u062F\u0647 \u0627\u0646\u0641",
      "\u0633\u062F\u0627\u062F\u0629 \u0627\u0646\u0641",
      "\u0645\u0634\u0628\u0643 \u0627\u0646\u0641"
    ],
    icon: "\u{1F443}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "small",
      "light",
      "handheld",
      "personal"
    ],
    sometimes: [
      "plastic",
      "sport",
      "sea",
      "health"
    ],
    hard: true
  },
  {
    id: "anklet",
    name: "\u062E\u0644\u062E\u0627\u0644",
    aliases: [
      "\u062E\u0644\u0627\u062E\u064A\u0644",
      "\u062D\u062C\u0644"
    ],
    icon: "\u{1F9B6}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "metal",
      "wearable",
      "small",
      "light",
      "personal",
      "handheld",
      "round"
    ],
    sometimes: [
      "expensive",
      "gift",
      "sound"
    ],
    hard: true
  },
  {
    id: "gift_wrap",
    name: "\u0648\u0631\u0642 \u062A\u063A\u0644\u064A\u0641 \u0647\u062F\u0627\u064A\u0627",
    aliases: [
      "\u0648\u0631\u0642 \u062A\u063A\u0644\u064A\u0641",
      "\u0648\u0631\u0642 \u0647\u062F\u0627\u064A\u0627",
      "\u062A\u063A\u0644\u064A\u0641"
    ],
    icon: "\u{1F381}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "paper",
      "light",
      "many_colors",
      "gift"
    ],
    sometimes: [
      "handheld",
      "home"
    ],
    hard: true
  },
  {
    id: "charger_cable",
    name: "\u0633\u0644\u0643 \u0634\u0627\u062D\u0646",
    aliases: [
      "\u0634\u0627\u062D\u0646",
      "\u0643\u064A\u0628\u0644",
      "\u0633\u0644\u0643",
      "\u0648\u0635\u0644\u0629 \u0634\u0627\u062D\u0646"
    ],
    icon: "\u{1F50C}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "electric",
      "long",
      "light",
      "handheld",
      "plastic",
      "every_home",
      "daily"
    ],
    sometimes: [
      "travel",
      "personal"
    ],
    hard: true
  },
  {
    id: "banana_peel",
    name: "\u0642\u0634\u0631 \u0645\u0648\u0632",
    aliases: [
      "\u0642\u0634\u0631\u0629 \u0645\u0648\u0632",
      "\u0642\u0634\u0631 \u0627\u0644\u0645\u0648\u0632",
      "\u0642\u0634\u0631\u0647"
    ],
    icon: "\u{1F342}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "soft",
      "light",
      "handheld",
      "kitchen"
    ],
    sometimes: [
      "home",
      "smell",
      "grown"
    ],
    hard: true
  },
  {
    id: "nail_clipper",
    name: "\u0645\u0642\u0635 \u0623\u0638\u0627\u0641\u0631",
    aliases: [
      "\u0645\u0642\u0635 \u0627\u0638\u0627\u0641\u0631",
      "\u0642\u0631\u0627\u0636\u0629",
      "\u0642\u0631\u0627\u0636\u0647",
      "\u0645\u0642\u0635 \u0636\u0641\u0631"
    ],
    icon: "\u{1F485}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "metal",
      "small",
      "light",
      "handheld",
      "sharp",
      "personal",
      "bathroom",
      "every_home"
    ],
    sometimes: [
      "travel",
      "health"
    ],
    hard: true
  },
  {
    id: "shirt_buttons",
    name: "\u0623\u0632\u0631\u0627\u0631 \u0642\u0645\u064A\u0635",
    aliases: [
      "\u0632\u0631 \u0642\u0645\u064A\u0635",
      "\u0627\u0632\u0631\u0627\u0631",
      "\u0627\u0632\u0627\u0631\u064A\u0631 \u0642\u0645\u064A\u0635"
    ],
    icon: "\u{1F518}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "small",
      "light",
      "round",
      "multi_part",
      "buttons",
      "handheld"
    ],
    sometimes: [
      "wearable",
      "plastic",
      "metal",
      "many_colors"
    ],
    hard: true
  },
  {
    id: "zipper",
    name: "\u0633\u062D\u0627\u0628 \u0628\u0646\u0637\u0644\u0648\u0646",
    aliases: [
      "\u0633\u062D\u0627\u0628",
      "\u0633\u0648\u0633\u062A\u0629",
      "\u0633\u0648\u0633\u062A\u0647",
      "\u0632\u0645\u0627\u0645"
    ],
    icon: "\u{1F910}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "metal",
      "long",
      "wearable",
      "light"
    ],
    sometimes: [
      "plastic",
      "small"
    ],
    hard: true
  },
  {
    id: "steam_iron",
    name: "\u0645\u0643\u0648\u0627\u0629 \u0628\u062E\u0627\u0631\u064A\u0629",
    aliases: [
      "\u0645\u0643\u0648\u0627\u0647",
      "\u0645\u0643\u0648\u0627\u0629",
      "\u0643\u0627\u0648\u064A\u0629",
      "\u0643\u0627\u0648\u064A\u0647",
      "\u0643\u0627\u0648\u064A\u0647 \u0628\u062E\u0627\u0631\u064A\u0647"
    ],
    icon: "\u2668\uFE0F",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "electric",
      "hot",
      "handheld",
      "home",
      "every_home",
      "buttons"
    ],
    sometimes: [
      "heavy",
      "plastic",
      "metal",
      "sound"
    ],
    hard: true
  },
  {
    id: "clothes_peg",
    name: "\u0645\u0634\u0628\u0643 \u063A\u0633\u064A\u0644",
    aliases: [
      "\u0645\u0644\u0642\u0637 \u063A\u0633\u064A\u0644",
      "\u0645\u0634\u0628\u0643 \u0645\u0644\u0627\u0628\u0633",
      "\u0645\u0627\u0633\u0643 \u063A\u0633\u064A\u0644"
    ],
    icon: "\u{1F4CE}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "small",
      "light",
      "handheld",
      "plastic",
      "every_home",
      "multi_part"
    ],
    sometimes: [
      "wood",
      "many_colors",
      "outdoor"
    ],
    hard: true
  },
  {
    id: "toothpick",
    name: "\u0639\u0648\u062F \u0623\u0633\u0646\u0627\u0646",
    aliases: [
      "\u062E\u0644\u0629",
      "\u062E\u0644\u0647",
      "\u062E\u0644\u0627\u0644",
      "\u0639\u0648\u062F \u0627\u0633\u0646\u0627\u0646"
    ],
    icon: "\u{1F962}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "wood",
      "small",
      "light",
      "handheld",
      "sharp",
      "long",
      "personal"
    ],
    sometimes: [
      "kitchen"
    ],
    hard: true
  },
  {
    id: "fridge_magnet",
    name: "\u0645\u063A\u0646\u0627\u0637\u064A\u0633 \u062B\u0644\u0627\u062C\u0629",
    aliases: [
      "\u0645\u063A\u0646\u0627\u0637\u064A\u0633",
      "\u0645\u063A\u0646\u0627\u0637\u064A\u0633 \u062B\u0644\u0627\u062C\u0647"
    ],
    icon: "\u{1F9F2}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "small",
      "light",
      "handheld",
      "kitchen",
      "home"
    ],
    sometimes: [
      "many_colors",
      "metal",
      "gift",
      "travel"
    ],
    hard: true
  },
  {
    id: "bank_card",
    name: "\u0628\u0637\u0627\u0642\u0629 \u0628\u0646\u0643",
    aliases: [
      "\u0628\u0637\u0627\u0642\u0629 \u0635\u0631\u0627\u0641",
      "\u0628\u0637\u0627\u0642\u0629 \u0645\u062F\u0649",
      "\u0641\u064A\u0632\u0627",
      "\u0643\u0631\u062A \u0628\u0646\u0643",
      "\u0628\u0637\u0627\u0642\u0647"
    ],
    icon: "\u{1F4B3}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "plastic",
      "small",
      "light",
      "handheld",
      "personal",
      "daily"
    ],
    sometimes: [
      "metal",
      "travel"
    ],
    hard: true
  },
  {
    id: "needle",
    name: "\u0625\u0628\u0631\u0629 \u062E\u064A\u0627\u0637\u0629",
    aliases: [
      "\u0627\u0628\u0631\u0647",
      "\u0627\u0628\u0631\u0629",
      "\u0627\u0628\u0631\u0647 \u062E\u064A\u0627\u0637\u0647"
    ],
    icon: "\u{1FAA1}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "metal",
      "sharp",
      "small",
      "light",
      "long",
      "handheld"
    ],
    sometimes: [
      "every_home",
      "dangerous",
      "health"
    ],
    hard: true
  },
  {
    id: "tape",
    name: "\u0634\u0631\u064A\u0637 \u0644\u0627\u0635\u0642",
    aliases: [
      "\u0644\u0632\u0642",
      "\u0633\u0644\u0648\u062A\u064A\u0628",
      "\u0634\u0631\u064A\u0637 \u0644\u0632\u0642",
      "\u0633\u064A\u0644\u0648\u062A\u064A\u0628"
    ],
    icon: "\u{1F9FB}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "round",
      "light",
      "handheld",
      "school"
    ],
    sometimes: [
      "transparent",
      "plastic",
      "many_colors",
      "every_home"
    ],
    hard: true
  },
  {
    id: "envelope",
    name: "\u0638\u0631\u0641",
    aliases: [
      "\u0638\u0631\u0641 \u0631\u0633\u0627\u0644\u0629",
      "\u0638\u0631\u0648\u0641",
      "\u0645\u0638\u0631\u0648\u0641"
    ],
    icon: "\u2709\uFE0F",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "paper",
      "light",
      "handheld",
      "opens",
      "container"
    ],
    sometimes: [
      "gift",
      "school"
    ],
    hard: true
  },
  {
    id: "tea_bag",
    name: "\u0643\u064A\u0633 \u0634\u0627\u064A",
    aliases: [
      "\u0627\u0643\u064A\u0627\u0633 \u0634\u0627\u064A",
      "\u0644\u064A\u0628\u062A\u0648\u0646",
      "\u0641\u062A\u0644\u0629 \u0634\u0627\u064A"
    ],
    icon: "\u{1FAD6}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "small",
      "light",
      "handheld",
      "kitchen",
      "home",
      "every_home",
      "smell"
    ],
    sometimes: [
      "drinkable",
      "paper"
    ],
    hard: true
  },
  {
    id: "tweezers",
    name: "\u0645\u0644\u0642\u0637 \u062D\u0648\u0627\u062C\u0628",
    aliases: [
      "\u0645\u0644\u0642\u0637",
      "\u0645\u0646\u062A\u0627\u0634",
      "\u0645\u0646\u0642\u0627\u0634"
    ],
    icon: "\u{1F962}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "metal",
      "small",
      "light",
      "handheld",
      "personal"
    ],
    sometimes: [
      "bathroom",
      "sharp",
      "health"
    ],
    hard: true
  },
  {
    id: "eye_drops",
    name: "\u0642\u0637\u0631\u0629 \u0639\u064A\u0646",
    aliases: [
      "\u0642\u0637\u0631\u0647",
      "\u0642\u0637\u0631\u0629",
      "\u0642\u0637\u0631\u0629 \u0639\u064A\u0648\u0646"
    ],
    icon: "\u{1F4A7}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "liquid",
      "small",
      "light",
      "handheld",
      "plastic",
      "personal",
      "health"
    ],
    sometimes: [
      "bathroom",
      "container"
    ],
    hard: true
  },
  {
    id: "gum",
    name: "\u0639\u0644\u0643\u0629",
    aliases: [
      "\u0639\u0644\u0643",
      "\u0644\u0628\u0627\u0646",
      "\u0639\u0644\u0643\u0647",
      "\u0645\u0633\u062A\u0643\u0629"
    ],
    icon: "\u{1F36C}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "edible",
      "sweet",
      "small",
      "light",
      "handheld",
      "soft"
    ],
    sometimes: [
      "kids",
      "many_colors",
      "smell"
    ],
    hard: true
  },
  {
    id: "salt",
    name: "\u0645\u0644\u062D",
    aliases: [
      "\u0645\u0644\u062D \u0637\u0639\u0627\u0645"
    ],
    icon: "\u{1F9C2}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "edible",
      "kitchen",
      "home",
      "every_home",
      "daily",
      "light"
    ],
    sometimes: [
      "small",
      "cooked"
    ],
    hard: true
  },
  {
    id: "ice_cube",
    name: "\u0645\u0643\u0639\u0628 \u062B\u0644\u062C",
    aliases: [
      "\u062B\u0644\u062C",
      "\u062B\u0644\u062C\u0629",
      "\u0642\u0637\u0639\u0629 \u062B\u0644\u062C"
    ],
    icon: "\u{1F9CA}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "fridge",
      "transparent",
      "small",
      "light",
      "handheld"
    ],
    sometimes: [
      "drinkable",
      "kitchen",
      "home",
      "breakable",
      "liquid"
    ],
    hard: true
  },
  {
    id: "hair_clip",
    name: "\u0645\u0634\u0628\u0643 \u0634\u0639\u0631",
    aliases: [
      "\u0628\u0646\u0633\u0629",
      "\u0628\u0646\u0633\u0647",
      "\u062A\u0648\u0643\u0629",
      "\u062A\u0648\u0643\u0647",
      "\u0643\u0644\u064A\u0628 \u0634\u0639\u0631"
    ],
    icon: "\u{1F380}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "small",
      "light",
      "handheld",
      "personal",
      "wearable"
    ],
    sometimes: [
      "metal",
      "plastic",
      "many_colors"
    ],
    hard: true
  },
  {
    id: "pacifier",
    name: "\u0644\u0647\u0627\u064A\u0629",
    aliases: [
      "\u0645\u0635\u0627\u0635\u0629",
      "\u0645\u0635\u0627\u0635\u0647",
      "\u0633\u0643\u0627\u062A\u0629",
      "\u0633\u0643\u0627\u062A\u0647"
    ],
    icon: "\u{1F37C}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "man_made",
      "plastic",
      "small",
      "light",
      "handheld",
      "kids",
      "personal"
    ],
    sometimes: [
      "many_colors"
    ],
    hard: true
  },
  {
    id: "cardamom",
    name: "\u0647\u064A\u0644",
    aliases: [
      "\u062D\u0628 \u0627\u0644\u0647\u064A\u0644",
      "\u0647\u064A\u0644\u0629",
      "\u062D\u0628\u0629 \u0647\u064A\u0644"
    ],
    icon: "\u{1F330}",
    category: "\u0623\u0634\u064A\u0627\u0621 \u0635\u0639\u0628\u0629 \u{1F525}",
    yes: [
      "grown",
      "edible",
      "small",
      "light",
      "handheld",
      "kitchen",
      "home",
      "smell",
      "every_home"
    ],
    sometimes: [
      "drinkable",
      "multi_part"
    ],
    hard: true
  }
];

// content/questions.json
var questions_default = [
  {
    id: "q_living",
    text: "\u0647\u0644 \u0647\u0648 \u0643\u0627\u0626\u0646 \u062D\u064A\u061F",
    attr: "living",
    variants: [
      "\u062D\u064A",
      "\u0643\u0627\u0626\u0646 \u062D\u064A",
      "\u0647\u0644 \u064A\u062A\u0646\u0641\u0633",
      "\u0647\u0644 \u064A\u0639\u064A\u0634",
      "\u0647\u0644 \u0641\u064A\u0647 \u0631\u0648\u062D",
      "\u0647\u0644 \u064A\u0645\u0648\u062A"
    ]
  },
  {
    id: "q_animal",
    text: "\u0647\u0644 \u0647\u0648 \u062D\u064A\u0648\u0627\u0646\u061F",
    attr: "animal",
    variants: [
      "\u062D\u064A\u0648\u0627\u0646",
      "\u062D\u064A\u0648\u0627\u0646\u0627\u062A",
      "\u0647\u0644 \u0647\u0648 \u0645\u0646 \u0627\u0644\u062D\u064A\u0648\u0627\u0646\u0627\u062A"
    ]
  },
  {
    id: "q_pet",
    text: "\u0647\u0644 \u0647\u0648 \u062D\u064A\u0648\u0627\u0646 \u0623\u0644\u064A\u0641\u061F",
    attr: "pet",
    variants: [
      "\u0627\u0644\u064A\u0641",
      "\u062D\u064A\u0648\u0627\u0646 \u0627\u0644\u064A\u0641",
      "\u0646\u0631\u0628\u064A\u0647 \u0641\u064A \u0627\u0644\u0628\u064A\u062A",
      "\u0646\u0631\u0628\u064A\u0647",
      "\u064A\u062A\u0631\u0628\u0649"
    ]
  },
  {
    id: "q_dangerous",
    text: "\u0647\u0644 \u0647\u0648 \u062E\u0637\u064A\u0631\u061F",
    attr: "dangerous",
    variants: [
      "\u062E\u0637\u064A\u0631",
      "\u064A\u0623\u0630\u064A",
      "\u064A\u0624\u0630\u064A",
      "\u0645\u0624\u0630\u064A",
      "\u0645\u0641\u062A\u0631\u0633",
      "\u064A\u0639\u0636",
      "\u064A\u0644\u062F\u063A"
    ]
  },
  {
    id: "q_fur",
    text: "\u0647\u0644 \u0644\u0647 \u0641\u0631\u0648 \u0623\u0648 \u0631\u064A\u0634\u061F",
    attr: "fur",
    variants: [
      "\u0641\u0631\u0648",
      "\u0631\u064A\u0634",
      "\u0634\u0639\u0631",
      "\u0644\u0647 \u0634\u0639\u0631",
      "\u0645\u0643\u0633\u0648 \u0628\u0627\u0644\u0634\u0639\u0631"
    ]
  },
  {
    id: "q_eggs",
    text: "\u0647\u0644 \u064A\u0628\u064A\u0636\u061F",
    attr: "eggs",
    variants: [
      "\u0628\u064A\u0636",
      "\u064A\u0628\u064A\u0636",
      "\u064A\u0636\u0639 \u0628\u064A\u0636",
      "\u064A\u0641\u0642\u0633"
    ]
  },
  {
    id: "q_legs",
    text: "\u0647\u0644 \u0644\u0647 \u0623\u0631\u062C\u0644\u061F",
    attr: "legs",
    variants: [
      "\u0631\u062C\u0648\u0644",
      "\u0623\u0631\u062C\u0644",
      "\u0631\u062C\u0644\u064A\u0646",
      "\u064A\u0645\u0634\u064A",
      "\u0644\u0647 \u0631\u062C\u0644",
      "\u0627\u0642\u062F\u0627\u0645",
      "\u0627\u0631\u062C\u0644"
    ]
  },
  {
    id: "q_flies",
    text: "\u0647\u0644 \u064A\u0637\u064A\u0631\u061F",
    attr: "flies",
    variants: [
      "\u0637\u064A\u0631\u0627\u0646",
      "\u064A\u0637\u064A\u0631",
      "\u0644\u0647 \u062C\u0646\u0627\u062D",
      "\u0627\u062C\u0646\u062D\u0629",
      "\u0641\u064A \u0627\u0644\u0633\u0645\u0627\u0621",
      "\u064A\u0637\u064A\u0631 \u0641\u064A \u0627\u0644\u062C\u0648"
    ]
  },
  {
    id: "q_sea",
    text: "\u0647\u0644 \u064A\u0639\u064A\u0634 \u0641\u064A \u0627\u0644\u0628\u062D\u0631 \u0623\u0648 \u0627\u0644\u0645\u0627\u0621\u061F",
    attr: "sea",
    variants: [
      "\u0628\u062D\u0631",
      "\u064A\u0633\u0628\u062D",
      "\u0641\u064A \u0627\u0644\u0645\u0627\u0621",
      "\u0641\u064A \u0627\u0644\u0628\u062D\u0631",
      "\u0628\u062D\u0631\u064A",
      "\u064A\u0639\u064A\u0634 \u0641\u064A \u0627\u0644\u0645\u0627\u0621"
    ]
  },
  {
    id: "q_desert",
    text: "\u0647\u0644 \u0644\u0647 \u0639\u0644\u0627\u0642\u0629 \u0628\u0627\u0644\u0635\u062D\u0631\u0627\u0621\u061F",
    attr: "desert",
    variants: [
      "\u0635\u062D\u0631\u0627\u0621",
      "\u0628\u0631",
      "\u0641\u064A \u0627\u0644\u0628\u0631",
      "\u0646\u0644\u0642\u0627\u0647 \u0641\u064A \u0627\u0644\u0628\u0631",
      "\u0635\u062D\u0631\u0627\u0648\u064A",
      "\u0631\u0645\u0644"
    ]
  },
  {
    id: "q_farm",
    text: "\u0647\u0644 \u0646\u062C\u062F\u0647 \u0641\u064A \u0627\u0644\u0645\u0632\u0631\u0639\u0629\u061F",
    attr: "farm",
    variants: [
      "\u0645\u0632\u0631\u0639\u0629",
      "\u0645\u0632\u0627\u0631\u0639",
      "\u0627\u0633\u062A\u0631\u0627\u062D\u0629",
      "\u0641\u064A \u0627\u0644\u0645\u0632\u0631\u0639\u0647",
      "\u062D\u0638\u064A\u0631\u0629"
    ]
  },
  {
    id: "q_plant",
    text: "\u0647\u0644 \u0647\u0648 \u0646\u0628\u0627\u062A\u061F",
    attr: "plant",
    variants: [
      "\u0646\u0628\u0627\u062A",
      "\u0646\u0628\u062A\u0629",
      "\u0632\u0631\u0639",
      "\u0634\u062C\u0631",
      "\u0647\u0644 \u064A\u0646\u0628\u062A \u0641\u064A \u0627\u0644\u0623\u0631\u0636",
      "\u0627\u0648\u0631\u0627\u0642 \u062E\u0636\u0631\u0627\u0621"
    ]
  },
  {
    id: "q_grown",
    text: "\u0647\u0644 \u064A\u064F\u0632\u0631\u0639\u061F",
    attr: "grown",
    variants: [
      "\u064A\u0632\u0631\u0639",
      "\u0632\u0631\u0627\u0639\u0629",
      "\u064A\u0632\u0631\u0639\u0648\u0646\u0647",
      "\u064A\u0646\u0632\u0631\u0639",
      "\u0646\u0632\u0631\u0639\u0647",
      "\u0645\u0646 \u0627\u0644\u0623\u0631\u0636"
    ]
  },
  {
    id: "q_fruit",
    text: "\u0647\u0644 \u0647\u0648 \u0641\u0627\u0643\u0647\u0629\u061F",
    attr: "fruit",
    variants: [
      "\u0641\u0627\u0643\u0647\u0629",
      "\u0641\u0648\u0627\u0643\u0647",
      "\u0641\u0627\u0643\u0647\u0647",
      "\u062B\u0645\u0631\u0629"
    ]
  },
  {
    id: "q_vegetable",
    text: "\u0647\u0644 \u0647\u0648 \u0645\u0646 \u0627\u0644\u062E\u0636\u0627\u0631\u061F",
    attr: "vegetable",
    variants: [
      "\u062E\u0636\u0627\u0631",
      "\u062E\u0636\u0631\u0648\u0627\u062A",
      "\u062E\u0636\u0631\u0629",
      "\u062E\u0636\u0631\u0647",
      "\u0645\u0646 \u0627\u0644\u062E\u0636\u0631\u0627\u0648\u0627\u062A"
    ]
  },
  {
    id: "q_edible",
    text: "\u0647\u0644 \u064A\u0624\u0643\u0644\u061F",
    attr: "edible",
    variants: [
      "\u0627\u0643\u0644",
      "\u0637\u0639\u0627\u0645",
      "\u0647\u0644 \u0647\u0648 \u0623\u0643\u0644",
      "\u064A\u0646\u0623\u0643\u0644",
      "\u0647\u0644 \u0646\u0642\u062F\u0631 \u0646\u0627\u0643\u0644\u0647",
      "\u0646\u0627\u0643\u0644\u0647",
      "\u064A\u0627\u0643\u0644\u0648\u0646\u0647",
      "\u0627\u0643\u0644\u0647",
      "\u0645\u0627\u0643\u0648\u0644\u0627\u062A"
    ]
  },
  {
    id: "q_drinkable",
    text: "\u0647\u0644 \u064A\u064F\u0634\u0631\u0628\u061F",
    attr: "drinkable",
    variants: [
      "\u0645\u0634\u0631\u0648\u0628",
      "\u0634\u0631\u0627\u0628",
      "\u0646\u0634\u0631\u0628\u0647",
      "\u064A\u0634\u0631\u0628\u0648\u0646\u0647",
      "\u064A\u0646\u0634\u0631\u0628"
    ]
  },
  {
    id: "q_cooked",
    text: "\u0647\u0644 \u064A\u064F\u0637\u0628\u062E \u0623\u0648 \u064A\u064F\u0637\u0647\u0649\u061F",
    attr: "cooked",
    variants: [
      "\u064A\u0637\u0628\u062E",
      "\u0637\u0628\u062E",
      "\u064A\u0646\u0637\u0628\u062E",
      "\u0646\u0637\u0628\u062E\u0647",
      "\u064A\u062A\u0637\u0628\u062E",
      "\u064A\u0633\u062A\u0648\u064A \u0639\u0644\u0649 \u0627\u0644\u0646\u0627\u0631",
      "\u0645\u0637\u0628\u0648\u062E"
    ]
  },
  {
    id: "q_sweet",
    text: "\u0647\u0644 \u0637\u0639\u0645\u0647 \u062D\u0644\u0648\u061F",
    attr: "sweet",
    variants: [
      "\u062D\u0644\u0648",
      "\u0633\u0643\u0631",
      "\u062D\u0627\u0644\u064A",
      "\u062D\u0644\u0648\u064A\u0627\u062A",
      "\u0637\u0639\u0645\u0647 \u062D\u0627\u0644\u064A",
      "\u0641\u064A\u0647 \u0633\u0643\u0631"
    ]
  },
  {
    id: "q_smell",
    text: "\u0647\u0644 \u0644\u0647 \u0631\u0627\u0626\u062D\u0629\u061F",
    attr: "smell",
    variants: [
      "\u0631\u064A\u062D\u0629",
      "\u0631\u0627\u0626\u062D\u0629",
      "\u0644\u0647 \u0631\u064A\u062D\u0647",
      "\u064A\u0641\u0648\u062D",
      "\u0631\u064A\u062D\u062A\u0647 \u0642\u0648\u064A\u0629"
    ]
  },
  {
    id: "q_hot",
    text: "\u0647\u0644 \u0647\u0648 \u0633\u0627\u062E\u0646 \u0623\u0648 \u064A\u0639\u0637\u064A \u062D\u0631\u0627\u0631\u0629\u061F",
    attr: "hot",
    variants: [
      "\u062D\u0627\u0631",
      "\u0633\u0627\u062E\u0646",
      "\u062D\u0631\u0627\u0631\u0629",
      "\u064A\u0633\u062E\u0646",
      "\u062D\u0627\u0645\u064A",
      "\u0646\u0627\u0631"
    ]
  },
  {
    id: "q_fridge",
    text: "\u0647\u0644 \u064A\u064F\u062D\u0641\u0638 \u0641\u064A \u0627\u0644\u062B\u0644\u0627\u062C\u0629\u061F",
    attr: "fridge",
    variants: [
      "\u0646\u062D\u0637\u0647 \u0641\u064A \u0627\u0644\u062B\u0644\u0627\u062C\u0629",
      "\u0628\u0627\u0631\u062F",
      "\u064A\u062A\u0628\u0631\u062F",
      "\u0641\u064A \u0627\u0644\u062B\u0644\u0627\u062C\u0629",
      "\u0645\u0628\u0631\u062F"
    ]
  },
  {
    id: "q_liquid",
    text: "\u0647\u0644 \u0647\u0648 \u0633\u0627\u0626\u0644\u061F",
    attr: "liquid",
    variants: [
      "\u0633\u0627\u0626\u0644",
      "\u0633\u0648\u0627\u0626\u0644",
      "\u064A\u0633\u064A\u0644",
      "\u064A\u0646\u0633\u0643\u0628"
    ]
  },
  {
    id: "q_man_made",
    text: "\u0647\u0644 \u0647\u0648 \u0645\u0646 \u0635\u0646\u0639 \u0627\u0644\u0625\u0646\u0633\u0627\u0646\u061F",
    attr: "man_made",
    variants: [
      "\u0645\u0635\u0646\u0648\u0639",
      "\u0635\u0646\u0627\u0639\u064A",
      "\u064A\u0635\u0646\u0639\u0648\u0646\u0647",
      "\u0645\u0635\u0646\u0639",
      "\u0645\u0646 \u0635\u0646\u0639 \u0627\u0644\u0627\u0646\u0633\u0627\u0646",
      "\u064A\u0646\u0635\u0646\u0639"
    ]
  },
  {
    id: "q_metal",
    text: "\u0647\u0644 \u0647\u0648 \u0645\u0635\u0646\u0648\u0639 \u0645\u0646 \u0627\u0644\u0645\u0639\u062F\u0646\u061F",
    attr: "metal",
    variants: [
      "\u0645\u0639\u062F\u0646",
      "\u062D\u062F\u064A\u062F",
      "\u0645\u0639\u062F\u0646\u064A",
      "\u0647\u0644 \u0641\u064A\u0647 \u062D\u062F\u064A\u062F",
      "\u0645\u0635\u0646\u0648\u0639 \u0645\u0646 \u062D\u062F\u064A\u062F",
      "\u0627\u0644\u0645\u0646\u064A\u0648\u0645"
    ]
  },
  {
    id: "q_wood",
    text: "\u0647\u0644 \u0647\u0648 \u0645\u0635\u0646\u0648\u0639 \u0645\u0646 \u0627\u0644\u062E\u0634\u0628\u061F",
    attr: "wood",
    variants: [
      "\u062E\u0634\u0628",
      "\u062E\u0634\u0628\u064A",
      "\u0641\u064A\u0647 \u062E\u0634\u0628"
    ]
  },
  {
    id: "q_plastic",
    text: "\u0647\u0644 \u0647\u0648 \u0645\u0635\u0646\u0648\u0639 \u0645\u0646 \u0627\u0644\u0628\u0644\u0627\u0633\u062A\u064A\u0643\u061F",
    attr: "plastic",
    variants: [
      "\u0628\u0644\u0627\u0633\u062A\u064A\u0643",
      "\u0628\u0644\u0627\u0633\u062A\u064A\u0643\u064A",
      "\u0628\u0644\u0627\u0633\u062A\u0643"
    ]
  },
  {
    id: "q_glass",
    text: "\u0647\u0644 \u0641\u064A\u0647 \u0632\u062C\u0627\u062C\u061F",
    attr: "glass",
    variants: [
      "\u0632\u062C\u0627\u062C",
      "\u0642\u0632\u0627\u0632",
      "\u0632\u062C\u0627\u062C\u064A"
    ]
  },
  {
    id: "q_fabric",
    text: "\u0647\u0644 \u0647\u0648 \u0645\u0635\u0646\u0648\u0639 \u0645\u0646 \u0627\u0644\u0642\u0645\u0627\u0634\u061F",
    attr: "fabric",
    variants: [
      "\u0642\u0645\u0627\u0634",
      "\u0642\u0637\u0646",
      "\u0646\u0633\u064A\u062C",
      "\u0635\u0648\u0641"
    ]
  },
  {
    id: "q_paper",
    text: "\u0647\u0644 \u0647\u0648 \u0645\u0635\u0646\u0648\u0639 \u0645\u0646 \u0627\u0644\u0648\u0631\u0642\u061F",
    attr: "paper",
    variants: [
      "\u0648\u0631\u0642",
      "\u0648\u0631\u0642\u064A",
      "\u0627\u0648\u0631\u0627\u0642",
      "\u0643\u0631\u062A\u0648\u0646"
    ]
  },
  {
    id: "q_transparent",
    text: "\u0647\u0644 \u0647\u0648 \u0634\u0641\u0627\u0641\u061F",
    attr: "transparent",
    variants: [
      "\u0634\u0641\u0627\u0641",
      "\u0646\u0634\u0648\u0641 \u0645\u0646 \u062E\u0644\u0627\u0644\u0647",
      "\u064A\u0628\u064A\u0646 \u0627\u0644\u0644\u064A \u0648\u0631\u0627\u0647"
    ]
  },
  {
    id: "q_electric",
    text: "\u0647\u0644 \u064A\u0639\u0645\u0644 \u0628\u0627\u0644\u0643\u0647\u0631\u0628\u0627\u0621\u061F",
    attr: "electric",
    variants: [
      "\u0643\u0647\u0631\u0628\u0627\u0621",
      "\u0643\u0647\u0631\u0628\u0627\u0626\u064A",
      "\u064A\u0634\u062A\u063A\u0644 \u0628\u0627\u0644\u0643\u0647\u0631\u0628\u0627\u0621",
      "\u0644\u0647 \u0634\u0627\u062D\u0646",
      "\u064A\u0634\u062D\u0646",
      "\u062C\u0647\u0627\u0632",
      "\u0627\u0644\u0643\u062A\u0631\u0648\u0646\u064A"
    ]
  },
  {
    id: "q_screen",
    text: "\u0647\u0644 \u0644\u0647 \u0634\u0627\u0634\u0629\u061F",
    attr: "screen",
    variants: [
      "\u0634\u0627\u0634\u0629",
      "\u0641\u064A\u0647 \u0634\u0627\u0634\u0629",
      "\u0634\u0627\u0634\u0647"
    ]
  },
  {
    id: "q_buttons",
    text: "\u0647\u0644 \u0644\u0647 \u0623\u0632\u0631\u0627\u0631\u061F",
    attr: "buttons",
    variants: [
      "\u0627\u0632\u0631\u0627\u0631",
      "\u0632\u0631",
      "\u0641\u064A\u0647 \u0623\u0632\u0631\u0627\u0631",
      "\u0641\u064A\u0647 \u0627\u0632\u0627\u0631\u064A\u0631",
      "\u0627\u0632\u0627\u0631\u064A\u0631"
    ]
  },
  {
    id: "q_light_source",
    text: "\u0647\u0644 \u064A\u0639\u0637\u064A \u0636\u0648\u0621\u061F",
    attr: "light_source",
    variants: [
      "\u0636\u0648\u0621",
      "\u0646\u0648\u0631",
      "\u064A\u0636\u064A\u0621",
      "\u064A\u0636\u0648\u064A",
      "\u064A\u0646\u0648\u0631",
      "\u0627\u0636\u0627\u0621\u0629"
    ]
  },
  {
    id: "q_wheels",
    text: "\u0647\u0644 \u0644\u0647 \u0639\u062C\u0644\u0627\u062A\u061F",
    attr: "wheels",
    variants: [
      "\u0639\u062C\u0644\u0627\u062A",
      "\u0643\u0641\u0631\u0627\u062A",
      "\u0639\u062C\u0644",
      "\u062A\u0648\u0627\u064A\u0631",
      "\u0643\u0641\u0631",
      "\u064A\u0645\u0634\u064A \u0639\u0644\u0649 \u0639\u062C\u0644\u0627\u062A"
    ]
  },
  {
    id: "q_vehicle",
    text: "\u0647\u0644 \u0647\u0648 \u0648\u0633\u064A\u0644\u0629 \u0645\u0648\u0627\u0635\u0644\u0627\u062A\u061F",
    attr: "vehicle",
    variants: [
      "\u0645\u0648\u0627\u0635\u0644\u0627\u062A",
      "\u0646\u0631\u0643\u0628\u0647",
      "\u064A\u0631\u0643\u0628\u0648\u0646\u0647",
      "\u064A\u0646\u0631\u0643\u0628",
      "\u0648\u0633\u064A\u0644\u0629 \u0646\u0642\u0644",
      "\u0646\u062A\u0646\u0642\u0644 \u0641\u064A\u0647",
      "\u0645\u0631\u0643\u0628\u0629"
    ]
  },
  {
    id: "q_big",
    text: "\u0647\u0644 \u0647\u0648 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0627\u0644\u0643\u0631\u0633\u064A\u061F",
    attr: "big",
    variants: [
      "\u0643\u0628\u064A\u0631",
      "\u062D\u062C\u0645\u0647 \u0643\u0628\u064A\u0631",
      "\u0636\u062E\u0645",
      "\u0627\u0643\u0628\u0631 \u0645\u0646 \u0643\u0631\u0633\u064A",
      "\u0643\u0628\u064A\u0631 \u0627\u0644\u062D\u062C\u0645"
    ]
  },
  {
    id: "q_small",
    text: "\u0647\u0644 \u0647\u0648 \u0623\u0635\u063A\u0631 \u0645\u0646 \u0643\u0641 \u0627\u0644\u064A\u062F\u061F",
    attr: "small",
    variants: [
      "\u0635\u063A\u064A\u0631",
      "\u062D\u062C\u0645\u0647 \u0635\u063A\u064A\u0631",
      "\u064A\u0646\u062D\u0637 \u0641\u064A \u0627\u0644\u062C\u064A\u0628",
      "\u064A\u062F\u062E\u0644 \u0627\u0644\u062C\u064A\u0628",
      "\u0635\u063A\u064A\u0631 \u0627\u0644\u062D\u062C\u0645",
      "\u0641\u064A \u0627\u0644\u062C\u064A\u0628"
    ]
  },
  {
    id: "q_handheld",
    text: "\u0647\u0644 \u064A\u064F\u062D\u0645\u0644 \u0628\u0627\u0644\u064A\u062F\u061F",
    attr: "handheld",
    variants: [
      "\u064A\u062D\u0645\u0644 \u0628\u0627\u0644\u064A\u062F",
      "\u0646\u0634\u064A\u0644\u0647 \u0628\u064A\u062F\u0646\u0627",
      "\u064A\u0646\u0634\u0627\u0644 \u0628\u0627\u0644\u064A\u062F",
      "\u0646\u0645\u0633\u0643\u0647 \u0628\u064A\u062F\u0646\u0627",
      "\u0628\u0627\u0644\u064A\u062F",
      "\u064A\u062A\u0634\u0627\u0644"
    ]
  },
  {
    id: "q_light",
    text: "\u0647\u0644 \u0647\u0648 \u062E\u0641\u064A\u0641\u061F",
    attr: "light",
    variants: [
      "\u062E\u0641\u064A\u0641",
      "\u0648\u0632\u0646\u0647 \u062E\u0641\u064A\u0641",
      "\u062E\u0641\u064A\u0641 \u0627\u0644\u0648\u0632\u0646"
    ]
  },
  {
    id: "q_heavy",
    text: "\u0647\u0644 \u0647\u0648 \u062B\u0642\u064A\u0644\u061F",
    attr: "heavy",
    variants: [
      "\u062B\u0642\u064A\u0644",
      "\u0648\u0632\u0646\u0647 \u062B\u0642\u064A\u0644",
      "\u062B\u0642\u064A\u0644 \u0627\u0644\u0648\u0632\u0646",
      "\u0645\u0627 \u064A\u0646\u0634\u0627\u0644"
    ]
  },
  {
    id: "q_long",
    text: "\u0647\u0644 \u0634\u0643\u0644\u0647 \u0637\u0648\u064A\u0644\u061F",
    attr: "long",
    variants: [
      "\u0637\u0648\u064A\u0644",
      "\u0634\u0643\u0644\u0647 \u0637\u0648\u064A\u0644",
      "\u0637\u0648\u0644\u0647 \u0627\u0643\u062B\u0631 \u0645\u0646 \u0639\u0631\u0636\u0647",
      "\u0645\u0645\u062F\u0648\u062F"
    ]
  },
  {
    id: "q_round",
    text: "\u0647\u0644 \u0634\u0643\u0644\u0647 \u062F\u0627\u0626\u0631\u064A\u061F",
    attr: "round",
    variants: [
      "\u062F\u0627\u0626\u0631\u064A",
      "\u0645\u062F\u0648\u0631",
      "\u0643\u0631\u0648\u064A",
      "\u0634\u0643\u0644\u0647 \u062F\u0627\u0626\u0631\u0629",
      "\u062F\u0627\u0626\u0631\u0647"
    ]
  },
  {
    id: "q_multi_part",
    text: "\u0647\u0644 \u064A\u062D\u062A\u0648\u064A \u0639\u0644\u0649 \u0623\u0643\u062B\u0631 \u0645\u0646 \u0642\u0637\u0639\u0629\u061F",
    attr: "multi_part",
    variants: [
      "\u0627\u0643\u062B\u0631 \u0645\u0646 \u0642\u0637\u0639\u0629",
      "\u0639\u062F\u0629 \u0642\u0637\u0639",
      "\u0642\u0637\u0639",
      "\u064A\u062A\u0643\u0648\u0646 \u0645\u0646 \u0627\u062C\u0632\u0627\u0621",
      "\u0645\u062C\u0645\u0648\u0639\u0629",
      "\u0632\u0648\u062C"
    ]
  },
  {
    id: "q_many_colors",
    text: "\u0647\u0644 \u0644\u0647 \u0639\u062F\u0629 \u0623\u0644\u0648\u0627\u0646 \u0645\u062E\u062A\u0644\u0641\u0629\u061F",
    attr: "many_colors",
    variants: [
      "\u0627\u0644\u0648\u0627\u0646",
      "\u0645\u0644\u0648\u0646",
      "\u0639\u062F\u0629 \u0627\u0644\u0648\u0627\u0646",
      "\u0644\u0647 \u0627\u0644\u0648\u0627\u0646 \u0643\u062B\u064A\u0631\u0629",
      "\u0628\u0627\u0644\u0648\u0627\u0646 \u0645\u062E\u062A\u0644\u0641\u0629",
      "\u0644\u0648\u0646\u0647 \u064A\u062E\u062A\u0644\u0641"
    ]
  },
  {
    id: "q_expensive",
    text: "\u0647\u0644 \u0647\u0648 \u063A\u0627\u0644\u064A \u0627\u0644\u062B\u0645\u0646\u061F",
    attr: "expensive",
    variants: [
      "\u063A\u0627\u0644\u064A",
      "\u0633\u0639\u0631\u0647 \u063A\u0627\u0644\u064A",
      "\u0633\u0639\u0631\u0647 \u0639\u0627\u0644\u064A",
      "\u0645\u0643\u0644\u0641",
      "\u062B\u0645\u064A\u0646",
      "\u0641\u0644\u0648\u0633 \u0643\u062B\u064A\u0631"
    ]
  },
  {
    id: "q_opens",
    text: "\u0647\u0644 \u064A\u064F\u0641\u062A\u062D \u0648\u064A\u064F\u063A\u0644\u0642\u061F",
    attr: "opens",
    variants: [
      "\u064A\u0641\u062A\u062D",
      "\u064A\u062A\u0641\u062A\u062D",
      "\u064A\u062A\u0633\u0643\u0631",
      "\u0644\u0647 \u063A\u0637\u0627\u0621",
      "\u064A\u0642\u0641\u0644"
    ]
  },
  {
    id: "q_container",
    text: "\u0647\u0644 \u0646\u0636\u0639 \u0641\u064A\u0647 \u0623\u0634\u064A\u0627\u0621\u061F",
    attr: "container",
    variants: [
      "\u0646\u062D\u0637 \u0641\u064A\u0647",
      "\u0646\u062D\u0637 \u0641\u064A\u0647 \u0627\u063A\u0631\u0627\u0636",
      "\u064A\u062A\u0639\u0628\u0649",
      "\u0648\u0639\u0627\u0621",
      "\u0646\u062E\u0632\u0646 \u0641\u064A\u0647",
      "\u064A\u0634\u064A\u0644 \u0627\u063A\u0631\u0627\u0636"
    ]
  },
  {
    id: "q_kitchen",
    text: "\u0647\u0644 \u064A\u0648\u062C\u062F \u0641\u064A \u0627\u0644\u0645\u0637\u0628\u062E\u061F",
    attr: "kitchen",
    variants: [
      "\u0645\u0637\u0628\u062E",
      "\u0646\u0644\u0642\u0627\u0647 \u0641\u064A \u0627\u0644\u0645\u0637\u0628\u062E",
      "\u0645\u0646 \u0627\u063A\u0631\u0627\u0636 \u0627\u0644\u0645\u0637\u0628\u062E",
      "\u064A\u0633\u062A\u062E\u062F\u0645 \u0641\u064A \u0627\u0644\u0645\u0637\u0628\u062E"
    ]
  },
  {
    id: "q_bathroom",
    text: "\u0647\u0644 \u064A\u0648\u062C\u062F \u0641\u064A \u0627\u0644\u062D\u0645\u0627\u0645\u061F",
    attr: "bathroom",
    variants: [
      "\u062D\u0645\u0627\u0645",
      "\u062F\u0648\u0631\u0629 \u0627\u0644\u0645\u064A\u0627\u0647",
      "\u0641\u064A \u0627\u0644\u062D\u0645\u0627\u0645",
      "\u0627\u0644\u062D\u0645\u0627\u0645"
    ]
  },
  {
    id: "q_bedroom",
    text: "\u0647\u0644 \u064A\u0648\u062C\u062F \u0641\u064A \u063A\u0631\u0641\u0629 \u0627\u0644\u0646\u0648\u0645\u061F",
    attr: "bedroom",
    variants: [
      "\u063A\u0631\u0641\u0629 \u0627\u0644\u0646\u0648\u0645",
      "\u063A\u0631\u0641\u0647 \u0627\u0644\u0646\u0648\u0645",
      "\u0627\u0644\u0646\u0648\u0645",
      "\u0641\u064A \u0627\u0644\u063A\u0631\u0641\u0629"
    ]
  },
  {
    id: "q_home",
    text: "\u0647\u0644 \u064A\u0648\u062C\u062F \u062F\u0627\u062E\u0644 \u0627\u0644\u0628\u064A\u062A\u061F",
    attr: "home",
    variants: [
      "\u0628\u064A\u062A",
      "\u0645\u0646\u0632\u0644",
      "\u062F\u0627\u062E\u0644 \u0627\u0644\u0628\u064A\u062A",
      "\u0641\u064A \u0627\u0644\u0628\u064A\u062A",
      "\u0628\u0627\u0644\u0628\u064A\u062A",
      "\u062F\u0627\u062E\u0644 \u0627\u0644\u0645\u0646\u0632\u0644"
    ]
  },
  {
    id: "q_home_only",
    text: "\u0647\u0644 \u064A\u0648\u062C\u062F \u0641\u064A \u0627\u0644\u0645\u0646\u0632\u0644 \u0641\u0642\u0637\u061F",
    attr: "home_only",
    variants: [
      "\u0641\u064A \u0627\u0644\u0645\u0646\u0632\u0644 \u0641\u0642\u0637",
      "\u0641\u064A \u0627\u0644\u0628\u064A\u062A \u0641\u0642\u0637",
      "\u0628\u0633 \u0641\u064A \u0627\u0644\u0628\u064A\u062A",
      "\u0645\u0627 \u064A\u0637\u0644\u0639 \u0645\u0646 \u0627\u0644\u0628\u064A\u062A",
      "\u0641\u0642\u0637 \u0641\u064A \u0627\u0644\u0628\u064A\u062A"
    ]
  },
  {
    id: "q_every_home",
    text: "\u0647\u0644 \u0647\u0648 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0643\u0644 \u0645\u0646\u0632\u0644\u061F",
    attr: "every_home",
    variants: [
      "\u0641\u064A \u0643\u0644 \u0628\u064A\u062A",
      "\u0643\u0644 \u0628\u064A\u062A \u0641\u064A\u0647",
      "\u0641\u064A \u0643\u0644 \u0645\u0646\u0632\u0644",
      "\u0643\u0644 \u0627\u0644\u0646\u0627\u0633 \u0639\u0646\u062F\u0647\u0645",
      "\u0645\u0648\u062C\u0648\u062F \u0639\u0646\u062F \u0627\u0644\u062C\u0645\u064A\u0639"
    ]
  },
  {
    id: "q_outdoor",
    text: "\u0647\u0644 \u064A\u0648\u062C\u062F \u062E\u0627\u0631\u062C \u0627\u0644\u0628\u064A\u062A\u061F",
    attr: "outdoor",
    variants: [
      "\u0628\u0631\u0627 \u0627\u0644\u0628\u064A\u062A",
      "\u0634\u0627\u0631\u0639",
      "\u062E\u0627\u0631\u062C",
      "\u0628\u0631\u0627",
      "\u0641\u064A \u0627\u0644\u0634\u0627\u0631\u0639",
      "\u062E\u0627\u0631\u062C \u0627\u0644\u0645\u0646\u0632\u0644"
    ]
  },
  {
    id: "q_school",
    text: "\u0647\u0644 \u064A\u064F\u0633\u062A\u062E\u062F\u0645 \u0641\u064A \u0627\u0644\u0645\u062F\u0631\u0633\u0629 \u0623\u0648 \u0627\u0644\u062F\u0631\u0627\u0633\u0629\u061F",
    attr: "school",
    variants: [
      "\u0645\u062F\u0631\u0633\u0629",
      "\u062F\u0631\u0627\u0633\u0629",
      "\u0645\u062F\u0631\u0633\u064A",
      "\u0646\u0633\u062A\u062E\u062F\u0645\u0647 \u0641\u064A \u0627\u0644\u0645\u062F\u0631\u0633\u0647",
      "\u0645\u0643\u062A\u0628",
      "\u064A\u062F\u0631\u0633"
    ]
  },
  {
    id: "q_cleaning",
    text: "\u0647\u0644 \u064A\u064F\u0633\u062A\u062E\u062F\u0645 \u0644\u0644\u062A\u0646\u0638\u064A\u0641\u061F",
    attr: "cleaning",
    variants: [
      "\u062A\u0646\u0638\u064A\u0641",
      "\u064A\u0646\u0638\u0641",
      "\u0646\u0638\u0627\u0641\u0629",
      "\u0644\u0644\u0646\u0638\u0627\u0641\u0647",
      "\u0646\u063A\u0633\u0644 \u0641\u064A\u0647"
    ]
  },
  {
    id: "q_personal",
    text: "\u0647\u0644 \u0647\u0648 \u0644\u0644\u0627\u0633\u062A\u062E\u062F\u0627\u0645 \u0627\u0644\u0634\u062E\u0635\u064A\u061F",
    attr: "personal",
    variants: [
      "\u0634\u062E\u0635\u064A",
      "\u0627\u0633\u062A\u062E\u062F\u0627\u0645 \u0634\u062E\u0635\u064A",
      "\u062E\u0627\u0635",
      "\u0644\u0634\u062E\u0635 \u0648\u0627\u062D\u062F",
      "\u062E\u0627\u0635 \u0628\u0634\u062E\u0635"
    ]
  },
  {
    id: "q_daily",
    text: "\u0647\u0644 \u0646\u0631\u0627\u0647 \u064A\u0648\u0645\u064A\u0627\u064B\u061F",
    attr: "daily",
    variants: [
      "\u064A\u0648\u0645\u064A\u0627",
      "\u0643\u0644 \u064A\u0648\u0645",
      "\u0646\u0634\u0648\u0641\u0647 \u0643\u0644 \u064A\u0648\u0645",
      "\u0646\u0633\u062A\u062E\u062F\u0645\u0647 \u064A\u0648\u0645\u064A\u0627",
      "\u0646\u0631\u0627\u0647 \u064A\u0648\u0645\u064A\u0627"
    ]
  },
  {
    id: "q_wearable",
    text: "\u0647\u0644 \u064A\u064F\u0644\u0628\u0633\u061F",
    attr: "wearable",
    variants: [
      "\u0644\u0628\u0633",
      "\u0645\u0644\u0627\u0628\u0633",
      "\u0646\u0644\u0628\u0633\u0647",
      "\u064A\u0644\u0628\u0633\u0648\u0646\u0647",
      "\u064A\u0646\u0644\u0628\u0633",
      "\u0646\u0631\u062A\u062F\u064A\u0647"
    ]
  },
  {
    id: "q_play",
    text: "\u0647\u0644 \u064A\u064F\u0633\u062A\u062E\u062F\u0645 \u0644\u0644\u0639\u0628 \u0623\u0648 \u0627\u0644\u062A\u0633\u0644\u064A\u0629\u061F",
    attr: "play",
    variants: [
      "\u0644\u0639\u0628",
      "\u0644\u0639\u0628\u0629",
      "\u062A\u0633\u0644\u064A\u0629",
      "\u062A\u0631\u0641\u064A\u0647",
      "\u0646\u0644\u0639\u0628 \u0641\u064A\u0647",
      "\u0646\u0644\u0639\u0628 \u0628\u0647",
      "\u0646\u062A\u0633\u0644\u0649"
    ]
  },
  {
    id: "q_sport",
    text: "\u0647\u0644 \u0644\u0647 \u0639\u0644\u0627\u0642\u0629 \u0628\u0627\u0644\u0631\u064A\u0627\u0636\u0629\u061F",
    attr: "sport",
    variants: [
      "\u0631\u064A\u0627\u0636\u0629",
      "\u0631\u064A\u0627\u0636\u064A",
      "\u0631\u064A\u0627\u0636\u0647",
      "\u062A\u0645\u0627\u0631\u064A\u0646",
      "\u0645\u0628\u0627\u0631\u0627\u0629"
    ]
  },
  {
    id: "q_kids",
    text: "\u0647\u0644 \u0647\u0648 \u0644\u0644\u0623\u0637\u0641\u0627\u0644\u061F",
    attr: "kids",
    variants: [
      "\u0627\u0637\u0641\u0627\u0644",
      "\u0644\u0644\u0623\u0637\u0641\u0627\u0644",
      "\u064A\u062D\u0628\u0648\u0646\u0647 \u0627\u0644\u0623\u0637\u0641\u0627\u0644",
      "\u0628\u0632\u0627\u0631\u064A\u0646",
      "\u0639\u064A\u0627\u0644",
      "\u0635\u063A\u0627\u0631"
    ]
  },
  {
    id: "q_sound",
    text: "\u0647\u0644 \u064A\u0635\u062F\u0631 \u0635\u0648\u062A\u0627\u064B\u061F",
    attr: "sound",
    variants: [
      "\u0635\u0648\u062A",
      "\u0644\u0647 \u0635\u0648\u062A",
      "\u064A\u0637\u0644\u0639 \u0635\u0648\u062A",
      "\u064A\u062A\u0643\u0644\u0645",
      "\u064A\u0632\u0639\u062C",
      "\u064A\u0635\u0648\u062A"
    ]
  },
  {
    id: "q_sharp",
    text: "\u0647\u0644 \u0647\u0648 \u062D\u0627\u062F\u061F",
    attr: "sharp",
    variants: [
      "\u062D\u0627\u062F",
      "\u064A\u062C\u0631\u062D",
      "\u064A\u0642\u0637\u0639",
      "\u0645\u062F\u0628\u0628",
      "\u0644\u0647 \u0634\u0648\u0643"
    ]
  },
  {
    id: "q_soft",
    text: "\u0647\u0644 \u0647\u0648 \u0646\u0627\u0639\u0645 \u0623\u0648 \u0637\u0631\u064A\u061F",
    attr: "soft",
    variants: [
      "\u0646\u0627\u0639\u0645",
      "\u0637\u0631\u064A",
      "\u0644\u064A\u0646",
      "\u0645\u0644\u0645\u0633\u0647 \u0646\u0627\u0639\u0645"
    ]
  },
  {
    id: "q_breakable",
    text: "\u0647\u0644 \u064A\u0646\u0643\u0633\u0631 \u0628\u0633\u0647\u0648\u0644\u0629\u061F",
    attr: "breakable",
    variants: [
      "\u064A\u0646\u0643\u0633\u0631",
      "\u0647\u0634",
      "\u064A\u0646\u0643\u0633\u0631 \u0628\u0633\u0631\u0639\u0629",
      "\u064A\u062A\u0643\u0633\u0631"
    ]
  },
  {
    id: "q_travel",
    text: "\u0647\u0644 \u0646\u0623\u062E\u0630\u0647 \u0645\u0639\u0646\u0627 \u0641\u064A \u0627\u0644\u0633\u0641\u0631\u061F",
    attr: "travel",
    variants: [
      "\u0633\u0641\u0631",
      "\u0646\u0633\u0627\u0641\u0631",
      "\u0646\u0633\u0627\u0641\u0631 \u0641\u064A\u0647",
      "\u0631\u062D\u0644\u0629",
      "\u0631\u062D\u0644\u0627\u062A"
    ]
  },
  {
    id: "q_health",
    text: "\u0647\u0644 \u0644\u0647 \u0639\u0644\u0627\u0642\u0629 \u0628\u0627\u0644\u0635\u062D\u0629 \u0623\u0648 \u0627\u0644\u0639\u0644\u0627\u062C\u061F",
    attr: "health",
    variants: [
      "\u0635\u062D\u0629",
      "\u0639\u0644\u0627\u062C",
      "\u062F\u0648\u0627\u0621",
      "\u0637\u0628\u064A",
      "\u0635\u064A\u062F\u0644\u064A\u0629",
      "\u0645\u0633\u062A\u0634\u0641\u0649",
      "\u0635\u062D\u064A"
    ]
  },
  {
    id: "q_gift",
    text: "\u0647\u0644 \u064A\u064F\u0642\u062F\u0651\u0645 \u0643\u0647\u062F\u064A\u0629\u061F",
    attr: "gift",
    variants: [
      "\u0647\u062F\u064A\u0629",
      "\u0647\u062F\u064A\u0647",
      "\u064A\u0647\u062F\u0649",
      "\u0646\u0647\u062F\u064A\u0647",
      "\u0647\u062F\u0627\u064A\u0627"
    ]
  }
];

// src/shared/content.ts
var ITEMS = items_default;
var QUESTIONS = questions_default;
var ITEMS_BY_ID = new Map(ITEMS.map((i) => [i.id, i]));
var QUESTIONS_BY_ID = new Map(QUESTIONS.map((q) => [q.id, q]));
function answerFor(item, attr) {
  if (item.yes.includes(attr)) return "yes";
  if (item.sometimes.includes(attr)) return "sometimes";
  return "no";
}
__name(answerFor, "answerFor");

// src/shared/sanitize.ts
var AVATARS = ["\u{1F981}", "\u{1F43C}", "\u{1F98A}", "\u{1F438}", "\u{1F419}", "\u{1F984}", "\u{1F435}", "\u{1F42F}", "\u{1F427}", "\u{1F428}", "\u{1F989}", "\u{1F422}"];
var REACTIONS = ["\u{1F602}", "\u{1F62E}", "\u{1F44F}", "\u{1F525}", "\u{1F914}", "\u{1F605}"];
var NAME_MAX = 20;
var UNSAFE = /[\u0000-\u001F\u007F-\u009F؜​-‏‪-‮⁠-⁩﻿]/g;
function truncate(s, max) {
  return Array.from(s).slice(0, max).join("");
}
__name(truncate, "truncate");
function cleanName(raw) {
  const name = truncate(String(raw ?? "").replace(UNSAFE, "").replace(/\s+/g, " ").trim(), NAME_MAX).trim();
  return name || "\u0644\u0627\u0639\u0628";
}
__name(cleanName, "cleanName");
function cleanAvatar(raw) {
  const a = String(raw ?? "");
  return AVATARS.includes(a) ? a : AVATARS[0];
}
__name(cleanAvatar, "cleanAvatar");
function uniqueName(name, taken) {
  if (!taken.includes(name)) return name;
  for (let i = 2; ; i++) {
    const candidate = `${truncate(name, NAME_MAX - String(i).length - 1)} ${i}`;
    if (!taken.includes(candidate)) return candidate;
  }
}
__name(uniqueName, "uniqueName");

// src/shared/stats.ts
var WIN_POINTS = 10;
var GUESS_POINTS = 1;
function emptySeries() {
  return { gamesPlayed: 0, totals: {} };
}
__name(emptySeries, "emptySeries");
function gameStats(s) {
  const rows = s.players.map((p) => {
    const mine = s.guesses.filter((g) => g.guesserId === p.id);
    const correctGuesses = mine.filter((g) => g.correct).length;
    const won = s.winnerIds.includes(p.id);
    const revealed = s.guesses.find((g) => g.correct && g.targetId === p.id);
    return {
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      rank: 0,
      won,
      points: (won ? WIN_POINTS : 0) + correctGuesses * GUESS_POINTS,
      questionsAsked: s.asked.filter((a) => a.askerId === p.id).length,
      correctGuesses,
      wrongGuesses: mine.length - correctGuesses,
      revealedBy: revealed?.guesserId,
      revealedOnTurn: revealed?.turn,
      left: !!p.left && !won
    };
  });
  const survival = /* @__PURE__ */ __name((r) => r.won ? 1e9 : r.left ? -1 : r.revealedOnTurn ?? 1e8, "survival");
  rows.sort((a, b) => survival(b) - survival(a) || b.points - a.points || a.wrongGuesses - b.wrongGuesses);
  let rank = 0;
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    if (!prev || survival(prev) !== survival(r)) rank = i + 1;
    r.rank = rank;
  });
  return rows;
}
__name(gameStats, "gameStats");
function addToSeries(series, s) {
  const totals = { ...series.totals };
  for (const r of gameStats(s)) {
    const t = totals[r.id] ?? {
      name: r.name,
      avatar: r.avatar,
      games: 0,
      wins: 0,
      points: 0,
      correctGuesses: 0,
      wrongGuesses: 0,
      questionsAsked: 0,
      timesRevealed: 0
    };
    totals[r.id] = {
      ...t,
      name: r.name,
      avatar: r.avatar,
      games: t.games + 1,
      wins: t.wins + (r.won ? 1 : 0),
      points: t.points + r.points,
      correctGuesses: t.correctGuesses + r.correctGuesses,
      wrongGuesses: t.wrongGuesses + r.wrongGuesses,
      questionsAsked: t.questionsAsked + r.questionsAsked,
      timesRevealed: t.timesRevealed + (r.revealedBy ? 1 : 0)
    };
  }
  return { gamesPlayed: series.gamesPlayed + 1, totals };
}
__name(addToSeries, "addToSeries");

// src/shared/gameEngine.ts
var MYSTERY_ID = "__box";
var MIN_PLAYERS = 2;
var MAX_PLAYERS = 8;
var MIN_TURNS = 20;
var TURNS_PER_PLAYER = 6;
var HIDE_MS = 6e4;
var ASK_MS = 45e3;
var GUESS_MS = 25e3;
var OFFLINE_TURN_MS = 8e3;
var GameError = class extends Error {
  static {
    __name(this, "GameError");
  }
};
var fail = /* @__PURE__ */ __name((msg) => {
  throw new GameError(msg);
}, "fail");
function createGame(code, host) {
  return {
    code,
    hostId: host.id,
    phase: "lobby",
    mode: "classic",
    mysteryItemId: null,
    players: [{ ...newPlayer(host, []), ready: true }],
    turnIndex: 0,
    turnNumber: 0,
    maxTurns: MIN_TURNS,
    asked: [],
    guesses: [],
    deadline: null,
    winnerIds: [],
    series: emptySeries()
  };
}
__name(createGame, "createGame");
function newPlayer(p, others) {
  return {
    id: p.id,
    name: uniqueName(cleanName(p.name), others.map((o) => o.name)),
    avatar: cleanAvatar(p.avatar),
    itemId: null,
    eliminated: false,
    skipNext: false,
    connected: true,
    ready: false
  };
}
__name(newPlayer, "newPlayer");
var updatePlayer = /* @__PURE__ */ __name((s, id, patch) => s.players.map((p) => p.id === id ? { ...p, ...patch } : p), "updatePlayer");
var getPlayer = /* @__PURE__ */ __name((s, id) => s.players.find((p) => p.id === id) ?? fail("\u0627\u0644\u0644\u0627\u0639\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F"), "getPlayer");
var askedAttrs = /* @__PURE__ */ __name((s) => s.asked.map((a) => QUESTIONS_BY_ID.get(a.questionId).attr), "askedAttrs");
var currentPlayer = /* @__PURE__ */ __name((s) => s.players[s.turnIndex], "currentPlayer");
var activePlayers = /* @__PURE__ */ __name((s) => s.players.filter((p) => !p.eliminated), "activePlayers");
var inPlay = /* @__PURE__ */ __name((s) => s.phase === "asking" || s.phase === "guessing", "inPlay");
function addPlayer(s, p) {
  if (s.phase !== "lobby") fail("\u0627\u0644\u0644\u0639\u0628\u0629 \u0628\u062F\u0623\u062A \u0628\u0627\u0644\u0641\u0639\u0644");
  if (s.players.length >= MAX_PLAYERS) fail("\u0627\u0644\u0631\u0648\u0645 \u0645\u0645\u062A\u0644\u0626");
  if (s.players.some((x) => x.id === p.id)) return s;
  return { ...s, players: [...s.players, newPlayer(p, s.players)] };
}
__name(addPlayer, "addPlayer");
function ensureHost(s) {
  const host = s.players.find((p) => p.id === s.hostId);
  if (host && host.connected && !host.left) return s;
  const next = s.players.find((p) => p.connected && !p.left);
  if (!next) return s;
  return {
    ...s,
    hostId: next.id,
    players: s.players.map((p) => p.id === next.id && s.phase === "lobby" ? { ...p, ready: true } : p)
  };
}
__name(ensureHost, "ensureHost");
function leave(s, id, now) {
  getPlayer(s, id);
  if (s.phase === "lobby") {
    return ensureHost({ ...s, players: s.players.filter((p) => p.id !== id) });
  }
  if (s.phase === "hiding") {
    const next2 = ensureHost({ ...s, players: s.players.filter((p) => p.id !== id) });
    if (next2.players.length < MIN_PLAYERS) {
      return { ...next2, phase: "lobby", deadline: null, players: next2.players.map((p) => ({ ...p, itemId: null })) };
    }
    return next2.players.every((p) => p.itemId) ? beginPlay(next2, now) : next2;
  }
  let next = { ...s, players: updatePlayer(s, id, { connected: false, left: true }) };
  if (inPlay(s)) {
    const wasTurn = currentPlayer(s).id === id;
    next = ensureHost({ ...next, players: updatePlayer(next, id, { eliminated: true, skipNext: false }) });
    const remaining = activePlayers(next);
    if (next.mode === "challenge" ? remaining.length === 0 : remaining.length <= 1) {
      return finish(next, next.mode === "challenge" ? [] : remaining);
    }
    return wasTurn ? nextTurn(next, now) : next;
  }
  return ensureHost(next);
}
__name(leave, "leave");
function setMode(s, byId, mode) {
  if (byId !== s.hostId) fail("\u0641\u0642\u0637 \u0627\u0644\u0645\u0636\u064A\u0641 \u064A\u062E\u062A\u0627\u0631 \u0646\u0648\u0639 \u0627\u0644\u0644\u0639\u0628");
  if (s.phase !== "lobby") fail("\u0627\u0644\u0644\u0639\u0628\u0629 \u0628\u062F\u0623\u062A \u0628\u0627\u0644\u0641\u0639\u0644");
  if (mode !== "classic" && mode !== "challenge") fail("\u0646\u0648\u0639 \u0644\u0639\u0628 \u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641");
  return { ...s, mode };
}
__name(setMode, "setMode");
function kick(s, byId, targetId) {
  if (byId !== s.hostId) fail("\u0641\u0642\u0637 \u0627\u0644\u0645\u0636\u064A\u0641 \u064A\u0633\u062A\u0637\u064A\u0639 \u0625\u062E\u0631\u0627\u062C \u0644\u0627\u0639\u0628");
  if (s.phase !== "lobby") fail("\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u062E\u0631\u0627\u062C \u0644\u0627\u0639\u0628 \u0623\u062B\u0646\u0627\u0621 \u0627\u0644\u0644\u0639\u0628");
  if (targetId === byId) fail("\u0644\u0627 \u064A\u0645\u0643\u0646\u0643 \u0625\u062E\u0631\u0627\u062C \u0646\u0641\u0633\u0643");
  getPlayer(s, targetId);
  return { ...s, players: s.players.filter((p) => p.id !== targetId) };
}
__name(kick, "kick");
function setConnected(s, id, connected, now = Date.now()) {
  if (!s.players.some((p) => p.id === id)) return s;
  let next = { ...s, players: updatePlayer(s, id, { connected }) };
  if (!connected && inPlay(s) && currentPlayer(s).id === id && s.deadline) {
    next = { ...next, deadline: Math.min(s.deadline, now + OFFLINE_TURN_MS) };
  }
  return next;
}
__name(setConnected, "setConnected");
function setReady(s, id, ready) {
  if (s.phase !== "lobby") fail("\u0627\u0644\u0644\u0639\u0628\u0629 \u0628\u062F\u0623\u062A \u0628\u0627\u0644\u0641\u0639\u0644");
  getPlayer(s, id);
  return { ...s, players: updatePlayer(s, id, { ready: id === s.hostId || ready }) };
}
__name(setReady, "setReady");
function startGame(s, byId, now, opts = {}) {
  if (byId !== s.hostId) fail("\u0641\u0642\u0637 \u0627\u0644\u0645\u0636\u064A\u0641 \u064A\u0628\u062F\u0623 \u0627\u0644\u0644\u0639\u0628\u0629");
  if (s.phase !== "lobby") fail("\u0627\u0644\u0644\u0639\u0628\u0629 \u0628\u062F\u0623\u062A \u0628\u0627\u0644\u0641\u0639\u0644");
  const players = s.players.filter((p) => p.connected);
  if (players.length < MIN_PLAYERS) fail(`\u062A\u062D\u062A\u0627\u062C ${MIN_PLAYERS} \u0644\u0627\u0639\u0628\u064A\u0646 \u0645\u062A\u0635\u0644\u064A\u0646 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644`);
  if (s.mode === "challenge") {
    const pool = ITEMS.filter((i) => opts.allowHard || !i.hard);
    const forced = opts.forceItemId ? ITEMS_BY_ID.get(opts.forceItemId) : void 0;
    const item = forced ?? pool[Math.floor((opts.rng ?? Math.random)() * pool.length)];
    return beginPlay({ ...s, players, mysteryItemId: item.id }, now);
  }
  return { ...s, players, phase: "hiding", deadline: now + HIDE_MS };
}
__name(startGame, "startGame");
function hideItem(s, playerId, itemId, now) {
  if (s.phase !== "hiding") fail("\u0644\u064A\u0633 \u0648\u0642\u062A \u0627\u0644\u0625\u062E\u0641\u0627\u0621");
  if (!ITEMS_BY_ID.has(itemId)) fail("\u0635\u0646\u0641 \u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641");
  getPlayer(s, playerId);
  const next = { ...s, players: updatePlayer(s, playerId, { itemId }) };
  return next.players.every((p) => p.itemId) ? beginPlay(next, now) : next;
}
__name(hideItem, "hideItem");
function finishHiding(s, now, rng = Math.random) {
  if (s.phase !== "hiding") return s;
  const players = s.players.map(
    (p) => p.itemId ? p : { ...p, itemId: ITEMS[Math.floor(rng() * ITEMS.length)].id }
  );
  return beginPlay({ ...s, players }, now);
}
__name(finishHiding, "finishHiding");
function beginPlay(s, now) {
  const maxTurns = Math.min(QUESTIONS.length, Math.max(MIN_TURNS, s.players.length * TURNS_PER_PLAYER));
  const turnMs = s.players[0].connected ? ASK_MS : OFFLINE_TURN_MS;
  return { ...s, phase: "asking", turnIndex: 0, turnNumber: 1, maxTurns, deadline: now + turnMs };
}
__name(beginPlay, "beginPlay");
var assertTurn = /* @__PURE__ */ __name((s, playerId, phase) => {
  if (s.phase !== phase) fail("\u0644\u064A\u0633 \u0647\u0630\u0627 \u0648\u0642\u062A \u0647\u0630\u0647 \u0627\u0644\u062E\u0637\u0648\u0629");
  if (currentPlayer(s).id !== playerId) fail("\u0644\u064A\u0633 \u062F\u0648\u0631\u0643");
}, "assertTurn");
function askQuestion(s, playerId, questionId, now) {
  assertTurn(s, playerId, "asking");
  const q = QUESTIONS_BY_ID.get(questionId) ?? fail("\u0633\u0624\u0627\u0644 \u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641");
  if (askedAttrs(s).includes(q.attr)) fail("\u0647\u0630\u0627 \u0627\u0644\u0633\u0624\u0627\u0644 \u0633\u064F\u0626\u0644 \u0645\u0646 \u0642\u0628\u0644");
  const answers = s.mode === "challenge" ? { [MYSTERY_ID]: answerFor(ITEMS_BY_ID.get(s.mysteryItemId), q.attr) } : Object.fromEntries(s.players.map((p) => [p.id, answerFor(ITEMS_BY_ID.get(p.itemId), q.attr)]));
  const asked = [...s.asked, { turn: s.turnNumber, askerId: playerId, questionId, text: q.text, answers }];
  return { ...s, asked, phase: "guessing", deadline: now + GUESS_MS };
}
__name(askQuestion, "askQuestion");
function guess(s, guesserId, targetId, itemId, now) {
  assertTurn(s, guesserId, "guessing");
  if (s.mode === "challenge") {
    if (!ITEMS_BY_ID.has(itemId)) fail("\u0635\u0646\u0641 \u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641");
    const correct2 = s.mysteryItemId === itemId;
    const guesses2 = [...s.guesses, { turn: s.turnNumber, guesserId, targetId: MYSTERY_ID, itemId, correct: correct2 }];
    if (correct2) return finish({ ...s, guesses: guesses2 }, [getPlayer(s, guesserId)]);
    return nextTurn({ ...s, guesses: guesses2, players: updatePlayer(s, guesserId, { skipNext: true }) }, now);
  }
  if (targetId === guesserId) fail("\u0644\u0627 \u064A\u0645\u0643\u0646\u0643 \u062A\u062E\u0645\u064A\u0646 \u0635\u0646\u062F\u0648\u0642\u0643");
  const target = getPlayer(s, targetId);
  if (target.eliminated) fail("\u0647\u0630\u0627 \u0627\u0644\u0635\u0646\u062F\u0648\u0642 \u0645\u0643\u0634\u0648\u0641");
  if (!ITEMS_BY_ID.has(itemId)) fail("\u0635\u0646\u0641 \u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641");
  const correct = target.itemId === itemId;
  const guesses = [...s.guesses, { turn: s.turnNumber, guesserId, targetId, itemId, correct }];
  const players = correct ? updatePlayer(s, targetId, { eliminated: true, eliminatedBy: guesserId }) : updatePlayer(s, guesserId, { skipNext: true });
  return nextTurn({ ...s, guesses, players }, now);
}
__name(guess, "guess");
function skipGuess(s, playerId, now) {
  assertTurn(s, playerId, "guessing");
  return nextTurn(s, now);
}
__name(skipGuess, "skipGuess");
function timeout(s, now) {
  if (s.phase === "hiding") return finishHiding(s, now);
  if (inPlay(s)) return nextTurn(s, now);
  return s;
}
__name(timeout, "timeout");
function finish(s, winners) {
  const done = { ...s, phase: "finished", deadline: null, winnerIds: winners.map((p) => p.id) };
  return { ...done, series: addToSeries(s.series, done) };
}
__name(finish, "finish");
function nextTurn(s, now) {
  const active = activePlayers(s);
  const outOfTurns = s.turnNumber >= s.maxTurns || askedAttrs(s).length >= QUESTIONS.length;
  if (s.mode === "challenge") {
    if (active.length === 0 || outOfTurns) return finish(s, []);
  } else {
    if (active.length <= 1) return finish(s, active);
    if (outOfTurns) return finish(s, active);
  }
  let players = s.players;
  let idx = s.turnIndex;
  for (let steps = 0; steps < players.length * 2; steps++) {
    idx = (idx + 1) % players.length;
    const p = players[idx];
    if (p.eliminated) continue;
    if (p.skipNext) {
      players = players.map((x) => x.id === p.id ? { ...x, skipNext: false } : x);
      continue;
    }
    break;
  }
  const turnMs = players[idx].connected ? ASK_MS : OFFLINE_TURN_MS;
  return { ...s, players, turnIndex: idx, turnNumber: s.turnNumber + 1, phase: "asking", deadline: now + turnMs };
}
__name(nextTurn, "nextTurn");
function resetToLobby(s, byId) {
  if (byId !== s.hostId) fail("\u0641\u0642\u0637 \u0627\u0644\u0645\u0636\u064A\u0641 \u064A\u0628\u062F\u0623 \u062C\u0648\u0644\u0629 \u062C\u062F\u064A\u062F\u0629");
  const players = s.players.filter((p) => p.connected && !p.left).map((p) => ({ ...p, itemId: null, eliminated: false, skipNext: false, eliminatedBy: void 0, ready: false }));
  const hostId = players.some((p) => p.id === s.hostId) ? s.hostId : players[0]?.id ?? s.hostId;
  return {
    ...createGame(s.code, players[0] ?? s.players[0]),
    hostId,
    players: players.map((p) => p.id === hostId ? { ...p, ready: true } : p),
    series: s.series,
    mode: s.mode
  };
}
__name(resetToLobby, "resetToLobby");
function spectatorView(s) {
  return {
    ...s,
    mysteryItemId: s.phase === "finished" ? s.mysteryItemId : null,
    you: "",
    players: s.players.map((p) => ({
      ...p,
      hasHidden: !!p.itemId,
      itemId: p.eliminated || s.phase === "finished" ? p.itemId : null
    }))
  };
}
__name(spectatorView, "spectatorView");
function viewFor(s, playerId) {
  return {
    ...s,
    mysteryItemId: s.phase === "finished" ? s.mysteryItemId : null,
    you: playerId,
    players: s.players.map((p) => ({
      ...p,
      hasHidden: !!p.itemId,
      itemId: p.id === playerId || p.eliminated || s.phase === "finished" ? p.itemId : null
    }))
  };
}
__name(viewFor, "viewFor");

// src/shared/arabicNormalize.ts
var DIACRITICS = /[ؐ-ًؚ-ٰٟۖ-ۭ]/g;
var TATWEEL = /ـ/g;
var PUNCT = /[?؟!.,،؛;:"'()\[\]{}\-_/\\]+/g;
var ARABIC_DIGITS = /[٠-٩]/g;
function normalizeArabic(input) {
  return input.toLowerCase().replace(DIACRITICS, "").replace(TATWEEL, "").replace(/[أإآٱ]/g, "\u0627").replace(/ة/g, "\u0647").replace(/ى/g, "\u064A").replace(/ؤ/g, "\u0648").replace(/ئ/g, "\u064A").replace(ARABIC_DIGITS, (d) => String("\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669".indexOf(d))).replace(PUNCT, " ").replace(/\s+/g, " ").trim();
}
__name(normalizeArabic, "normalizeArabic");
var STOPWORDS = new Set(
  [
    "\u0647\u0644",
    "\u0647\u0648",
    "\u0647\u064A",
    "\u064A\u0643\u0648\u0646",
    "\u062A\u0643\u0648\u0646",
    "\u0643\u0627\u0646",
    "\u0634\u064A",
    "\u0634\u064A\u0621",
    "\u0627\u0644\u0634\u064A",
    "\u0627\u0644\u0634\u064A\u0621",
    "\u0639\u0646",
    "\u0641\u064A",
    "\u0641\u064A\u0647",
    "\u0645\u0646",
    "\u0639\u0644\u0649",
    "\u0639\u0644\u064A",
    "\u0645\u0645\u0643\u0646",
    "\u0627\u0646\u0647",
    "\u0627\u0646\u0647\u0627",
    "\u0627\u0630\u0627",
    "\u064A\u0639\u0646\u064A",
    "\u0627\u064A\u0634",
    "\u0648\u0634",
    "\u0634\u0648",
    "\u0627\u0644\u0644\u064A",
    "\u0627\u0644\u064A",
    "\u0630\u0627",
    "\u0647\u0630\u0627",
    "\u0647\u0630\u0647",
    "\u0647\u0627\u0630\u0627",
    "\u0627\u0648",
    "\u0648",
    "\u064A\u0648\u062C\u062F",
    "\u0645\u0648\u062C\u0648\u062F",
    "\u0644\u0647",
    "\u0644\u0647\u0627",
    "\u0639\u0646\u062F\u0647",
    "\u0645\u0635\u0646\u0648\u0639",
    "\u0645\u0635\u0646\u0648\u0639\u0647",
    "\u0628",
    "\u0645\u0627",
    "\u064A\u0627",
    "\u0644\u0648",
    "\u0633\u0645\u062D\u062A",
    "\u0627\u0644\u0635\u0646\u062F\u0648\u0642",
    "\u0635\u0646\u062F\u0648\u0642"
  ].map(normalizeArabic)
);
var PREFIXES = ["\u0628\u0627\u0644", "\u0648\u0627\u0644", "\u0641\u0627\u0644", "\u0643\u0627\u0644", "\u0644\u0644", "\u0627\u0644"];
function stripPrefix(token) {
  for (const p of PREFIXES) {
    if (token.startsWith(p) && token.length - p.length >= 2) return token.slice(p.length);
  }
  return token;
}
__name(stripPrefix, "stripPrefix");
function tokenize(input) {
  return normalizeArabic(input).split(" ").filter((t) => t && !STOPWORDS.has(t)).map(stripPrefix).filter((t) => t && !STOPWORDS.has(t));
}
__name(tokenize, "tokenize");
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}
__name(editDistance, "editDistance");
function stringSimilarity(a, b) {
  if (a === b) return 1;
  if (!a || !b) return 0;
  return 1 - editDistance(a, b) / Math.max(a.length, b.length);
}
__name(stringSimilarity, "stringSimilarity");
function tokenSimilarity(a, b) {
  if (a === b) return 1;
  const shorter = a.length <= b.length ? a : b;
  const longer = a.length <= b.length ? b : a;
  if (shorter.length >= 3 && longer.startsWith(shorter) && longer.length - shorter.length <= 2) return 0.85;
  const sim = stringSimilarity(a, b);
  if (shorter.length >= 3 && sim >= 0.7) return sim;
  return 0;
}
__name(tokenSimilarity, "tokenSimilarity");
function tokenOverlap(a, b) {
  if (!a.length || !b.length) return 0;
  const used = /* @__PURE__ */ new Set();
  let total = 0;
  for (const ta of a) {
    let best = 0;
    let bestIdx = -1;
    b.forEach((tb, idx) => {
      if (used.has(idx)) return;
      const s = tokenSimilarity(ta, tb);
      if (s > best) {
        best = s;
        bestIdx = idx;
      }
    });
    if (bestIdx >= 0) used.add(bestIdx);
    total += best;
  }
  return 2 * total / (a.length + b.length);
}
__name(tokenOverlap, "tokenOverlap");

// src/shared/matcher.ts
var QUESTION_MIN_SCORE = 0.5;
function phraseScore(input, phrase) {
  const ti = tokenize(input);
  const tp = tokenize(phrase);
  const whole = stringSimilarity(ti.join(" ") || normalizeArabic(input), tp.join(" ") || normalizeArabic(phrase));
  return Math.max(whole, tokenOverlap(ti, tp));
}
__name(phraseScore, "phraseScore");
function matchQuestion(input, questions, askedAttrs2 = [], limit = 3) {
  const asked = new Set(askedAttrs2);
  const scored = questions.filter((q) => !asked.has(q.attr)).map((q) => ({ value: q, score: Math.max(...[q.text, ...q.variants].map((p) => phraseScore(input, p))) })).sort((a, b) => b.score - a.score);
  const seenAttr = /* @__PURE__ */ new Set();
  const candidates = scored.filter((c) => seenAttr.has(c.value.attr) ? false : (seenAttr.add(c.value.attr), true)).filter((c) => c.score >= QUESTION_MIN_SCORE * 0.6).slice(0, limit);
  return { understood: (candidates[0]?.score ?? 0) >= QUESTION_MIN_SCORE, candidates };
}
__name(matchQuestion, "matchQuestion");

// src/server/limits.ts
var RateLimiter = class {
  constructor(max, windowMs, now = Date.now) {
    this.max = max;
    this.windowMs = windowMs;
    this.now = now;
  }
  max;
  windowMs;
  now;
  static {
    __name(this, "RateLimiter");
  }
  hits = /* @__PURE__ */ new Map();
  /** Records a hit; returns false when the key is over its limit. */
  take(key) {
    const t = this.now();
    const entry = this.hits.get(key);
    if (!entry || entry.reset <= t) {
      this.hits.set(key, { count: 1, reset: t + this.windowMs });
      return true;
    }
    entry.count++;
    return entry.count <= this.max;
  }
  /** Forget expired keys (call now and then so the map does not grow forever). */
  sweep() {
    const t = this.now();
    for (const [k, v] of this.hits) if (v.reset <= t) this.hits.delete(k);
  }
};
var EVENT_LIMITS = {
  default: [40, 1e4],
  "room:create": [5, 6e4],
  "room:join": [10, 6e4],
  "room:rejoin": [20, 6e4],
  "question:match": [20, 1e4],
  reaction: [5, 5e3],
  "auth:request-code": [3, 6e4],
  "auth:verify": [10, 6e4],
  "pay:checkout": [5, 6e4]
};
var ROOMS_PER_IP = Number(process.env.ROOMS_PER_IP ?? 20);
var ROOMS_PER_IP_WINDOW_MS = 10 * 6e4;
var MAX_MESSAGE_BYTES = 16e3;

// src/worker/room.ts
var IDLE_MS = 3 * 60 * 60 * 1e3;
var RESERVATION_MS = 10 * 60 * 1e3;
var HOST_GRACE_MS = 2e4;
var LOBBY_GRACE_MS = 6e4;
var MAX_SCREENS_PER_ROOM = 3;
var NOT_FOUND = "\u0627\u0644\u0631\u0648\u0645 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u060C \u062A\u0623\u0643\u062F \u0645\u0646 \u0627\u0644\u0643\u0648\u062F";
var clean = /* @__PURE__ */ __name((s, max) => truncate(String(s ?? "").trim(), max), "clean");
var GameRoom = class extends DurableObject {
  static {
    __name(this, "GameRoom");
  }
  data = null;
  limiters = new Map(Object.entries(EVENT_LIMITS).map(([k, [max, ms]]) => [k, new RateLimiter(max, ms)]));
  settings;
  accounts;
  live;
  constructor(ctx, env) {
    super(ctx, env);
    this.settings = new D1Settings(env.DB, env);
    this.accounts = new D1Accounts(env.DB, async () => (await this.settings.get()).freeGames);
    this.live = new D1Live(env.DB);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    ctx.blockConcurrencyWhile(async () => {
      this.data = await ctx.storage.get("room") ?? null;
    });
  }
  /* ---------------- HTTP entry points (from the Worker) ---------------- */
  async fetch(request) {
    const url2 = new URL(request.url);
    if (url2.pathname === "/init" && request.method === "POST") return this.init(request);
    if (request.headers.get("Upgrade") === "websocket") {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ sid: randomToken(9) });
      return new Response(null, { status: 101, webSocket: client });
    }
    return new Response("Not found", { status: 404 });
  }
  /** Reserve this code for a new room. 409 if the code is already taken. */
  async init(request) {
    if (this.data) return new Response("taken", { status: 409 });
    const body2 = await request.json();
    const now = Date.now();
    this.data = { code: body2.code, state: null, tokens: [], lastActivity: now, ownerEmail: body2.ownerEmail, reservedAt: now, graces: [] };
    await this.save();
    return new Response("ok");
  }
  /* ---------------- WebSocket events ---------------- */
  async webSocketMessage(ws, message) {
    const size = typeof message === "string" ? message.length : message.byteLength;
    if (size > MAX_MESSAGE_BYTES) {
      ws.close(1009, "message too big");
      return;
    }
    let msg;
    try {
      msg = JSON.parse(typeof message === "string" ? message : new TextDecoder().decode(message));
    } catch {
      return;
    }
    const id = msg.id;
    const event = String(msg.event ?? "");
    const payload = msg.payload && typeof msg.payload === "object" ? msg.payload : {};
    const reply = /* @__PURE__ */ __name((r) => {
      if (id !== void 0) this.send(ws, { id, reply: r });
    }, "reply");
    const att = ws.deserializeAttachment();
    const limiter = this.limiters.get(event) ?? this.limiters.get("default");
    if (!limiter.take(`${att.sid}:${event}`)) return reply({ ok: false, error: "\u0637\u0644\u0628\u0627\u062A \u0643\u062B\u064A\u0631\u0629\u060C \u0627\u0646\u062A\u0638\u0631 \u0642\u0644\u064A\u0644\u0627\u064B", code: "rate_limited" });
    if (!this.data) {
      reply({ ok: false, error: NOT_FOUND });
      ws.close(4004, "room not found");
      return;
    }
    try {
      await this.handle(ws, att, event, payload, reply);
    } catch (err) {
      if (err instanceof GameError) reply({ ok: false, error: err.message });
      else if (err instanceof AccountError) reply({ ok: false, error: err.message, code: err.code });
      else {
        console.error(err);
        reply({ ok: false, error: "\u062D\u062F\u062B \u062E\u0637\u0623 \u063A\u064A\u0631 \u0645\u062A\u0648\u0642\u0639" });
      }
    }
  }
  async webSocketClose(ws) {
    await this.onSocketGone(ws);
  }
  async webSocketError(ws) {
    await this.onSocketGone(ws);
  }
  /* ---------------- Event handlers (same contract as the Node server) ---------------- */
  async handle(ws, att, event, p, reply) {
    const d = this.data;
    const state = /* @__PURE__ */ __name(() => d.state ?? fail2(NOT_FOUND), "state");
    const me = /* @__PURE__ */ __name(() => {
      const s = state();
      if (!att.playerId) throw new GameError("\u0644\u0633\u062A \u062F\u0627\u062E\u0644 \u0631\u0648\u0645");
      if (!s.players.some((x) => x.id === att.playerId)) throw new GameError("\u0644\u0633\u062A \u062F\u0627\u062E\u0644 \u0647\u0630\u0627 \u0627\u0644\u0631\u0648\u0645");
      return att.playerId;
    }, "me");
    switch (event) {
      case "room:create": {
        if (d.state) throw new GameError(NOT_FOUND);
        const id = crypto.randomUUID();
        const token = randomToken(18);
        const next = createGame(d.code, { id, name: clean(p.name, 40), avatar: clean(p.avatar, 8) });
        d.tokens.push([token, id]);
        this.attach(ws, att, { playerId: id });
        reply({ ok: true, code: d.code, token });
        this.background(this.live.bump("roomsCreated"));
        await this.commit(next);
        return;
      }
      case "room:join": {
        const s = state();
        const limit = (await this.perks()).maxPlayers;
        if (s.phase === "lobby" && s.players.length >= limit) {
          throw new GameError(`\u0627\u0644\u0631\u0648\u0645 \u0627\u0644\u0645\u062C\u0627\u0646\u064A \u064A\u062A\u0633\u0639 \u0644\u0640 ${limit} \u0644\u0627\u0639\u0628\u064A\u0646. \u0635\u0627\u062D\u0628 \u0627\u0644\u0631\u0648\u0645 \u064A\u0633\u062A\u0637\u064A\u0639 \u0627\u0644\u0627\u0634\u062A\u0631\u0627\u0643 \u0644\u0632\u064A\u0627\u062F\u0629 \u0627\u0644\u0639\u062F\u062F`);
        }
        const id = crypto.randomUUID();
        const token = randomToken(18);
        const next = addPlayer(s, { id, name: clean(p.name, 40), avatar: clean(p.avatar, 8) });
        d.tokens.push([token, id]);
        this.attach(ws, att, { playerId: id });
        reply({ ok: true, code: d.code, token });
        await this.commit(next);
        return;
      }
      case "room:rejoin": {
        const s = state();
        const id = d.tokens.find(([t]) => t === clean(p.token, 64))?.[1];
        const player = id ? s.players.find((x) => x.id === id) : void 0;
        if (!id || !player || player.left) throw new GameError("\u0627\u0646\u062A\u0647\u062A \u062C\u0644\u0633\u062A\u0643 \u0641\u064A \u0647\u0630\u0627 \u0627\u0644\u0631\u0648\u0645");
        this.attach(ws, att, { playerId: id });
        d.graces = d.graces.filter((g) => g.playerId !== id);
        reply({ ok: true, code: d.code });
        await this.commit(ensureHost(setConnected(s, id, true, Date.now())));
        return;
      }
      case "room:leave": {
        const id = me();
        this.attach(ws, att, {});
        await this.leaveRoom(id);
        reply({ ok: true });
        return;
      }
      case "player:kick": {
        const target = clean(p.playerId, 64);
        const next = kick(state(), me(), target);
        for (const s of this.socketsOf(target)) this.send(s, { event: "kicked" });
        this.dropPlayer(target);
        await this.commit(next);
        reply({ ok: true });
        return;
      }
      case "room:mode": {
        await this.commit(setMode(state(), me(), clean(p.mode, 20)));
        reply({ ok: true });
        return;
      }
      case "player:ready": {
        await this.commit(setReady(state(), me(), p.ready === true));
        reply({ ok: true });
        return;
      }
      case "game:start": {
        const s = state();
        const perks = await this.perks();
        const next = startGame(s, me(), Date.now(), {
          allowHard: !perks.hardItemsLocked,
          // Automated tests only (needs both variables): a known item in the challenge box.
          forceItemId: this.env.ALLOW_TEST_HOOKS === "1" ? this.env.TEST_MYSTERY_ITEM : void 0
        });
        if ((await this.settings.get()).requireAccount && d.ownerEmail) await this.accounts.recordGame(d.ownerEmail);
        this.background(this.live.bump("gamesStarted"));
        for (const x of s.players) if (!next.players.some((y) => y.id === x.id)) this.dropPlayer(x.id);
        await this.commit(next);
        reply({ ok: true, account: d.ownerEmail ? await this.accounts.view(d.ownerEmail).catch(() => null) : null });
        return;
      }
      case "item:hide": {
        const itemId = clean(p.itemId, 40);
        if (ITEMS_BY_ID.get(itemId)?.hard && (await this.perks()).hardItemsLocked) {
          throw new AccountError("\u0627\u0644\u0623\u0634\u064A\u0627\u0621 \u0627\u0644\u0635\u0639\u0628\u0629 \u{1F525} \u0645\u062A\u0627\u062D\u0629 \u0644\u0644\u0645\u0634\u062A\u0631\u0643\u064A\u0646", "payment_required");
        }
        await this.commit(hideItem(state(), me(), itemId, Date.now()));
        reply({ ok: true });
        return;
      }
      case "question:match": {
        me();
        const result = matchQuestion(clean(p.text, 120), QUESTIONS, askedAttrs(state()));
        reply({
          ok: true,
          understood: result.understood,
          candidates: result.candidates.map((c) => ({ id: c.value.id, text: c.value.text, score: c.score }))
        });
        return;
      }
      case "question:confirm": {
        const questionId = clean(p.questionId, 40);
        await this.commit(askQuestion(state(), me(), questionId, Date.now()));
        reply({ ok: true });
        const typed = clean(p.typed, 120);
        if (typed) this.background(this.live.logQuestion(typed, questionId));
        return;
      }
      case "guess:submit": {
        const next = guess(state(), me(), clean(p.targetId, 64), clean(p.itemId, 40), Date.now());
        const correct = next.guesses[next.guesses.length - 1].correct;
        await this.commit(next);
        reply({ ok: true, correct });
        return;
      }
      case "guess:skip": {
        await this.commit(skipGuess(state(), me(), Date.now()));
        reply({ ok: true });
        return;
      }
      case "room:reset": {
        const s = state();
        const next = resetToLobby(s, me());
        for (const x of s.players) if (!next.players.some((y) => y.id === x.id)) this.dropPlayer(x.id);
        await this.commit(next);
        reply({ ok: true });
        return;
      }
      case "reaction": {
        const id = me();
        const emoji = clean(p.emoji, 4);
        if (!REACTIONS.includes(emoji)) throw new GameError("\u0631\u062F \u063A\u064A\u0631 \u0645\u062F\u0639\u0648\u0645");
        for (const s of this.ctx.getWebSockets()) {
          const a = s.deserializeAttachment();
          if (a.playerId || a.screen) this.send(s, { event: "reaction", data: { from: id, emoji } });
        }
        reply({ ok: true });
        return;
      }
      case "screen:watch": {
        state();
        if ((await this.perks()).presenterLocked) throw new AccountError("\u0634\u0627\u0634\u0629 \u0627\u0644\u0639\u0631\u0636 \u0645\u062A\u0627\u062D\u0629 \u0644\u0644\u0645\u0634\u062A\u0631\u0643\u064A\u0646", "payment_required");
        if (!att.screen && this.screenSockets().length >= MAX_SCREENS_PER_ROOM) throw new GameError("\u0647\u0630\u0627 \u0627\u0644\u0631\u0648\u0645 \u0645\u0639\u0631\u0648\u0636 \u0639\u0644\u0649 \u0634\u0627\u0634\u0627\u062A \u0643\u062B\u064A\u0631\u0629");
        this.attach(ws, att, { screen: true });
        reply({ ok: true, code: d.code });
        await this.broadcast();
        return;
      }
      case "screen:stop": {
        this.attach(ws, att, {});
        reply({ ok: true });
        await this.broadcast();
        return;
      }
      default:
        reply({ ok: false, error: "\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641" });
    }
  }
  /* ---------------- Room helpers ---------------- */
  send(ws, msg) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
    }
  }
  /** Change what this socket is (a player's seat, a TV screen, or nothing). */
  attach(ws, att, role) {
    const next = { sid: att.sid, ...role };
    ws.serializeAttachment(next);
    Object.assign(att, { playerId: void 0, screen: void 0 }, role);
  }
  /** Open sockets of one player (several tabs), optionally ignoring one that is closing. */
  socketsOf(playerId, except) {
    return this.ctx.getWebSockets().filter((s) => {
      if (s === except || s.readyState !== WebSocket.OPEN) return false;
      return s.deserializeAttachment().playerId === playerId;
    });
  }
  screenSockets(except) {
    return this.ctx.getWebSockets().filter((s) => s !== except && s.readyState === WebSocket.OPEN && s.deserializeAttachment().screen);
  }
  /** Forget a player's reconnect tokens and stop sending them updates. */
  dropPlayer(playerId) {
    const d = this.data;
    d.tokens = d.tokens.filter(([, id]) => id !== playerId);
    d.graces = d.graces.filter((g) => g.playerId !== playerId);
    for (const s of this.socketsOf(playerId)) {
      const a = s.deserializeAttachment();
      s.serializeAttachment({ sid: a.sid });
    }
  }
  /** A player leaves for good (explicitly, or their lobby seat expired). */
  async leaveRoom(playerId) {
    const next = leave(this.data.state, playerId, Date.now());
    this.dropPlayer(playerId);
    await this.commit(next);
    if (!next.players.some((x) => x.connected && !x.left)) await this.destroy();
  }
  /** What the room's owner has unlocked. With accounts off, everything is free and unlimited. */
  async perks() {
    const s = await this.settings.get();
    const paid = !s.requireAccount || await this.accounts.isPaid(this.data?.ownerEmail);
    return {
      paid,
      maxPlayers: paid ? MAX_PLAYERS : s.freeMaxPlayers,
      hardItemsLocked: !paid && s.hardItemsPaidOnly,
      presenterLocked: !paid && s.presenterPaidOnly,
      screens: this.screenSockets().length
    };
  }
  /** Each player gets their own redacted view; screens get the spectator view. */
  async broadcast() {
    const s = this.data?.state;
    if (!s) return;
    const extra = { perks: await this.perks(), serverNow: Date.now() };
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const a = ws.deserializeAttachment();
      if (a.playerId && s.players.some((x) => x.id === a.playerId)) {
        this.send(ws, { event: "state:update", data: { ...viewFor(s, a.playerId), ...extra } });
      } else if (a.screen) {
        this.send(ws, { event: "screen:update", data: { ...spectatorView(s), ...extra } });
      }
    }
    this.background(this.live.upsertRoom(this.data.code, s.phase, s.players.filter((x) => x.connected).length, extra.perks.screens));
  }
  /** Replace the state, save it, reschedule the alarm, and broadcast (as commit() in the Node server). */
  async commit(next) {
    const d = this.data;
    d.state = next;
    d.lastActivity = Date.now();
    await this.save();
    await this.broadcast();
  }
  async save() {
    await this.ctx.storage.put("room", this.data);
    await this.scheduleAlarm();
  }
  /** One alarm covers: the phase deadline, offline-player checks, an unused reservation, and idle cleanup. */
  async scheduleAlarm() {
    const d = this.data;
    if (!d) return;
    const times = [d.lastActivity + IDLE_MS, ...d.graces.map((g) => g.due)];
    if (d.state?.deadline) times.push(d.state.deadline);
    if (!d.state) times.push(d.reservedAt + RESERVATION_MS);
    await this.ctx.storage.setAlarm(Math.min(...times));
  }
  async alarm() {
    const d = this.data;
    if (!d) return;
    const now = Date.now();
    if (!d.state && now >= d.reservedAt + RESERVATION_MS) return this.destroy();
    if (now >= d.lastActivity + IDLE_MS) return this.destroy();
    const due = d.graces.filter((g) => g.due <= now);
    d.graces = d.graces.filter((g) => g.due > now);
    for (const g of due) {
      const s = d.state;
      const player = s?.players.find((x) => x.id === g.playerId);
      if (!s || !player || player.connected) continue;
      if (g.kind === "lobby" && s.phase === "lobby") {
        await this.leaveRoom(g.playerId);
        if (!this.data) return;
      }
      if (g.kind === "host" && this.data.state.hostId === g.playerId) await this.commit(ensureHost(this.data.state));
      if (this.data && !this.data.state.players.some((x) => x.connected)) {
        this.data.lastActivity = Math.min(this.data.lastActivity, now - 2 * 60 * 60 * 1e3);
      }
    }
    if (this.data?.state?.deadline && this.data.state.deadline <= now) {
      await this.commit(timeout(this.data.state, now));
    } else {
      await this.save();
    }
  }
  /** A socket closed: mark the player offline unless another tab of theirs is still open. */
  async onSocketGone(ws) {
    const d = this.data;
    if (!d?.state) return;
    const a = ws.deserializeAttachment();
    if (a?.screen) {
      await this.broadcast();
      return;
    }
    const id = a?.playerId;
    if (!id || !d.state.players.some((x) => x.id === id)) return;
    if (this.socketsOf(id, ws).length) return;
    const now = Date.now();
    d.graces = d.graces.filter((g) => g.playerId !== id);
    d.graces.push({ playerId: id, kind: "host", due: now + HOST_GRACE_MS });
    if (d.state.phase === "lobby") d.graces.push({ playerId: id, kind: "lobby", due: now + LOBBY_GRACE_MS });
    await this.commit(setConnected(d.state, id, false, now));
  }
  /** Delete the room: close every socket and wipe storage. */
  async destroy() {
    const code = this.data?.code;
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment();
      if (a.screen) this.send(ws, { event: "screen:closed" });
      try {
        ws.close(1001, "room closed");
      } catch {
      }
    }
    this.data = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    if (code) this.background(this.live.removeRoom(code));
  }
  /** D1 bookkeeping that must never slow down or break the game. */
  background(p) {
    this.ctx.waitUntil(p.catch((err) => console.error("background task failed", err instanceof Error ? err.message : err)));
  }
};
function fail2(msg) {
  throw new GameError(msg);
}
__name(fail2, "fail");

// src/worker/index.ts
var CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";
var NOT_FOUND2 = "\u0627\u0644\u0631\u0648\u0645 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u060C \u062A\u0623\u0643\u062F \u0645\u0646 \u0627\u0644\u0643\u0648\u062F";
var ROOMS_WINDOW_MS = 10 * 6e4;
var RPC_LIMITS = {
  "app:config": [60, 1e4],
  "auth:request-code": [3, 6e4],
  "auth:verify": [10, 6e4],
  "auth:logout": [20, 6e4],
  "pay:checkout": [5, 6e4]
};
var normalizeCode = /* @__PURE__ */ __name((raw) => String(raw ?? "").trim().toUpperCase().slice(0, 8), "normalizeCode");
var newCode = /* @__PURE__ */ __name(() => Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join(""), "newCode");
function services(env) {
  const vars = env;
  const settings = new D1Settings(env.DB, vars);
  const accounts = new D1Accounts(env.DB, async () => (await settings.get()).freeGames);
  const orders = new D1Orders(env.DB);
  const payments = /* @__PURE__ */ __name(async () => {
    const s = await settings.get();
    return new Payments({
      orders,
      settings: /* @__PURE__ */ __name(() => s, "settings"),
      grant: /* @__PURE__ */ __name((email, days) => accounts.grantPaid(email, days), "grant"),
      apiBase: env.PAYMENT_API_BASE || void 0
    });
  }, "payments");
  return { settings, accounts, orders, payments, live: new D1Live(env.DB), limits: new D1RateLimit(env.DB) };
}
__name(services, "services");
function originAllowed(req, env) {
  const origin = req.headers.get("Origin");
  if (!origin) return true;
  try {
    if (new URL(origin).host === new URL(req.url).host) return true;
  } catch {
    return false;
  }
  const allowed = (env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return allowed.includes(origin);
}
__name(originAllowed, "originAllowed");
async function readBody(req) {
  if (Number(req.headers.get("content-length") ?? 0) > 16e3) return {};
  try {
    const b = await req.json();
    return b && typeof b === "object" ? b : {};
  } catch {
    return {};
  }
}
__name(readBody, "readBody");
var str = /* @__PURE__ */ __name((v, max) => Array.from(String(v ?? "").trim()).slice(0, max).join(""), "str");
var worker_default = {
  async fetch(req, env, ctx) {
    const url2 = new URL(req.url);
    const path = url2.pathname;
    const ip = clientIp(req);
    if (path === "/health") return json({ ok: true });
    if (path === "/ws") {
      if (req.headers.get("Upgrade") !== "websocket") return json({ ok: false, error: "WebSocket \u0641\u0642\u0637" }, 426);
      if (!originAllowed(req, env)) return json({ ok: false, error: "origin not allowed" }, 403);
      const code = normalizeCode(url2.searchParams.get("code"));
      if (!/^[A-Z]{4}$/.test(code)) return json({ ok: false, error: NOT_FOUND2 }, 404);
      return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(req);
    }
    const s = services(env);
    if (path === "/api/rooms" && req.method === "POST") {
      try {
        const settings = await s.settings.get();
        if (settings.maintenance) return json({ ok: false, error: "\u0627\u0644\u0644\u0639\u0628\u0629 \u0641\u064A \u0635\u064A\u0627\u0646\u0629 \u0642\u0635\u064A\u0631\u0629\u060C \u062C\u0631\u0651\u0628 \u0628\u0639\u062F \u0642\u0644\u064A\u0644" });
        const perIp = Number(env.ROOMS_PER_IP ?? 20);
        if (!await s.limits.take(`rooms:${ip}`, perIp, ROOMS_WINDOW_MS)) return json({ ok: false, error: "\u0623\u0646\u0634\u0623\u062A \u0631\u0648\u0645\u0627\u062A \u0643\u062B\u064A\u0631\u0629\u060C \u0627\u0646\u062A\u0638\u0631 \u0642\u0644\u064A\u0644\u0627\u064B" });
        let ownerEmail;
        if (settings.requireAccount) {
          const b = await readBody(req);
          const account = await s.accounts.fromToken(str(b.accountToken, 100));
          if (!account) throw new AccountError("\u0633\u062C\u0651\u0644 \u062F\u062E\u0648\u0644\u0643 \u0628\u0627\u0644\u0628\u0631\u064A\u062F \u0644\u0625\u0646\u0634\u0627\u0621 \u0631\u0648\u0645", "unauthorized");
          await s.accounts.assertCanPlay(account.email);
          ownerEmail = account.email;
        }
        for (let attempt = 0; attempt < 10; attempt++) {
          const code = newCode();
          const res = await env.ROOMS.get(env.ROOMS.idFromName(code)).fetch("https://room/init", {
            method: "POST",
            body: JSON.stringify({ code, ownerEmail })
          });
          if (res.ok) return json({ ok: true, code });
          if (res.status !== 409) break;
        }
        return json({ ok: false, error: "\u0627\u0644\u062E\u0627\u062F\u0645 \u0645\u0634\u063A\u0648\u0644 \u0627\u0644\u0622\u0646\u060C \u062D\u0627\u0648\u0644 \u0628\u0639\u062F \u0642\u0644\u064A\u0644" });
      } catch (err) {
        if (err instanceof AccountError) return json({ ok: false, error: err.message, code: err.code });
        console.error("create room failed", err);
        return json({ ok: false, error: "\u062D\u062F\u062B \u062E\u0637\u0623 \u063A\u064A\u0631 \u0645\u062A\u0648\u0642\u0639" });
      }
    }
    const rpc = path.match(/^\/api\/rpc\/([a-z:-]+)$/);
    if (rpc && req.method === "POST") {
      const event = rpc[1];
      const limit = RPC_LIMITS[event];
      if (!limit) return json({ ok: false, error: "\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641" }, 404);
      if (!await s.limits.take(`rpc:${event}:${ip}`, limit[0], limit[1])) {
        return json({ ok: false, error: "\u0637\u0644\u0628\u0627\u062A \u0643\u062B\u064A\u0631\u0629\u060C \u0627\u0646\u062A\u0638\u0631 \u0642\u0644\u064A\u0644\u0627\u064B", code: "rate_limited" });
      }
      const p = await readBody(req);
      try {
        switch (event) {
          case "app:config": {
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
                checkout: pay.enabled()
              },
              account: await s.accounts.fromToken(str(p.accountToken, 100))
            });
          }
          case "auth:request-code": {
            const { email, code } = await s.accounts.requestCode(str(p.email, 254));
            console.log(`[login code] ${email}: ${code}`);
            return json({ ok: true, email });
          }
          case "auth:verify": {
            const { token, account } = await s.accounts.verifyCode(str(p.email, 254), str(p.code, 10));
            return json({ ok: true, token, account });
          }
          case "auth:logout": {
            await s.accounts.logout(str(p.accountToken, 100));
            return json({ ok: true });
          }
          case "pay:checkout": {
            const account = await s.accounts.fromToken(str(p.accountToken, 100));
            if (!account) throw new AccountError("\u0633\u062C\u0651\u0644 \u062F\u062E\u0648\u0644\u0643 \u0628\u0627\u0644\u0628\u0631\u064A\u062F \u0623\u0648\u0644\u0627\u064B", "unauthorized");
            const { url: payUrl } = await (await s.payments()).checkout(account.email, url2.origin);
            return json({ ok: true, url: payUrl });
          }
        }
      } catch (err) {
        if (err instanceof AccountError) return json({ ok: false, error: err.message, code: err.code });
        if (err instanceof PaymentError) return json({ ok: false, error: err.message });
        console.error(`${event} failed`, err);
        return json({ ok: false, error: event === "pay:checkout" ? "\u062A\u0639\u0630\u0651\u0631 \u0628\u062F\u0621 \u0627\u0644\u062F\u0641\u0639\u060C \u062D\u0627\u0648\u0644 \u0644\u0627\u062D\u0642\u0627\u064B" : "\u062D\u062F\u062B \u062E\u0637\u0623 \u063A\u064A\u0631 \u0645\u062A\u0648\u0642\u0639" });
      }
    }
    if (path === "/pay/return" && req.method === "GET") {
      const orderId = url2.searchParams.get("order")?.slice(0, 64) ?? "";
      const q = url2.searchParams;
      const hint = (q.get("session_id") ?? q.get("tap_id") ?? q.get("id") ?? "").slice(0, 128) || void 0;
      let status = "failed";
      try {
        status = await (await s.payments()).confirm(orderId, hint);
      } catch (err) {
        if (!(err instanceof PaymentError)) console.error("payment return failed", err);
      }
      const to = status === "paid" ? "success" : status === "pending" ? "pending" : "failed";
      return new Response(null, { status: 303, headers: { Location: `/?pay=${to}`, ...SECURITY_HEADERS } });
    }
    const hook = path.match(/^\/api\/pay\/webhook\/([a-z]+)$/);
    if (hook && req.method === "POST") {
      const type = req.headers.get("content-type") ?? "";
      let payload = {};
      try {
        payload = type.includes("application/x-www-form-urlencoded") ? Object.fromEntries(new URLSearchParams(await req.text())) : await req.json();
      } catch {
      }
      ctx.waitUntil(
        s.payments().then((p) => p.onWebhook(hook[1], payload)).catch((err) => console.error("webhook check failed", err instanceof Error ? err.message : err))
      );
      return json({ received: true });
    }
    if (path.startsWith("/api/admin/")) {
      return handleAdmin(req, path.slice("/api/admin".length), {
        db: env.DB,
        password: env.ADMIN_PASSWORD ?? "",
        settings: s.settings,
        accounts: s.accounts,
        orders: s.orders,
        live: s.live,
        limits: s.limits,
        payments: s.payments,
        ip
      });
    }
    if (path.startsWith("/api/")) return json({ ok: false, error: "\u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" }, 404);
    return env.ASSETS.fetch(req);
  },
  /** Daily tidy-up: expired rate-limit windows and admin sessions. */
  async scheduled(_event, env) {
    await new D1RateLimit(env.DB).sweep();
    await env.DB.prepare("DELETE FROM admin_sessions WHERE expires < ?").bind(Date.now()).run();
    await env.DB.prepare("DELETE FROM login_codes WHERE expires < ?").bind(Date.now()).run();
    await env.DB.prepare("DELETE FROM rooms WHERE updated_at < ?").bind(Date.now() - 4 * 60 * 60 * 1e3).run();
  }
};

// node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body2 = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body2);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body2, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-K8TppH/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = worker_default;

// node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-K8TppH/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  GameRoom,
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=index.js.map
