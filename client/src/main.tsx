import { createRoot } from 'react-dom/client';
import { AdminPanel } from './Admin';
import { App } from './App';
import { syncContent } from './contentSync';
import { PrivacyPage } from './Privacy';
import { PresenterScreen } from './Screen';
import { SetupWizard } from './Setup';
import { countVisit } from './visit';
import './styles.css';

// Pages sharing one build: the game, the TV screen (/tv), the owner's panel (/admin), /setup and /privacy.
const path = location.pathname.replace(/\/+$/, '');
const Page = path === '/admin' ? AdminPanel : path === '/tv' ? PresenterScreen : path === '/privacy' ? PrivacyPage : path === '/setup' ? SetupWizard : App;
createRoot(document.getElementById('root')!).render(<Page />);
// Count visitors of the game (not the owner's pages).
if (path !== '/admin' && path !== '/setup') countVisit();
// Load the owner's latest content (the built-in content shows until it arrives).
syncContent();

// Installable app (PWA): register the service worker in production builds only.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* not critical */ });
  });
}
