/**
 * The catalogue as the member's screen should see it.
 *
 * The built-in entries ship with the build, but the admin's decisions do not: an alias
 * (`exerciseAliases`) and an entry created for a name the catalogue did not have
 * (`exerciseCatalogue`) are written to Firestore. Until now only the admin's mapping screen
 * read them, so a member's own screen resolved names against the built-in list alone and kept
 * saying the exercise was not in the catalogue after the admin had decided it was.
 *
 * This loads both once, merges them over the built-in catalogue, and shares the result, so the
 * member's cards, body map and reference all agree with the admin's decisions.
 *
 * A failed read is not an error the member should see: it falls back to the built-in catalogue,
 * which is exactly what the screen showed before any decision existed. Nothing renders an empty
 * map because a collection could not be read.
 */
import { useEffect, useState } from 'react';
import { mergeMemberCatalogue } from './memberMerge';
import { loadAliases, loadCreatedEntries } from './aliasStore';
import type { CatalogIndex } from './types';

const seedIndex: CatalogIndex = mergeMemberCatalogue();
let cached: CatalogIndex | null = null;
let inFlight: Promise<CatalogIndex> | null = null;

export function loadMemberIndex(): Promise<CatalogIndex> {
  if (cached) return Promise.resolve(cached);
  if (inFlight) return inFlight;
  inFlight = Promise.all([loadCreatedEntries(), loadAliases()])
    .then(([created, aliases]) => {
      const next = mergeMemberCatalogue(created, aliases);
      cached = next;
      return next;
    })
    .catch(() => seedIndex)
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

/** The merged index, starting from the built-in one so the first paint is never empty. */
export function useMemberCatalogIndex(): CatalogIndex {
  const [index, setIndex] = useState<CatalogIndex>(cached || seedIndex);
  useEffect(() => {
    let alive = true;
    loadMemberIndex().then((next) => {
      if (alive) setIndex(next);
    });
    return () => {
      alive = false;
    };
  }, []);
  return index;
}

/** The fixtures use this to reset the shared cache between cases. */
export function resetMemberIndexCache(): void {
  cached = null;
  inFlight = null;
}
