import { Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { syncSection } from './contentSync';
import { NotFoundPage } from './NotFound';
import { PrivacyPage } from './Privacy';
import { ContactPage } from './Contact';
import { countVisit } from './visit';
import { initLook } from './look';
import { initMusic } from './music';
import { Offline } from './Offline';
import { isApp, isNative } from './platform';
import './styles.css';

// Pages sharing one build: the game, the TV screen (/tv), the owner's panel (/admin), /setup, /privacy, /contact and /pricing.
const path = location.pathname.replace(/\/+$/, '');
// The owner's panel (with the built-in content it compares against), the TV screen and /setup are
// separate downloads: the landing page loads only what it shows.
const later = (load: () => Promise<() => JSX.Element>) => {
  const Lazy = lazy(() => load().then((C) => ({ default: C })));
  return () => (
    <Suspense fallback={<p className="muted center">جارٍ التحميل…</p>}>
      <Lazy />
    </Suspense>
  );
};
const AdminPanel = later(() => import('./Admin').then((m) => m.AdminPanel));
const PresenterScreen = later(() => import('./Screen').then((m) => m.PresenterScreen));
const SetupWizard = later(() => import('./Setup').then((m) => m.SetupWizard));
const PAGES: Record<string, () => JSX.Element> = { '': App, '/index.html': App, '/admin': AdminPanel, '/tv': PresenterScreen, '/privacy': PrivacyPage, '/contact': ContactPage, '/setup': SetupWizard };
// The phone app has no owner's pages: the panel and the set-up wizard stay on the website.
if (isApp) {
  delete PAGES['/admin'];
  delete PAGES['/setup'];
}
// The subscription page keeps its built copy on screen until its own small file and the owner's
// current settings arrive, then shows them (unchanged if the server cannot be reached).
const pricing = path === '/pricing';
const Page = pricing ? null : PAGES[path] ?? NotFoundPage;
// Light or dark, and the owner's seasonal theme (the panel and /setup stay plain).
initLook(Page === PresenterScreen ? 'tv' : pricing || Page === App || Page === NotFoundPage || Page === PrivacyPage || Page === ContactPage ? 'game' : 'admin');
// Background music, if the owner allows it and this device's switch is on (not on the owner's pages).
initMusic();
const root = createRoot(document.getElementById('root')!);
const show = (P: () => JSX.Element) => root.render(isApp ? <Offline><P /></Offline> : <P />);
const ready = pricing ? import('./Pricing').then((m) => m.loadPricingPage()).catch(() => null) : Promise.resolve(Page);
if (isNative) {
  // The app first puts back the saved account and room (./native), then shows the game.
  import('./native')
    .then((n) => n.startNative())
    .catch(() => { /* the game works without the native extras */ })
    .finally(() => ready.then((P) => P && show(P)));
} else if (Page) show(Page);
else ready.then((P) => P && show(P));
// Count visitors of the game (not the owner's pages).
if (Page === App || Page === PresenterScreen) countVisit();
// The avatars the owner chose (each room's section is loaded once the player is in its lobby).
syncSection('meta');

// Installable app (PWA): register the service worker in production builds only (not in the phone app,
// whose files are inside the app already).
if ('serviceWorker' in navigator && import.meta.env.PROD && !isApp) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* not critical */ });
  });
}
