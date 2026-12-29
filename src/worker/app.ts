// What the phone app (Capacitor, iOS and Android) needs from the Worker:
//  - CORS for its two page origins, so it may call /api/* (the website itself is same-origin and unchanged);
//  - the files that let invite links open the app (Universal Links and App Links);
//  - each account's anonymous id at RevenueCat, the in-app purchase webhook, «استعادة المشتريات»;
//  - deleting an account and its data from inside the app.
import type { Payments } from '../server/payments/service';
import { customerPurchases, storeProduct, webhookAction, type StoreTransaction } from '../server/payments/store';
import type { Settings } from '../server/settingsCore';
import { androidPrints, appleTeam, type AppKeys } from '../server/appKeys';
export { reviewLogin } from '../server/appKeys';
import type { Env } from './env';
import { json } from './http';
import type { D1AppUsers } from './appAccounts';

/** The app's pages: capacitor://localhost (iOS) and https://localhost (Android). Nothing else is added. */
export const APP_ORIGINS = ['capacitor://localhost', 'https://localhost'];
export const APP_ID = 'fun.albox.app';

export const isAppOrigin = (origin: string | null) => !!origin && APP_ORIGINS.includes(origin);

const CORS_BASE = {
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
  Vary: 'Origin',
};

/** The answer to the browser's "may I?" (OPTIONS) from the app; null for anyone else. */
export function preflight(req: Request): Response | null {
  const origin = req.headers.get('Origin');
  if (req.method !== 'OPTIONS' || !isAppOrigin(origin)) return null;
  return new Response(null, { status: 204, headers: { ...CORS_BASE, 'Access-Control-Allow-Origin': origin! } });
}

/** Lets the app read this /api/* answer. Other origins get the answer unchanged (no CORS, as before). */
export function withCors(req: Request, res: Response): Response {
  const origin = req.headers.get('Origin');
  if (!isAppOrigin(origin) || res.status === 101) return res;
  const out = new Response(res.body, res);
  out.headers.set('Access-Control-Allow-Origin', origin!);
  out.headers.set('Vary', 'Origin');
  return out;
}

/* ---------------- Invite links open the app ---------------- */

const wellKnown = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' },
  });

/**
 * /.well-known/apple-app-site-association: only invite links (https://albox.fun/?room=ABCD) open the
 * app; every other page stays in the browser. Needs the Apple Team ID (panel or APPLE_TEAM_ID).
 */
export function appleAppSiteAssociation(env: Env, s: AppKeys): Response {
  const team = appleTeam(env, s);
  if (!team) return json({ ok: false, error: 'APPLE_TEAM_ID is not set' }, 404);
  return wellKnown({
    applinks: {
      details: [
        {
          appIDs: [`${team}.${APP_ID}`],
          components: [{ '/': '/', '?': { room: '????' }, comment: 'دعوة إلى غرفة' }],
        },
      ],
    },
  });
}

/** /.well-known/assetlinks.json for Android App Links. Needs the fingerprint (panel or ANDROID_CERT_SHA256; Play Console → App signing). */
export function assetLinks(env: Env, s: AppKeys): Response {
  const prints = androidPrints(env, s);
  if (!prints.length) return json({ ok: false, error: 'ANDROID_CERT_SHA256 is not set' }, 404);
  return wellKnown([
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: APP_ID, sha256_cert_fingerprints: prints },
    },
  ]);
}

/* ---------------- RevenueCat ---------------- */

const RC_BASE = 'https://api.revenuecat.com';
const rcBase = (env: Env) => (env.ALLOW_TEST_HOOKS === '1' && env.REVENUECAT_API_BASE ? env.REVENUECAT_API_BASE : RC_BASE).replace(/\/+$/, '');

/** RevenueCat's REST API with the secret key (REVENUECAT_API_KEY); null when the key is not set. */
async function revenueCat(env: Env, method: 'GET' | 'DELETE', appUserId: string): Promise<unknown | null> {
  const key = (env.REVENUECAT_API_KEY ?? '').trim();
  if (!key) return null;
  const res = await fetch(`${rcBase(env)}/v1/subscribers/${encodeURIComponent(appUserId)}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`RevenueCat ${method} ${res.status}`);
  return res.json().catch(() => ({}));
}

export interface StoreDeps {
  env: Env;
  settings: Settings;
  payments: Payments;
  users: D1AppUsers;
}

/** Give one store transaction (webhook or restore). Unknown products and users are logged, not given. */
export async function grantTransaction(d: StoreDeps, tx: StoreTransaction): Promise<string> {
  const email = await d.users.emailFor(tx.appUserId);
  if (!email) return 'unknown user';
  const product = storeProduct(d.settings, tx.store, tx.productId);
  if (!product) {
    console.error('store purchase of an unknown product', tx.store, tx.productId);
    return 'unknown product';
  }
  return d.payments.grantStore({ ...tx, email, product });
}

/** POST /api/app/revenuecat: RevenueCat tells us about a purchase or a refund. Checked by its secret header. */
export async function onRevenueCatWebhook(d: StoreDeps, body: unknown): Promise<string> {
  const a = webhookAction(body);
  if (a.do === 'ignore') return a.reason;
  if (a.do === 'refund') return (await d.payments.refundStore(a.store, a.transactionId)) ? 'refunded' : 'nothing to refund';
  return grantTransaction(d, a.tx);
}

/** «استعادة المشتريات»: ask RevenueCat for this account's one-time purchases and give any missing. */
export async function syncPurchases(d: StoreDeps, appUserId: string): Promise<{ checked: boolean; granted: number }> {
  const record = await revenueCat(d.env, 'GET', appUserId);
  if (record === null) return { checked: false, granted: 0 };
  let granted = 0;
  for (const tx of customerPurchases(record, appUserId)) if ((await grantTransaction(d, tx)) === 'granted') granted++;
  return { checked: true, granted };
}

/** On account deletion: remove the customer at RevenueCat too (best effort; needs REVENUECAT_API_KEY). */
export async function forgetAtRevenueCat(env: Env, appUserId: string): Promise<void> {
  await revenueCat(env, 'DELETE', appUserId).catch((err) => console.error('RevenueCat delete failed', err instanceof Error ? err.message : err));
}
