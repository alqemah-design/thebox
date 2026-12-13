// The phone app's native side (Capacitor plugins). Loaded only inside the app (see ./platform), so none
// of this reaches the website. Every call is best effort: a missing plugin never breaks the game.
import { App } from '@capacitor/app';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { KeepAwake } from '@capacitor-community/keep-awake';
import { Network } from '@capacitor/network';
import { Preferences } from '@capacitor/preferences';
import { Share } from '@capacitor/share';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { roomFromLink } from './platform';

/** The game's dark purple (status bar, splash, behind the pages). */
export const APP_COLOR = '#1d1438';

/** Values copied into the app's own storage (the web view's localStorage may be cleared by iOS). */
const BACKED_UP = ['alsundooq:account', 'alsundooq:session', 'alsundooq:name', 'alsundooq:avatar'];

export async function backup(key: string, value: string | null) {
  if (value === null) await Preferences.remove({ key });
  else await Preferences.set({ key, value });
}

/** At start: put back what localStorage lost, and copy what only it has. */
export async function restore() {
  for (const key of BACKED_UP) {
    try {
      const local = localStorage.getItem(key);
      const { value } = await Preferences.get({ key });
      if (local === null && value !== null) localStorage.setItem(key, value);
      else if (local !== null && value !== local) await Preferences.set({ key, value: local });
    } catch { /* storage unavailable */ }
  }
}

/** A short buzz: your turn, answers landing on the boxes, a box opening. */
export async function haptic(kind: 'turn' | 'answer' | 'open') {
  try {
    if (kind === 'turn') {
      await Haptics.notification({ type: NotificationType.Success });
      setTimeout(() => Haptics.impact({ style: ImpactStyle.Heavy }).catch(() => {}), 250);
    } else if (kind === 'answer') await Haptics.impact({ style: ImpactStyle.Light });
    else await Haptics.impact({ style: ImpactStyle.Medium });
  } catch { /* no haptics */ }
}

/** The phone's share sheet (an invite link). False when it could not open (the caller copies instead). */
export async function shareLink(text: string, url: string): Promise<boolean> {
  try {
    if (!(await Share.canShare()).value) return false;
    await Share.share({ title: 'لعبة الصندوق', text, url, dialogTitle: 'ادعُ أصدقاءك' });
    return true;
  } catch (err) {
    // Closing the sheet is not a failure.
    return /cancel/i.test(String((err as Error)?.message ?? err));
  }
}

/**
 * Share a picture (the results card) with the phone's share sheet: written to the app's cache first,
 * since the native sheet takes files. «Save image» is in the sheet too.
 */
export async function shareImage(blob: Blob, name: string, text: string): Promise<'done' | 'cancelled' | 'failed'> {
  try {
    const data = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
    const { uri } = await Filesystem.writeFile({ path: name, data, directory: Directory.Cache });
    await Share.share({ files: [uri], text, dialogTitle: 'شارك النتيجة' });
    return 'done';
  } catch (err) {
    return /cancel/i.test(String((err as Error)?.message ?? err)) ? 'cancelled' : 'failed';
  }
}

/** Keep the screen on while the app is open (the game is played with the phone on the table). */
export async function keepAwake(on: boolean) {
  try {
    if (on) await KeepAwake.keepAwake();
    else await KeepAwake.allowSleep();
  } catch { /* not supported */ }
}

/** Online or not, and a callback when it changes. */
export async function watchNetwork(onChange: (online: boolean) => void): Promise<boolean> {
  try {
    await Network.addListener('networkStatusChange', (s) => onChange(s.connected));
    return (await Network.getStatus()).connected;
  } catch {
    return navigator.onLine;
  }
}

/** Once, when the app starts: colours, splash, screen on, invite links. */
export async function startNative() {
  await restore();
  // The status bar follows the game's look: light text on the dark purple, dark text in light mode.
  const paintBar = () => {
    const light = document.documentElement.dataset.mode === 'light';
    StatusBar.setStyle({ style: light ? Style.Light : Style.Dark }).catch(() => {});
    const color = document.querySelector('meta[name="theme-color"]')?.getAttribute('content') || APP_COLOR;
    StatusBar.setBackgroundColor({ color }).catch(() => {}); // Android only
  };
  paintBar();
  new MutationObserver(paintBar).observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode', 'data-season'] });
  keepAwake(true);
  App.addListener('appUrlOpen', ({ url }) => {
    const code = roomFromLink(url);
    if (code) location.href = `/?room=${code}`;
  }).catch(() => {});
  // The splash stays until the first screen is drawn.
  requestAnimationFrame(() => SplashScreen.hide().catch(() => {}));
}
