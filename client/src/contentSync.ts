// Keeps the page's game content in step with what the owner saved in the admin panel, one section
// at a time: the game's bundle holds no content. A phone loads «meta» (the avatars) when it opens,
// and the section its room plays (its things, properties and questions) as soon as it is in the
// room's lobby: /api/content/<section>?v=<version>, cached by the browser for that exact version.
import { useEffect, useState } from 'react';
import { contentVersion, loadedSectionVersion, setSectionContent } from '../../src/shared/content';
import type { SectionBundle } from '../../src/shared/contentParts';

const listeners = new Set<(v: number) => void>();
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
  const p = fetch(url, { cache: serverVersion !== undefined ? 'default' : 'no-store' })
    .then((r) => (r.ok ? (r.json() as Promise<SectionBundle>) : null))
    .then((b) => {
      if (b && Array.isArray(b.items) && loadedSectionVersion(section) !== b.version) {
        setSectionContent(b);
        tick++;
        listeners.forEach((fn) => fn(tick));
      }
    })
    .catch(() => { /* offline: keep what we have */ })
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
