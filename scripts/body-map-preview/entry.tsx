/**
 * Visual proof harness for BodyMap muscle outlines: every muscle coloured and
 * selected on its own, plus one combined map whose regions are clickable.
 * Fixture data only; nothing imports this file in the app bundle.
 */
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { LangProvider } from '../../src/lib/lang';
import BodyMap from '../../src/components/gym/anatomy/BodyMap';
import { MUSCLES } from '../../src/lib/exerciseCatalog/taxonomy';
import type { MuscleId } from '../../src/lib/exerciseCatalog/taxonomy';
import type { MuscleFocusSummary } from '../../src/lib/exerciseCatalog/aggregate';

const summary = (
  direct: Partial<Record<MuscleId, number>>,
  assisted: Partial<Record<MuscleId, number>> = {},
): MuscleFocusSummary => ({
  windowDays: 30,
  muscles: MUSCLES.map((m) => ({
    muscle: m.id, labelKey: m.labelKey, label: m.label, bodyView: m.bodyView,
    direct: direct[m.id] ?? 0, assisted: assisted[m.id] ?? 0,
    estimated: (direct[m.id] ?? 0) + (assisted[m.id] ?? 0) * 0.5,
    share: 0, previousEstimated: 0, changeSets: 0,
  })),
} as unknown as MuscleFocusSummary);

// Realistic split: big movers trained directly; shoulders/arms/traps/neck only
// credited as synergists working automatically with the angles.
const combined = summary(
  { chest: 20, back: 18, core: 12, glutes: 14, quads: 20, hamstrings: 16, calves: 10 },
  { shoulders: 16, biceps: 12, triceps: 12, forearms: 10, traps: 10, adductors: 8, neck: 6 },
);

function App() {
  const [selected, setSelected] = useState<MuscleId | null>('chest');
  const [clickResults, setClickResults] = useState<string[]>([]);
  // #clicktest: click every muscle region on the combined map in turn and
  // record the selection after each, so a headless dump can verify all 14.
  useEffect(() => {
    if (!location.hash.includes('clicktest')) return;
    const timer = setTimeout(async () => {
      const groups = [...document.querySelectorAll('#combined-map path')]
        .filter((g) => g.querySelector(':scope > title'));
      const results: string[] = [];
      for (const g of groups) {
        const title = g.querySelector(':scope > title')?.textContent ?? '';
        g.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 80));
        results.push(`${title} -> ${document.getElementById('selected-muscle')?.textContent}`);
      }
      setClickResults(results);
    }, 600);
    return () => clearTimeout(timer);
  }, []);
  return (
    <LangProvider>
      <div className="min-h-screen bg-neutral-950 text-neutral-100 p-3 sm:p-6 max-w-[1100px] mx-auto">
        <h1 className="text-sm font-bold">BodyMap v4 · primary (strong, solid edge) vs synergist (pale, dashed edge)</h1>
        <p id="selected-muscle" className="text-xs text-neutral-400">selected: {selected ?? 'none'}</p>
        {clickResults.length > 0 && <pre id="click-results">{clickResults.join('\n')}</pre>}
        <div id="combined-map">
          <BodyMap summary={combined} lang="en" selected={selected} onSelect={setSelected}
            labels={{ front: 'Front', back: 'Back' }} wide />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-6">
          {MUSCLES.map((m) => (
            <section key={m.id} data-muscle={m.id}>
              <h2 className="text-xs font-bold mb-1">{m.label.en} · {m.label.ar}</h2>
              <BodyMap summary={summary({ [m.id]: 20 })} lang="en" selected={m.id}
                labels={{ front: 'Front', back: 'Back' }} legend={false} />
            </section>
          ))}
        </div>
      </div>
    </LangProvider>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
