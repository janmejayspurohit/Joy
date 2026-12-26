import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  server: { host: '127.0.0.1', port: 4778, strictPort: true },
  build: {
    // The page's security policy refuses fonts and images embedded as data.
    assetsInlineLimit: 0,
    outDir: resolve(import.meta.dirname, '../dist/app/web'),
    emptyOutDir: true,
  },
});
