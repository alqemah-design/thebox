// Optional email accounts for room creators (enabled on the server with REQUIRE_ACCOUNT=true).
import { useEffect, useState } from 'react';
import { call } from './socket';
import { packLabel } from '../../src/shared/sectionLabels';
import type { SectionId } from '../../src/shared/types';
import type { Look } from '../../src/shared/look';
import { setLook } from './look';
import { backup, isApp, isNative } from './platform';
import { StorePaywall, storeKey } from './StorePaywall';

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
}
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

export function SignIn({ onDone, onCancel, notify }: {
  onDone: (token: string, a: AccountView) => void; onCancel: () => void; notify: (m: string) => void;
}) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    const res = await call('auth:request-code', { email });
    setBusy(false);
    if (!res.ok) return notify(res.error);
    setSent(true);
  };
  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await call<{ token: string; account: AccountView }>('auth:verify', { email, code });
    setBusy(false);
    if (!res.ok) return notify(res.error);
    onDone(res.token, res.account);
  };

  return (
    <div className="panel signin" data-testid="signin">
      <h3>تسجيل الدخول لإنشاء روم</h3>
      <p className="muted small">إنشاء الروم يحتاج حساباً بالبريد. الانضمام لروم صديق لا يحتاج تسجيل.</p>
      {!sent ? (
        <form onSubmit={send} className="stack">
          <input type="email" dir="ltr" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" aria-label="البريد الإلكتروني" />
          <button className="btn primary" disabled={busy || !email}>أرسل رمز الدخول</button>
        </form>
      ) : (
        <form onSubmit={verify} className="stack">
          <p className="hint">أرسلنا رمزاً من ٦ أرقام إلى <span dir="ltr">{email}</span></p>
          <input inputMode="numeric" autoComplete="one-time-code" dir="ltr" className="code-input" autoFocus maxLength={6} value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="000000" aria-label="رمز الدخول" />
          <button className="btn primary" disabled={busy || code.length !== 6}>دخول</button>
          <button type="button" className="link" disabled={busy} onClick={() => send()}>إعادة إرسال الرمز</button>
        </form>
      )}
      <button className="btn ghost" onClick={onCancel}>إلغاء</button>
    </div>
  );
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

const sectionName = (id: string) => {
  const l = packLabel(id);
  return l ? `${l.icon} ${l.title}` : id;
};

type Choice = { kind: 'plan' | 'pack'; item: string };

/**
 * Subscribe: pick a plan (or one section for good), optionally as a gift or with a discount code,
 * then pay on the provider's page. Also where a gift code is redeemed.
 */
type PaywallProps = Parameters<typeof WebPaywall>[0] & {
  /** The app: a store purchase reached the account. */
  onBought?: (a: AccountView, message: string) => void;
};

/** The website pays on the provider's page; the phone app through its store (./StorePaywall). */
export function Paywall({ onBought, ...props }: PaywallProps) {
  return isApp ? <StorePaywall {...props} onBought={onBought} /> : <WebPaywall {...props} />;
}

