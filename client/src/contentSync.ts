// Keeps the page's game content in step with what the owner saved in the admin panel, one section
// at a time: the game's bundle holds no content. A phone loads «meta» (the avatars) when it opens,
// and the section its room plays (its things, properties and questions) as soon as it is in the
// room's lobby: /api/content/<section>?v=<version>, cached by the browser for that exact version.
import { useEffect, useState } from 'react';
import { contentVersion, loadedSectionVersion, setSectionContent } from '../../src/shared/content';
import type { SectionBundle } from '../../src/shared/contentParts';
import { apiUrl } from './platform';

const listeners = new Set<(v: number) => void>();
/** Failed downloads are tried again (2 s, 4 s, 8 s… up to 30 s): a phone that lost the network for a
 * moment would otherwise be left without the things to search while hiding. */
const failures = new Map<string, number>();
const loading = new Map<string, Promise<void>>();
let tick = 0;

/** Sections that come from the content (free play has no things of its own). */
const hasContent = (section: string) => section !== 'free';

/** Load a section if this page does not have the version the room plays (or any, when unknown). */
export function syncSection(section: string, serverVersion?: number): Promise<void> {
  if (!hasContent(section)) section = 'meta';
  const have = loadedSectionVersion(section);
  if (have !== undefined && (serverVersion === undefined || have === serverVersion)) return Promise.resolve();
  const key = `${section}@${serverVersion ?? ''}`;
  const running = loading.get(key);
  if (running) return running;
  const url = `/api/content/${section}${serverVersion !== undefined ? `?v=${serverVersion}` : ''}`;
  const p = fetch(apiUrl(url), { cache: serverVersion !== undefined ? 'default' : 'no-store' })
    .then((r) => {
      if (r.status === 404) return null; // no such section: nothing to try again
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json() as Promise<SectionBundle>;
    })
    .then((b) => {
      failures.delete(key);
      // Never go back to an older version (a late answer to an earlier request, or a retry).
      if (b && Array.isArray(b.items) && b.version > (loadedSectionVersion(section) ?? -1)) {
        setSectionContent(b);
        tick++;
        listeners.forEach((fn) => fn(tick));
      }
    })
    .catch(() => {
      // Offline or a server error: keep what we have, and try again a little later.
      const n = (failures.get(key) ?? 0) + 1;
      failures.set(key, n);
      setTimeout(() => {
        if (failures.get(key) === n) syncSection(section, serverVersion);
      }, Math.min(30_000, 1000 * 2 ** n));
    })
    .finally(() => loading.delete(key));
  loading.set(key, p);
  return p;
}

/** True once this page has a section's things and questions. */
export const sectionLoaded = (section: string) => !hasContent(section) || loadedSectionVersion(section) !== undefined;

let lastServerVersion: number | undefined;
/** The owner saved new content (the app's config says so): load the newer avatars. */
export function syncContent(serverVersion: number) {
  if (lastServerVersion !== undefined && lastServerVersion !== serverVersion && serverVersion !== contentVersion()) {
    loading.clear();
    syncSection('meta', serverVersion === 0 ? 0 : undefined);
  }
  lastServerVersion = serverVersion;
}

/** Re-render when content arrives; returns a counter that changes with it. */
export function useContentVersion(): number {
  const [v, setV] = useState(tick);
  useEffect(() => {
    listeners.add(setV);
    return () => { listeners.delete(setV); };
  }, []);
  return v;
}
