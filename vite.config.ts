import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig(() => {
  return {
    // Lets the client tell a preview build from production, so a preview can
    // never be handed the production Firebase config by accident.
    define: {
      'import.meta.env.VITE_VERCEL_ENV': JSON.stringify(process.env.VERCEL_ENV || ''),
    },
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
      dedupe: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
    },
    optimizeDeps: {
      entries: [
        'index.html',
        'src/main.tsx',
        'src/App.tsx',
        'src/components/AdminPanel.tsx',
        'src/components/gym/GymApp.tsx',
        'src/lib/sheetParser.ts',
        'src/lib/workoutPdfExport.ts',
      ],
      holdUntilCrawlEnd: true,
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'motion/react',
        'lucide-react',
        'canvas-confetti',
        '@supabase/supabase-js',
        'firebase/app',
        'firebase/firestore',
        'firebase/storage',
        'browser-image-compression',
        'qrcode',
        'jspdf',
        'xlsx',
        'pdfjs-dist/legacy/build/pdf.mjs',
      ],
    },
    build: {
      target: 'es2020',
      // Preload hints stay on: with the vendor chunks split out below, the browser can
      // fetch them in parallel instead of discovering each import in sequence.
      modulePreload: { polyfill: false },
      rollupOptions: {
        output: {
          // One 1.4 MB entry chunk meant a member on a phone downloaded Firestore,
          // Supabase, jsPDF and xlsx before the login screen painted. Split the heavy
          // dependencies so the login screen only needs react + firebase, and the
          // document/export libraries are fetched the first time a feature asks for them.
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return;
            if (id.includes('/react-dom/') || id.includes('/react/') || id.includes('/scheduler/')) {
              return 'react-vendor';
            }
            return;
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});