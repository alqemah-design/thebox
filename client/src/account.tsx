// Optional email accounts for room creators (enabled on the server with REQUIRE_ACCOUNT=true).
import { useEffect, useState } from 'react';
import { call } from './socket';
import type { Look } from '../../src/shared/look';
import { setLook } from './look';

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
}
export interface Offer {
  currency: string;
  plans: { id: string; name: string; days: number; priceMinor: number; price: string; perDay: string }[];
  packs: { section: string; priceMinor: number; price: string }[];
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
  };
  return { config, account, signedIn, logout, refresh };
}

export function AccountBar({ account, config, onLogout, onSubscribe }: { account: AccountView; config: AppConfig; onLogout: () => void; onSubscribe?: () => void }) {
  const until = account.paid && account.paidUntil ? new Date(account.paidUntil).toLocaleDateString('ar-SA', { day: 'numeric', month: 'long' }) : '';
  return (
    <div className="account-bar" data-testid="account-bar">
      <span dir="ltr" className="email">{account.email}</span>
      <span className={`quota ${account.paid ? 'paid' : account.freeLeft === 0 ? 'empty' : ''}`}>
        {account.paid ? `⭐ مشترك${until ? ` حتى ${until}` : ''}` : `متبقي ${account.freeLeft} من ${config.freeGames} ألعاب مجانية`}
      </span>
      {onSubscribe && (config.checkout || config.paymentUrl) && (
        <button className="btn small primary" onClick={onSubscribe}>{account.paid ? '⭐ جدّد' : '⭐ اشترك'}</button>
      )}
      <button className="link" onClick={onLogout}>خروج</button>
    </div>
  );
}
