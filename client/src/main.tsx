import { Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { syncSection } from './contentSync';
import { PrivacyPage } from './Privacy';
import { PresenterScreen } from './Screen';
import { SetupWizard } from './Setup';
import { countVisit } from './visit';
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
const Page = path === '/admin' ? AdminPanel : path === '/tv' ? PresenterScreen : path === '/privacy' ? PrivacyPage : path === '/setup' ? SetupWizard : App;
createRoot(document.getElementById('root')!).render(<Page />);
// Count visitors of the game (not the owner's pages).
if (path !== '/admin' && path !== '/setup') countVisit();
// The avatars the owner chose (each room's section is loaded once the player is in its lobby).
syncSection('meta');

// Installable app (PWA): register the service worker in production builds only.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* not critical */ });
  });
}
