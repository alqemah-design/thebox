// Optional email accounts for room creators (enabled on the server with REQUIRE_ACCOUNT=true).
import { useEffect, useState } from 'react';
import { call } from './socket';

export interface AppConfig {
  requireAccount: boolean;
  freeGames: number;
  paymentUrl: string;
  priceLabel: string;
  announcement: string;
  maintenance: boolean;
  /** Online checkout is ready on the server. */
  checkout: boolean;
}
export interface AccountView {
  email: string;
  gamesStarted: number;
  freeLeft: number;
  paid: boolean;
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
};

/** Server settings plus the signed-in account, if any. */
export function useAccount() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [account, setAccount] = useState<AccountView | null>(null);
  const refresh = async () => {
    const res = await call<{ config: AppConfig; account: AccountView | null }>('app:config', { accountToken: loadAccountToken() });
    if (res.ok) {
      setConfig(res.config);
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
  return (
    <div className="account-bar" data-testid="account-bar">
      <span dir="ltr" className="email">{account.email}</span>
      <span className={`quota ${account.paid ? 'paid' : account.freeLeft === 0 ? 'empty' : ''}`}>
        {account.paid ? '⭐ مشترك' : `متبقي ${account.freeLeft} من ${config.freeGames} ألعاب مجانية`}
      </span>
      {!account.paid && onSubscribe && (config.checkout || config.paymentUrl) && (
        <button className="btn small primary" onClick={onSubscribe}>⭐ اشترك</button>
      )}
      <button className="link" onClick={onLogout}>خروج</button>
    </div>
  );
}

export function Paywall({ config, onClose, exhausted = true }: { config: AppConfig | null; onClose?: () => void; exhausted?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pay = async () => {
    setBusy(true);
    setError('');
    const res = await call<{ url: string }>('pay:checkout', { accountToken: loadAccountToken() });
    if (!res.ok) {
      setBusy(false);
      return setError(res.error);
    }
    // Off to the provider's secure payment page; it sends the player back to /pay/return.
    location.href = res.url;
  };
  return (
    <div className="panel paywall" data-testid="paywall">
      <div className="logo small">⭐</div>
      <h3>{exhausted ? (config?.freeGames ? 'انتهت ألعابك المجانية' : 'اشترك لتبدأ اللعب') : 'اشترك في الصندوق'}</h3>
      <p className="muted">
        {exhausted && config?.freeGames ? `استمتعت بـ ${config.freeGames} ألعاب مجانية. ` : ''}اشترك لتنشئ رومات بلا حدود، بـ ١٢ لاعباً، مع الأشياء الصعبة وشاشة العرض.
      </p>
      {config?.priceLabel && <p className="price">{config.priceLabel}</p>}
      {config?.checkout ? (
        <button className="btn primary" disabled={busy} onClick={pay}>{busy ? 'جارٍ فتح صفحة الدفع…' : 'اشترك الآن 💳'}</button>
      ) : config?.paymentUrl ? (
        <a className="btn primary" href={config.paymentUrl} target="_blank" rel="noreferrer">اشترك الآن</a>
      ) : (
        <p className="hint">الاشتراك سيتوفر قريباً.</p>
      )}
      {config?.checkout && <p className="muted small">الدفع يتم في صفحة آمنة لمزوّد الدفع، ويتفعّل اشتراكك تلقائياً بعده.</p>}
      {error && <p className="error-text" role="alert">{error}</p>}
      {onClose && <button className="btn ghost" onClick={onClose}>رجوع</button>}
    </div>
  );
}
