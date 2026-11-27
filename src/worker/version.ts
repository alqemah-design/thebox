// The deployed app version, read from version.json in the static assets (written at build time).
import type { Env } from './env';

export interface AppVersion {
  version: string;
  commit: string;
  builtAt: string;
}

let cached: AppVersion | null = null;

export async function appVersion(env: Env): Promise<AppVersion> {
  if (cached) return cached;
  try {
    const res = await env.ASSETS.fetch('https://assets.local/version.json');
    if (res.ok) cached = await res.json<AppVersion>();
  } catch {
    /* not built with a version file */
  }
  return cached ?? { version: 'dev', commit: '', builtAt: '' };
}
