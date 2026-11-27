import { createRoot } from 'react-dom/client';
import { AdminPanel } from './Admin';
import { App } from './App';
import { PresenterScreen } from './Screen';
import './styles.css';

// Three pages share one build: the game, the TV screen (/tv) and the owner's panel (/admin).
const path = location.pathname.replace(/\/+$/, '');
const Page = path === '/admin' ? AdminPanel : path === '/tv' ? PresenterScreen : App;
createRoot(document.getElementById('root')!).render(<Page />);

// Installable app (PWA): register the service worker in production builds only.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* not critical */ });
  });
}
