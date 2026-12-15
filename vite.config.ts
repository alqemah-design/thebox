import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { existsSync, readFileSync } from 'node:fs';
import { siteStats } from './src/shared/siteStats';

// The version written by scripts/gen-version.mjs (falls back to "dev" when it was not generated).
const versionFile = new URL('./client/public/version.json', import.meta.url);
const APP_VERSION = existsSync(versionFile) ? JSON.parse(readFileSync(versionFile, 'utf8')).version : 'dev';
// The release number people see in the footer: "version" in package.json (raise it with each release).
const APP_RELEASE: string = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;

export default defineConfig({
  root: 'client',
  plugins: [react()],
  // The public pages' numbers, counted from content/ at build time (src/shared/siteStats.ts).
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION), __APP_RELEASE__: JSON.stringify(APP_RELEASE), __SITE_STATS__: JSON.stringify(siteStats()) },
  build: { outDir: '../dist', emptyOutDir: true },
  server: {
    port: 5173,
    host: true,
    // `npm run dev:client` (hot reload) talks to `wrangler dev` on port 8787.
    proxy: {
      '/ws': { target: 'ws://localhost:8787', ws: true },
      '/api': 'http://localhost:8787',
      '/pay': 'http://localhost:8787',
      '/health': 'http://localhost:8787',
    },
  },
});
