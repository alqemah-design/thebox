// Visitor count for the owner's statistics: each browser reports its first visit of the day once.
// Nothing personal is sent and no cookie is set: the browser only remembers the last day it counted.
import { apiUrl } from './platform';

const KEY = 'alsundooq:visit-day';

export function countVisit() {
  try {
    // Days in Riyadh time, as on the server.
    const today = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const last = localStorage.getItem(KEY);
    if (last === today) return;
    localStorage.setItem(KEY, today);
    // Re-read: storage that does not keep values (some private modes) would count every page load.
    if (localStorage.getItem(KEY) !== today) return;
    fetch(apiUrl('/api/visit'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ first: !last }),
      keepalive: true,
    }).catch(() => { /* not important */ });
  } catch {
    /* storage blocked: not counted */
  }
}
