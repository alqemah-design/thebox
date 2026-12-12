import { Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { syncSection } from './contentSync';
import { NotFoundPage } from './NotFound';
import { PrivacyPage } from './Privacy';
import { ContactPage } from './Contact';
import { countVisit } from './visit';
import { initLook } from './look';
import './styles.css';

// Pages sharing one build: the game, the TV screen (/tv), the owner's panel (/admin), /setup, /privacy and /contact.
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
const Page = PAGES[path] ?? NotFoundPage;
// Light or dark, and the owner's seasonal theme (the panel and /setup stay plain).
initLook(Page === PresenterScreen ? 'tv' : Page === App || Page === NotFoundPage || Page === PrivacyPage || Page === ContactPage ? 'game' : 'admin');
createRoot(document.getElementById('root')!).render(<Page />);
// Count visitors of the game (not the owner's pages).
if (Page === App || Page === PresenterScreen) countVisit();
// The avatars the owner chose (each room's section is loaded once the player is in its lobby).
syncSection('meta');

// Installable app (PWA): register the service worker in production builds only.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* not critical */ });
  });
}
