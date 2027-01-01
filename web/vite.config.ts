import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  server: { host: '127.0.0.1', port: 4778, strictPort: true },
  build: {
    // Every font and image stays a file of its own, read only when it is used.
    assetsInlineLimit: 0,
    // Joy reads its files from disk, so large ones cost nothing to download.
    chunkSizeWarningLimit: 1000,
    outDir: resolve(import.meta.dirname, '../dist/app/web'),
    emptyOutDir: true,
  },
});
