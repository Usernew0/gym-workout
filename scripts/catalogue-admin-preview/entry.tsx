/**
 * Visual proof harness for the catalogue admin.
 *
 * Renders the real component against the real seed rows and an in-memory store, so a
 * screenshot shows exactly what an admin sees on a fresh install: 7 checked videos, 33
 * exercises without one, nothing approved. Not part of the app bundle: nothing imports it.
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { LangProvider } from '../../src/lib/lang';
import { LANG_STORAGE_KEY } from '../../src/lib/i18n';
import { SEED_CATALOG } from '../../src/lib/exerciseCatalog/catalog.seed';
import { apiRepository, memoryRepository } from '../../src/lib/exerciseCatalog/library/repository';
import { SEED_VIDEO_ROWS } from '../../src/lib/exerciseCatalog/library/videos';
import CatalogueAdmin from '../../src/components/admin/catalogue/CatalogueAdmin';

/** Load with #ar to render the same screen in Arabic with RTL. */
if (location.hash.toLowerCase().includes('ar')) localStorage.setItem(LANG_STORAGE_KEY, 'ar');

const NOW = '2026-12-13T22:10:00.000Z';
const repository = memoryRepository();

/**
 * The shape the admin API actually answers with: each video nested under its exercise and
 * without an exercise id inside it. This is the payload that made the header claim 42 videos
 * while every row said none, so the harness renders the screen from it, not from a convenient
 * memory store.
 */
const nestedAnswer = () => {
  const byExercise = new Map<string, (typeof SEED_VIDEO_ROWS)[number]>();
  for (const row of SEED_VIDEO_ROWS) byExercise.set(row.exerciseId, row);
  return {
    success: true,
    total: SEED_CATALOG.length,
    cursor: null,
    exercises: SEED_CATALOG.map((exercise) => {
      const row = byExercise.get(exercise.id);
      return {
        id: exercise.id,
        name: exercise.name,
        muscle: exercise.primary.muscle,
        region: exercise.primary.region,
        angle: exercise.angle,
        pattern: exercise.pattern,
        equipment: exercise.equipment,
        primaryForMuscle: true,
        status: exercise.review.status,
        reviewedBy: exercise.review.reviewedBy ?? null,
        checkedAt: exercise.review.reviewedAt ?? null,
        video: row
          ? { key: row.key, url: row.url, title: row.title, channel: row.channel, status: row.status, reviewedBy: row.reviewedBy, checkedAt: row.checkedAt }
          : null,
      };
    }),
  };
};
const apiShapeRepository = apiRepository('http://harness.local/api/catalogue/admin', (async () =>
  new Response(JSON.stringify(nestedAnswer()), { status: 200, headers: { 'Content-Type': 'application/json' } })) as unknown as typeof fetch);

function App() {
  return (
    <LangProvider>
      <div className="min-h-screen bg-neutral-950 text-neutral-100 p-3 sm:p-6 max-w-[1100px] mx-auto">
        <h1 className="text-sm font-bold text-white">Catalogue admin · fixture states</h1>
        <p className="text-[11px] text-neutral-500">
          Real component, seed data, in-memory store. Signed in as ebrahim. No member data.
        </p>
        <CatalogueAdmin exercises={SEED_CATALOG} repository={repository} admin="ebrahim" now={() => NOW} />
        <div className="mt-8 pt-6 border-t border-white/10">
          <h2 className="text-sm font-bold text-white">The same screen, from the admin API's own nested shape</h2>
          <p className="text-[11px] text-neutral-500">
            This is the payload that made the header say 42 with a video while every row said none.
          </p>
          <CatalogueAdmin exercises={SEED_CATALOG} repository={apiShapeRepository} admin="ebrahim" now={() => NOW} />
        </div>
      </div>
    </LangProvider>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
