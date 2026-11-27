// "Install the game" button: Android/desktop use the browser's install prompt; iPhone gets instructions.
import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: BeforeInstallPromptEvent | null = null;
const subs = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    subs.forEach((f) => f());
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    subs.forEach((f) => f());
  });
}

const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent);

export function InstallButton() {
  const [, force] = useState(0);
  const [showIos, setShowIos] = useState(false);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    subs.add(f);
    return () => { subs.delete(f); };
  }, []);

  if (isStandalone()) return null;
  if (deferred) {
    return (
      <button
        className="btn install"
        onClick={async () => {
          await deferred?.prompt();
          deferred = null;
          force((n) => n + 1);
        }}
      >
        📲 ثبّت اللعبة على جهازك
      </button>
    );
  }
  if (isIos()) {
    return (
      <>
        <button className="btn install" onClick={() => setShowIos((v) => !v)}>📲 ثبّت اللعبة على الآيفون</button>
        {showIos && (
          <div className="panel ios-steps">
            <ol>
              <li>اضغط زر المشاركة <strong>⬆️</strong> في أسفل Safari</li>
              <li>اختر <strong>«إضافة إلى الشاشة الرئيسية»</strong></li>
              <li>اضغط <strong>«إضافة»</strong>، وستجد أيقونة الصندوق مع تطبيقاتك</li>
            </ol>
          </div>
        )}
      </>
    );
  }
  return null;
}
