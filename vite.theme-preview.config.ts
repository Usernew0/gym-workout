/**
 * Dev-only config for the theme screenshot harness (scripts/theme-preview).
 * It swaps the data services for stubs so the member screens render without a
 * live backend. Never used by the production build.
 */
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

const MOCKED = new Set([
  'gymService', 'syncService', 'authClient', 'telegramService',
  'workoutPdfExport', 'workoutExcelExport',
  'firebase', 'firebaseService', 'supabaseService', 'supabase',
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
    outDir: 'dist-preview',
    rollupOptions: { input: path.resolve(__dirname, 'scripts/theme-preview/index.html') },
  },
  server: { port: 5199, strictPort: true, host: '127.0.0.1' },
});
