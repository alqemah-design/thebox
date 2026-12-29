// The phone app's values the server needs (tab «📱 التطبيق» in the panel): the panel's value wins, and an
// empty one falls back to the server variable of the same use.
import { certPrints, type Settings } from './settingsCore';

export type AppKeys = Pick<Settings, 'reviewEmail' | 'reviewCode' | 'appleTeamId' | 'androidCertSha256'>;
/** The server variables (Cloudflare) these fall back to. */
export interface AppVars { REVIEW_LOGIN?: string; APPLE_TEAM_ID?: string; ANDROID_CERT_SHA256?: string }

/** Apple Team ID: from the panel («📱 التطبيق»), else the APPLE_TEAM_ID variable. '' when neither is valid. */
export function appleTeam(env: AppVars, s: AppKeys): string {
  const team = (s.appleTeamId || env.APPLE_TEAM_ID || '').trim().toUpperCase();
  return /^[A-Z0-9]{10}$/.test(team) ? team : '';
}

/** Android signing fingerprints: from the panel, else the ANDROID_CERT_SHA256 variable. */
export const androidPrints = (env: AppVars, s: AppKeys): string[] => certPrints(s.androidCertSha256 || env.ANDROID_CERT_SHA256 || '');

/**
 * The store reviewers' account: from the panel (email and code both set), else REVIEW_LOGIN ("email:123456").
 * Null when none is set, or when `rawEmail` is another email.
 */
export function reviewLogin(env: AppVars, s: AppKeys, rawEmail: string): { email: string; code: string } | null {
  const [email, code] = s.reviewEmail && s.reviewCode ? [s.reviewEmail, s.reviewCode] : (env.REVIEW_LOGIN ?? '').trim().split(':');
  if (!email || !/^\d{6}$/.test(code ?? '')) return null;
  return rawEmail.trim().toLowerCase() === email.toLowerCase() ? { email: email.toLowerCase(), code } : null;
}
