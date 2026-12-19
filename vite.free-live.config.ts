/**
 * Dev-only config for the screenshot harness (member shell) and the package panel
 * proof (admin screen). It swaps the data services for stubs so the screens render
 * without a live backend. Never used by the production build.
 */
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

// Everything is stubbed except Firestore itself, so a save in the browser reaches a real
// database (the emulator) instead of the in-memory mock.
const MOCKED = new Set([
  'gymService', 'syncService', 'authClient', 'telegramService',
  'workoutPdfExport', 'workoutExcelExport',
  'firebaseService', 'supabaseService', 'supabase',
  'entitlementsClient',
  'aliasStore',
]);
const mockDir = path.resolve(__dirname, 'scripts/theme-preview/mocks');

export default defineConfig({
  plugins: [
    {
      name: 'theme-preview-mocks',
      enforce: 'pre',
      resolveId(source: string) {
        const base = source.replace(/\.js$/, '').split('/').pop() || '';
        if (MOCKED.has(base) && !source.includes('/theme-preview/')) {
          return path.join(mockDir, `${base}.ts`);
        }
        return null;
      },
    },
    react(),
    tailwindcss(),
  ],
  build: {
    outDir: 'dist-free-live',
    rollupOptions: {
      input: {
        theme: path.resolve(__dirname, 'scripts/theme-preview/index.html'),
        packages: path.resolve(__dirname, 'scripts/entitlements-preview/index.html'),
        mapping: path.resolve(__dirname, 'scripts/mapping-preview/index.html'),
        security: path.resolve(__dirname, 'scripts/security-preview/index.html'),
      },
    },
  },
  server: { port: 5199, strictPort: true, host: '127.0.0.1' },
});
