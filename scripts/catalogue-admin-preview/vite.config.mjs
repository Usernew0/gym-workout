// Visual-proof build only: renders tmp/catalogue-admin-preview with the app's own CSS pipeline.
// Root is the repo so Tailwind sees every source file the components use.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const here = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root: repo,
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: `${here}dist`,
    emptyOutDir: true,
    rollupOptions: { input: `${here}index.html` },
  },
});
