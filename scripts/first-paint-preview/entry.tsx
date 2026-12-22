/**
 * Finding 10, rendered: the cached copy, then the server's answer.
 *
 * The real component, with the cache state as an input. The page starts in the state the audit
 * saw - a saved copy that is one write behind - and a press hands it the server's answer, which
 * is exactly what Firestore's second snapshot does. No member data is involved.
 */
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { LangProvider } from '../../src/lib/lang';
import { LANG_STORAGE_KEY } from '../../src/lib/i18n';
import CachedCountsNote from '../../src/components/gym/CachedCountsNote';

if (location.hash.toLowerCase().includes('ar')) localStorage.setItem(LANG_STORAGE_KEY, 'ar');

function App() {
  /* The audit's own case: the saved copy says 6 done, the server says 5. */
  const [fromCache, setFromCache] = useState(true);
  const [done, setDone] = useState(6);
  return (
    <LangProvider>
      <div className="min-h-screen bg-neutral-950 text-neutral-100 p-6" dir="rtl">
        <h1 className="text-sm font-bold text-white">أول رسم بعد الدخول: النسخة المحفوظة، وبعدها رد السيرفر</h1>
        <p className="text-[11px] text-neutral-500">المكوّن الحقيقي، والحالة بتتغيّر زي ما Firestore بتعمل بالظبط.</p>
        <div className="mt-6 rounded-2xl border border-white/10 bg-neutral-900/60 p-4 max-w-xl">
          <div className="text-[11px] text-neutral-400 mb-1">الأسبوع 5 · TORSO A</div>
          <div className="text-lg font-black text-white">TORSO A</div>
          <div className="flex items-center gap-1 text-[11px] text-neutral-300 mt-1" data-testid="hero-meta">
            <span data-testid="hero-count">{`${done} المُنجز`}</span>
            <CachedCountsNote fromCache={fromCache} />
          </div>
          <button
            type="button"
            data-testid="server-answer"
            onClick={() => { setFromCache(false); setDone(5); }}
            className="mt-4 rounded-xl bg-emerald-500/20 border border-emerald-500/40 px-3 py-1.5 text-[11px] font-bold text-emerald-200"
          >
            وصل رد السيرفر
          </button>
        </div>
      </div>
    </LangProvider>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
