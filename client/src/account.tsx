// Optional email accounts for room creators (enabled on the server with REQUIRE_ACCOUNT=true).
import { useEffect, useState } from 'react';
import { call } from './socket';
import type { Look } from '../../src/shared/look';
import type { PublicTiers } from '../../src/shared/pricing';
import { setLook } from './look';
import { backup, isApp, isNative, platform } from './platform';

export interface AppConfig {
  requireAccount: boolean;
  freeGames: number;
  paymentUrl: string;
  priceLabel: string;
  announcement: string;
  maintenance: boolean;
  /** Online checkout is ready on the server. */
  checkout: boolean;
  /** Plans and section packs on sale (src/server/plans.ts publicOffer). */
  offer?: Offer;
  /** The owner's seasonal theme and the TV's mode. */
  look?: Look;
  /** The phone app's in-app purchases: RevenueCat's public key for each store ('' = not set up). */
  store?: StoreIds;
  /** Free against subscriber, for the subscription page (/pricing). */
  tiers?: PublicTiers;
}
/** The RevenueCat key of this phone's store, or '' (in-app purchases not set up yet). */
export const storeKey = (config: AppConfig | null) => config?.store?.[platform === 'ios' ? 'apple' : 'google'] ?? '';

export interface StoreIds {
  apple: string;
  google: string;
}
export interface Offer {
  currency: string;
  plans: { id: string; name: string; days: number; priceMinor: number; price: string; perDay: string; store?: StoreIds }[];
  packs: { section: string; priceMinor: number; price: string; store?: StoreIds }[];
  gifts: boolean;
  vatNote: string;
}
export interface AccountView {
  email: string;
  gamesStarted: number;
  freeLeft: number;
  paid: boolean;
  /** Sections bought on their own. */
  packs?: string[];
  /** When the subscription ends (epoch ms). */
  paidUntil?: number | null;
}

const TOKEN_KEY = 'alsundooq:account';
export const loadAccountToken = () => {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
};
const saveAccountToken = (t: string | null) => {
  try {
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* storage unavailable */ }
  backup(TOKEN_KEY, t);
};

/** Server settings plus the signed-in account, if any. */
export function useAccount() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [account, setAccount] = useState<AccountView | null>(null);
  const refresh = async () => {
    const res = await call<{ config: AppConfig; account: AccountView | null }>('app:config', { accountToken: loadAccountToken() });
    if (res.ok) {
      setConfig(res.config);
      setLook(res.config.look);
      setAccount(res.account);
    }
  };
  useEffect(() => { refresh(); }, []);
  const signedIn = (token: string, a: AccountView) => {
    saveAccountToken(token);
    setAccount(a);
  };
  const logout = async () => {
    const token = loadAccountToken();
    if (token) await call('auth:logout', { accountToken: token });
    saveAccountToken(null);
    setAccount(null);
    if (isNative) import('./purchases').then((p) => p.signOutPurchases()).catch(() => {});
  };
  return { config, account, signedIn, logout, refresh };
}

export function AccountBar({ account, config, onLogout, onSubscribe }: { account: AccountView; config: AppConfig; onLogout: () => void; onSubscribe?: () => void }) {
  const [deleting, setDeleting] = useState(false);
  // The app sells through its store (when set up); the website through its payment page.
  const canSubscribe = isApp ? !!storeKey(config) : !!(config.checkout || config.paymentUrl);
  const until = account.paid && account.paidUntil ? new Date(account.paidUntil).toLocaleDateString('ar-SA', { day: 'numeric', month: 'long' }) : '';
  return (
    <div className="account-bar" data-testid="account-bar">
      <span dir="ltr" className="email">{account.email}</span>
      <span className={`quota ${account.paid ? 'paid' : account.freeLeft === 0 ? 'empty' : ''}`}>
        {account.paid ? `⭐ مشترك${until ? ` حتى ${until}` : ''}` : `متبقي ${account.freeLeft} من ${config.freeGames} ألعاب مجانية`}
      </span>
      {onSubscribe && canSubscribe && (
        <button className="btn small primary" onClick={onSubscribe}>{account.paid ? '⭐ جدّد' : '⭐ اشترك'}</button>
      )}
      <button className="link" onClick={onLogout}>خروج</button>
      {isApp && (
        <span className="account-links">
          <a href="/privacy">الخصوصية</a> · <button className="link danger" onClick={() => setDeleting(true)} data-testid="delete-account">حذف الحساب</button>
        </span>
      )}
      {deleting && <DeleteAccount email={account.email} onClose={() => setDeleting(false)} onDeleted={() => { setDeleting(false); onLogout(); }} />}
    </div>
  );
}

/** Deleting the account from inside the app (an App Store rule): explained, then confirmed by typing «حذف». */
function DeleteAccount({ email, onClose, onDeleted }: { email: string; onClose: () => void; onDeleted: () => void }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const remove = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const res = await call('account:delete', { accountToken: loadAccountToken(), confirm: typed.trim() });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    onDeleted();
  };
  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="delete-title" data-testid="delete-dialog">
      <form className="sheet-card delete-account" onSubmit={remove}>
        <h3 id="delete-title">حذف الحساب نهائياً</h3>
        <p>سيُحذف حسابك <span dir="ltr">{email}</span> من خوادمنا الآن: اشتراكك وما بقي منه، والأقسام التي اشتريتها، وتسجيل دخولك. لا يمكن التراجع.</p>
        <p className="muted small">نحتفظ بسجل المدفوعات بلا بريدك لأن القانون يطلبه. الاشتراكات المتجددة في المتجر (إن وُجدت) تُلغى من إعدادات حسابك في المتجر.</p>
        <label className="stack">
          <span>اكتب <b>حذف</b> للتأكيد</span>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus aria-label="اكتب حذف للتأكيد" data-testid="delete-confirm" />
        </label>
        {error && <p className="error-text" role="alert">{error}</p>}
        <button className="btn danger" disabled={busy || typed.trim() !== 'حذف'} data-testid="delete-go">{busy ? 'جارٍ الحذف…' : 'احذف حسابي نهائياً'}</button>
        <button type="button" className="btn ghost" onClick={onClose} disabled={busy}>إلغاء</button>
      </form>
    </div>
  );
}
