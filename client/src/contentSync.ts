// Keeps the page's game content (items, questions, avatars) in step with what the owner saved
// in the admin panel. The built-in content is used until the server's copy arrives.
import { useEffect, useState } from 'react';
import { contentVersion, setContent, type ContentPack } from '../../src/shared/content';

const listeners = new Set<(v: number) => void>();
let loading: Promise<void> | null = null;

/** Fetch the server's content if it differs from what this page has (or unconditionally). */
export function syncContent(serverVersion?: number): Promise<void> {
  if (serverVersion !== undefined && serverVersion === contentVersion()) return Promise.resolve();
  loading ??= fetch('/api/content', { cache: 'no-cache' })
    .then((r) => (r.ok ? (r.json() as Promise<ContentPack>) : null))
    .then((pack) => {
      if (pack && Array.isArray(pack.items) && pack.version !== contentVersion()) {
        setContent(pack);
        listeners.forEach((fn) => fn(pack.version));
      }
    })
    .catch(() => { /* offline: keep what we have */ })
    .finally(() => { loading = null; });
  return loading;
}

/** Re-render when the content changes; returns the content version. */
export function useContentVersion(): number {
  const [v, setV] = useState(contentVersion());
  useEffect(() => {
    listeners.add(setV);
    return () => { listeners.delete(setV); };
  }, []);
  return v;
}