function WebPaywall({ config, onClose, exhausted = true, pack, signedIn = true, onRedeemed, owned = [] }: {
  config: AppConfig | null;
  onClose?: () => void;
  exhausted?: boolean;
  /** Opened from a locked section: show its pack first. */
  pack?: string;
  signedIn?: boolean;
  onRedeemed?: (a: AccountView, days: number) => void;
  /** Sections this account already bought: not offered again. */
  owned?: string[];
}) {
  const offer = config?.offer;
  const plans = offer?.plans ?? [];
  const packs = (offer?.packs ?? []).filter((p) => !owned.includes(p.section));
  const initial: Choice | null = pack && packs.some((p) => p.section === pack)
    ? { kind: 'pack', item: pack }
    : plans.length ? { kind: 'plan', item: (plans.find((p) => p.id === 'month') ?? plans[0]).id } : null;
  const [choice, setChoice] = useState<Choice | null>(initial);
  const [gift, setGift] = useState(false);
  const [couponOpen, setCouponOpen] = useState(false);
  const [coupon, setCoupon] = useState('');
  const [applied, setApplied] = useState<{ code: string; price: string; percent: number } | null>(null);
  const [redeemOpen, setRedeemOpen] = useState(false);
  const [giftCode, setGiftCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const asGift = gift && choice?.kind === 'plan';
  const purchase = () => ({ kind: asGift ? 'gift' : choice?.kind, item: choice?.item, coupon: applied?.code ?? '' });
  const pick = (c: Choice) => { setChoice(c); setApplied(null); setError(''); };
  const selected = choice?.kind === 'pack' ? packs.find((p) => p.section === choice.item) : plans.find((p) => p.id === choice?.item);
  const yearSaving = (() => {
    const m = plans.find((p) => p.id === 'month'), y = plans.find((p) => p.id === 'year');
    if (!m || !y) return 0;
    return Math.round(100 - (y.priceMinor / 365) / (m.priceMinor / 30) * 100);
  })();

  const pay = async () => {
    if (!choice) return;
    setBusy(true);
    setError('');
    const res = await call<{ url: string }>('pay:checkout', { accountToken: loadAccountToken(), ...purchase() });
    if (!res.ok) {
      setBusy(false);
      return setError(res.error);
    }
    // Off to the provider's secure payment page; it sends the player back to /pay/return.
    location.href = res.url;
  };
  const apply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!coupon.trim()) return;
    setBusy(true);
    setError('');
    const res = await call<{ percent: number; price: string }>('pay:coupon', { ...purchase(), coupon: coupon.trim() });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setApplied({ code: coupon.trim().toUpperCase(), price: res.price, percent: res.percent });
  };
  const redeem = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const res = await call<{ days: number; account: AccountView }>('gift:redeem', { accountToken: loadAccountToken(), code: giftCode });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    onRedeemed?.(res.account, res.days);
  };

  const online = !!config?.checkout && !!choice;
  return (
    <div className="panel paywall" data-testid="paywall">
      <div className="logo small">⭐</div>
      <h3>{exhausted ? (config?.freeGames ? 'انتهت ألعابك المجانية' : 'اشترك لتبدأ اللعب') : 'اشترك في الصندوق'}</h3>
      <p className="muted">
        {exhausted && config?.freeGames ? `استمتعت بـ ${config.freeGames} ألعاب مجانية. ` : ''}اشترك لتنشئ رومات بلا حدود، بـ ١٢ لاعباً، مع كل الأقسام والمزايا. <b>أنت فقط تدفع، وأصدقاؤك يلعبون مجاناً.</b>
      </p>

      {config?.checkout && plans.length > 0 && (
        <div className="plans" role="radiogroup" aria-label="الخطة">
          {plans.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={choice?.kind === 'plan' && choice.item === p.id}
              className={`plan ${choice?.kind === 'plan' && choice.item === p.id ? 'on' : ''}`} onClick={() => pick({ kind: 'plan', item: p.id })} data-testid={`plan-${p.id}`}>
              <strong>{p.name}</strong>
              <span className="plan-price">{p.price}</span>
              {p.id === 'year' && yearSaving > 0 ? <small className="save">وفّر {yearSaving}٪</small> : p.days > 1 ? <small>{p.perDay} لليوم</small> : <small>لجمعة الليلة</small>}
            </button>
          ))}
        </div>
      )}
      {config?.checkout && packs.length > 0 && (
        <div className="packs">
          <p className="small muted">أو افتح قسماً واحداً للأبد:</p>
          <div className="pack-list">
            {packs.map((p) => (
              <button key={p.section} type="button" className={`chip ${choice?.kind === 'pack' && choice.item === p.section ? 'on' : ''}`}
                aria-pressed={choice?.kind === 'pack' && choice.item === p.section} onClick={() => pick({ kind: 'pack', item: p.section })} data-testid={`pack-${p.section}`}>
                {sectionName(p.section)} · {p.price}
              </button>
            ))}
          </div>
        </div>
      )}

      {config?.checkout && offer?.gifts && choice?.kind === 'plan' && (
        <label className="check-row">
          <input type="checkbox" checked={gift} onChange={(e) => { setGift(e.target.checked); setApplied(null); }} data-testid="as-gift" />
          <span>🎁 أشتريه هدية لشخص آخر (يصلك كود تعطيه له)</span>
        </label>
      )}

      {online && (
        couponOpen ? (
          <form className="coupon-row" onSubmit={apply}>
            <input dir="ltr" value={coupon} maxLength={30} onChange={(e) => { setCoupon(e.target.value); setApplied(null); }} placeholder="CODE" aria-label="كود الخصم" />
            <button className="btn small" disabled={busy || !coupon.trim()}>تطبيق</button>
          </form>
        ) : (
          <button type="button" className="link" onClick={() => setCouponOpen(true)}>عندي كود خصم</button>
        )
      )}
      {applied && <p className="ok-text" role="status">✅ خصم {applied.percent}٪: السعر الآن {applied.price}</p>}

      {online ? (
        <button className="btn primary" disabled={busy} onClick={pay} data-testid="pay">
          {busy ? 'جارٍ فتح صفحة الدفع…' : `ادفع ${applied?.price ?? selected?.price ?? ''} 💳`}
        </button>
      ) : config?.paymentUrl ? (
        <>
          {config?.priceLabel && <p className="price">{config.priceLabel}</p>}
          <a className="btn primary" href={config.paymentUrl} target="_blank" rel="noreferrer">اشترك الآن</a>
        </>
      ) : (
        <p className="hint">الاشتراك سيتوفر قريباً.</p>
      )}
      {online && offer?.vatNote && <p className="muted small">{offer.vatNote}</p>}
      {online && <p className="muted small">الدفع يتم في صفحة آمنة لمزوّد الدفع، ويتفعّل تلقائياً بعده. إن كنت مشتركاً تُضاف المدة الجديدة إلى ما بقي.</p>}

      {signedIn && (
        redeemOpen ? (
          <form className="coupon-row" onSubmit={redeem}>
            <input dir="ltr" value={giftCode} maxLength={20} onChange={(e) => setGiftCode(e.target.value)} placeholder="GIFT-XXXX-XXXX" aria-label="كود الهدية" />
            <button className="btn small" disabled={busy || giftCode.trim().length < 6}>تفعيل</button>
          </form>
        ) : (
          <button type="button" className="link" onClick={() => setRedeemOpen(true)} data-testid="redeem-open">🎁 عندي كود هدية</button>
        )
      )}
      {error && <p className="error-text" role="alert">{error}</p>}
      {onClose && <button className="btn ghost" onClick={onClose}>رجوع</button>}
    </div>
  );
}
