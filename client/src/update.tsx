// "New version available" banner. Installed apps keep running the version they loaded, so they
// ask the server which version is deployed. If the owner pressed "force update" in the admin
// panel, devices reload by themselves, but never in the middle of a round.
// The phone app is different: its pages are files inside the app, so reloading shows the same version
// again (the banner came back after every «حدّث الآن»). A new app version comes from the App Store or
// Google Play, so the app shows no banner and never reloads for it; it still gets new content.
import { useEffect, useState } from 'react';
import { syncContent } from './contentSync';
import { isApp } from './platform';
import { call } from './socket';

const CHECK_MS = 5 * 60 * 1000;
const RELOADED_KEY = 'alsundooq:forced-reload';

/** Reload the page so the newest build is used (the service worker fetches pages fresh). */
export async function updateNow() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.update();
  } catch { /* no service worker */ }
  location.reload();
}

export function UpdateBanner({ inGame }: { inGame: boolean }) {
  const [available, setAvailable] = useState(false);
  const [forced, setForced] = useState(false);
  const [target, setTarget] = useState('');

  useEffect(() => {
    if (__APP_VERSION__ === 'dev') return; // local development build
    const check = async () => {
      const res = await call<{ version?: string; forceUpdateVersion?: string; contentVersion?: number }>('app:config', {});
      if (!res.ok) return;
      if (res.contentVersion !== undefined) syncContent(res.contentVersion);
      if (isApp) return; // the app's pages change only with a store update
      const newer = !!res.version && res.version !== 'dev' && res.version !== __APP_VERSION__;
      setAvailable(newer);
      setTarget(res.version ?? '');
      setForced(newer && !!res.forceUpdateVersion && res.forceUpdateVersion !== __APP_VERSION__);
    };
    check();
    const t = setInterval(check, CHECK_MS);
    const onVisible = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // A forced update waits until the player is not in the middle of a round. Only one automatic
  // reload per target version: if the page is still old afterwards (e.g. a stale cache), the
  // banner stays instead of reloading forever.
  useEffect(() => {
    if (!forced || inGame) return;
    let done = '';
    try { done = sessionStorage.getItem(RELOADED_KEY) ?? ''; } catch { /* ignore */ }
    if (done === target) return;
    try { sessionStorage.setItem(RELOADED_KEY, target); } catch { /* ignore */ }
    updateNow();
  }, [forced, inGame, target]);

  if (!available) return null;
  return (
    <div className="update-banner" role="status" data-testid="update-banner">
      <span>🎉 نسخة جديدة من اللعبة متاحة{forced && inGame ? ' (تتحدّث بعد هذه الجولة)' : ''}</span>
      <button className="btn small primary" onClick={updateNow}>حدّث الآن</button>
    </div>
  );
}
