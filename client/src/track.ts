// Counts for the owner's statistics (sharing the result picture, guests opening a room). Only the
// event's name is sent: nothing personal, no cookie. Never affects the game if it fails.
import { apiUrl } from './platform';

export type TrackEvent = 'share_opened' | 'share_done' | 'guest_seen' | 'guest_cta' | 'room_created_from';

export function track(name: TrackEvent, source?: string) {
  try {
    fetch(apiUrl('/api/event'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, ...(source ? { source } : {}) }),
      keepalive: true,
    }).catch(() => { /* not important */ });
  } catch {
    /* not important */
  }
}

const REF_KEY = 'alsundooq:ref';

/** Where this visit came from (?ref=share or ?ref=guest), kept for this tab until a room is made. */
export function readRef(): 'share' | 'guest' | null {
  try {
    const q = new URLSearchParams(location.search).get('ref');
    if (q === 'share' || q === 'guest') {
      sessionStorage.setItem(REF_KEY, q);
      return q;
    }
    const kept = sessionStorage.getItem(REF_KEY);
    return kept === 'share' || kept === 'guest' ? kept : null;
  } catch {
    return null;
  }
}

/** A room was created: count it with where the visit came from, once. */
export function roomCreated() {
  const ref = readRef();
  track('room_created_from', ref ?? 'direct');
  try { sessionStorage.removeItem(REF_KEY); } catch { /* ignore */ }
}
