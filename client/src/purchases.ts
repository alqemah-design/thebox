// In-app purchases in the phone app: App Store (iPhone) and Google Play Billing (Android), both through
// RevenueCat. Loaded only inside the app. The server gives what was bought (webhook from RevenueCat →
// src/worker/app.ts), exactly as a web payment would; this file only shows prices and starts purchases.
import { PRODUCT_CATEGORY, PURCHASES_ERROR_CODE, Purchases, type PurchasesStoreProduct } from '@revenuecat/purchases-capacitor';

let configuredFor: string | null = null;

/** Start RevenueCat for this account (its anonymous id from the server), or switch to it. */
export async function setupPurchases(apiKey: string, appUserID: string) {
  if (configuredFor === appUserID) return;
  if (configuredFor === null && !(await Purchases.isConfigured()).isConfigured) await Purchases.configure({ apiKey, appUserID });
  else await Purchases.logIn({ appUserID });
  configuredFor = appUserID;
}

/** Signing out of the game: RevenueCat forgets the account on this phone too. */
export async function signOutPurchases() {
  if (configuredFor === null) return;
  configuredFor = null;
  await Purchases.logOut().catch(() => {});
}

export type StoreProducts = Record<string, PurchasesStoreProduct>;

/** The store's own products (with prices in the player's currency) for these ids. */
export async function loadProducts(ids: string[]): Promise<StoreProducts> {
  const wanted = [...new Set(ids.filter(Boolean))];
  if (!wanted.length) return {};
  const out: StoreProducts = {};
  // One-time products (packs, and plans sold as passes) and subscriptions are asked for separately on Android.
  for (const type of [PRODUCT_CATEGORY.NON_SUBSCRIPTION, PRODUCT_CATEGORY.SUBSCRIPTION]) {
    const { products } = await Purchases.getProducts({ productIdentifiers: wanted, type }).catch(() => ({ products: [] as PurchasesStoreProduct[] }));
    for (const p of products) {
      out[p.identifier] = p;
      // Google Play subscriptions come back as "product:base-plan".
      out[p.identifier.split(':')[0]] ??= p;
    }
  }
  return out;
}

/** Buy. Resolves 'done', 'cancelled' (the player closed the store's sheet) or an error message. */
export async function buy(product: PurchasesStoreProduct): Promise<'done' | 'cancelled' | string> {
  try {
    await Purchases.purchaseStoreProduct({ product });
    return 'done';
  } catch (err) {
    const e = err as { code?: string; userCancelled?: boolean | null; message?: string };
    if (e.userCancelled || e.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) return 'cancelled';
    if (e.code === PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR) return 'الدفع قيد المراجعة، يتفعّل الشراء تلقائياً بعد الموافقة';
    if (e.code === PURCHASES_ERROR_CODE.PURCHASE_NOT_ALLOWED_ERROR) return 'الشراء غير مسموح على هذا الجهاز';
    if (e.code === PURCHASES_ERROR_CODE.NETWORK_ERROR) return 'تعذّر الاتصال بالمتجر، تأكد من الإنترنت';
    return 'تعذّر إتمام الشراء، حاول مرة أخرى';
  }
}

/** «استعادة المشتريات»: the store re-reads this phone's purchases (the server then gives what is missing). */
export async function restorePurchases(): Promise<boolean> {
  try {
    await Purchases.restorePurchases();
    return true;
  } catch {
    return false;
  }
}
