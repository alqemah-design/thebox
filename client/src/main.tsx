import { Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { syncSection } from './contentSync';
import { NotFoundPage } from './NotFound';
import { PrivacyPage } from './Privacy';
import { PresenterScreen } from './Screen';
import { SetupWizard } from './Setup';
import { countVisit } from './visit';
import { initLook } from './look';
import { Offline } from './Offline';
import { isApp, isNative } from './platform';
import './styles.css';

// Pages sharing one build: the game, the TV screen (/tv), the owner's panel (/admin), /setup and /privacy.
const path = location.pathname.replace(/\/+$/, '');
// The owner's panel (with the built-in content it compares against) is a separate download.
const LazyAdmin = lazy(() => import('./Admin').then((m) => ({ default: m.AdminPanel })));
const AdminPanel = () => (
  <Suspense fallback={<p className="muted center">جارٍ التحميل…</p>}>
    <LazyAdmin />
  </Suspense>
);
const PAGES: Record<string, () => JSX.Element> = { '': App, '/index.html': App, '/admin': AdminPanel, '/tv': PresenterScreen, '/privacy': PrivacyPage, '/setup': SetupWizard };
// The phone app has no owner's pages: the panel and the set-up wizard stay on the website.
if (isApp) {
  delete PAGES['/admin'];
  delete PAGES['/setup'];
}
const Page = PAGES[path] ?? NotFoundPage;
// Light or dark, and the owner's seasonal theme (the panel and /setup stay plain).
initLook(Page === PresenterScreen ? 'tv' : Page === App || Page === NotFoundPage || Page === PrivacyPage ? 'game' : 'admin');
const root = createRoot(document.getElementById('root')!);
if (isNative) {
  // The app first puts back the saved account and room (./native), then shows the game.
  import('./native')
    .then((n) => n.startNative())
    .catch(() => { /* the game works without the native extras */ })
    .finally(() => root.render(<Offline><Page /></Offline>));
} else root.render(isApp ? <Offline><Page /></Offline> : <Page />);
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
