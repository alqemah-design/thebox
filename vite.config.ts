import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'client',
  plugins: [react()],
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
