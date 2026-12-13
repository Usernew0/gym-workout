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
import { memoryRepository } from '../../src/lib/exerciseCatalog/library/repository';
import CatalogueAdmin from '../../src/components/admin/catalogue/CatalogueAdmin';

/** Load with #ar to render the same screen in Arabic with RTL. */
if (location.hash.toLowerCase().includes('ar')) localStorage.setItem(LANG_STORAGE_KEY, 'ar');

const NOW = '2026-12-13T22:10:00.000Z';
const repository = memoryRepository();

function App() {
  return (
    <LangProvider>
      <div className="min-h-screen bg-neutral-950 text-neutral-100 p-3 sm:p-6 max-w-[1100px] mx-auto">
        <h1 className="text-sm font-bold text-white">Catalogue admin · fixture states</h1>
        <p className="text-[11px] text-neutral-500">
          Real component, seed data, in-memory store. Signed in as ebrahim. No member data.
        </p>
        <CatalogueAdmin exercises={SEED_CATALOG} repository={repository} admin="ebrahim" now={() => NOW} />
      </div>
    </LangProvider>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
