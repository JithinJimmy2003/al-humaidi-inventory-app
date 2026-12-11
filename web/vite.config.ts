import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root,
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: true },
  server: {
    // `npm run dev:api` runs the Worker on 8787; the app calls it through this proxy.
    proxy: { '/api': 'http://localhost:8787', '/img': 'http://localhost:8787' },
  },
});
