// Where the game runs: the website (albox.fun in a browser) or the phone app (Capacitor, iOS and Android).
// The app's pages are files inside the app (capacitor://localhost on iOS, https://localhost on Android),
// so everything that talks to the server goes to API_ORIGIN, and links shared with friends use SITE_ORIGIN.
//
// Capacitor.isNativePlatform() is read from the object the app's native bridge puts on the page before
// any script runs, so the website itself loads none of Capacitor (the native code is a separate download
// that only the app opens: ./native).

interface CapacitorBridge {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
}
declare global {
  interface Window {
    Capacitor?: CapacitorBridge;
    /** Tests only (Playwright): show the app's screens in a browser, still talking to this server. */
    __ALBOX_TEST_PLATFORM__?: 'ios' | 'android';
  }
}

export type Platform = 'ios' | 'android' | 'web';

const bridge = typeof window !== 'undefined' ? window.Capacitor : undefined;
/** True only inside the real app. */
export const isNative = bridge?.isNativePlatform?.() === true;
const nativePlatform = isNative ? bridge?.getPlatform?.() : undefined;
const testPlatform = typeof window !== 'undefined' ? window.__ALBOX_TEST_PLATFORM__ : undefined;

export const platform: Platform =
  nativePlatform === 'ios' || nativePlatform === 'android' ? nativePlatform : testPlatform === 'ios' || testPlatform === 'android' ? testPlatform : 'web';
/** The app's screens (store purchases, no web payments, account deletion…). */
export const isApp = platform !== 'web';

/** The game's public address: links shared with friends always point here. */
export const SITE_ORIGIN = isNative ? 'https://albox.fun' : typeof location !== 'undefined' ? location.origin : 'https://albox.fun';
/** The server the game talks to. In the app it can be changed at build time (VITE_API_ORIGIN) to test against another server. */
export const API_ORIGIN = isNative ? (import.meta.env.VITE_API_ORIGIN || 'https://albox.fun').replace(/\/+$/, '') : SITE_ORIGIN;

/** Full address of a server path ("/api/…"): the same site on the web, albox.fun in the app. */
export const apiUrl = (path: string) => `${API_ORIGIN}${path}`;
/** The room's WebSocket address. */
export const wsUrl = (code: string) => `${API_ORIGIN.replace(/^http/, 'ws')}/ws?code=${encodeURIComponent(code)}`;
/** The host shown in "open albox.fun and type the code". */
export const siteHost = () => new URL(SITE_ORIGIN).host;

/**
 * An invite link opened the app (Universal Links / App Links): https://albox.fun/?room=ABCD.
 * The app opens that room the same way the website does.
 */
export function roomFromLink(link: string): string | null {
  try {
    const u = new URL(link);
    if (u.hostname !== 'albox.fun' && u.hostname !== 'www.albox.fun') return null;
    const code = u.searchParams.get('room')?.trim().toUpperCase() ?? '';
    return /^[A-Z]{4}$/.test(code) ? code : null;
  } catch {
    return null;
  }
}

/**
 * Keeps a small value (the account token, the room seat) in the app's own storage as well:
 * iOS may clear a web view's localStorage when the phone runs low on space. No-op on the website.
 */
export function backup(key: string, value: string | null) {
  if (!isNative) return;
  import('./native').then((n) => n.backup(key, value)).catch(() => { /* not critical */ });
}
