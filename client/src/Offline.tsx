// The phone app without internet: a calm full screen with «حاول مرة أخرى» instead of a blank or broken page.
// (The website never shows it: a browser with no internet cannot open the site in the first place.)
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { apiUrl, isNative } from './platform';
import { BOX_CLOSED_URL } from './Brand';

const CHECK_MS = 6000;

/** Can the game's server be reached now? */
async function reachable(): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), CHECK_MS);
  try {
    const res = await fetch(apiUrl('/health'), { cache: 'no-store', signal: ctrl.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function Offline({ children }: { children: ReactNode }) {
  const [state, setState] = useState<'ok' | 'offline' | 'checking'>('ok');
  // Seen offline at least once: back online, the page reloads so every screen starts fresh.
  const wasOffline = useRef(false);

  /** `quiet`: the first check at start, which shows nothing unless the server cannot be reached. */
  const check = async (quiet = false) => {
    if (!quiet) setState('checking');
    const ok = await reachable();
    if (ok && wasOffline.current) return location.reload();
    setState(ok ? 'ok' : 'offline');
    if (!ok) wasOffline.current = true;
  };

  useEffect(() => {
    check(true);
    // «Offline» is shown only once the server really cannot be reached: iOS can report a brief
    // disconnection when the app starts or comes back to the front. With no internet the check fails at once.
    const offline = async () => {
      if (await reachable()) return;
      setState('offline');
      wasOffline.current = true;
    };
    // «Connected» matters only after being offline: iOS also reports it when the app starts, and
    // checking then would flash the screen («نحاول الاتصال…») over a game that works.
    const online = () => { if (wasOffline.current) check(); };
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    let stop = false;
    if (isNative) {
      import('./native').then((n) => n.watchNetwork((up) => { if (!stop) (up ? online() : offline()); })).catch(() => {});
    }
    return () => {
      stop = true;
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
    };
  }, []);

  return (
    <>
      {children}
      {state !== 'ok' && (
        <div className="offline-screen" role="alertdialog" aria-labelledby="offline-title" data-testid="offline">
          <img src={BOX_CLOSED_URL} alt="" width={120} height={120} onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
          <h2 id="offline-title">ما فيه اتصال بالإنترنت</h2>
          <p>الصندوق يحتاج الإنترنت ليجمعك بأصدقائك. تأكد من الواي فاي أو بيانات الجوال، ثم حاول مرة أخرى.</p>
          <button className="btn primary" onClick={() => check()} disabled={state === 'checking'} data-testid="offline-retry">
            {state === 'checking' ? 'نحاول الاتصال…' : 'حاول مرة أخرى 🔄'}
          </button>
        </div>
      )}
    </>
  );
}
