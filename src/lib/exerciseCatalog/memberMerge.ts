/**
 * The pure part of the member's catalogue: built-in entries, plus the admin's decisions.
 *
 * Kept separate from the loader so the merge can be exercised without a browser or a database.
 */
import { buildCatalog } from './catalog';
import { SEED_CATALOG } from './catalog.seed';
import { withAliases } from './aliases';
import type { CatalogExercise, CatalogIndex } from './types';
import type { ExerciseAlias } from './aliases';

export function mergeMemberCatalogue(
  created: CatalogExercise[] = [],
  aliases: ExerciseAlias[] = []
): CatalogIndex {
  if (created.length === 0 && aliases.length === 0) return buildCatalog(SEED_CATALOG as never);
  // An entry the admin wrote for a shipped entry's id is that entry, reviewed: it replaces the
  // shipped copy instead of being dropped as a duplicate id. Without this, reviewing a shipped
  // entry changed the admin's view and nothing on the member's screen.
  const byId = new Map<string, CatalogExercise>();
  for (const entry of SEED_CATALOG as never as CatalogExercise[]) byId.set(entry.id, entry);
  for (const entry of created) byId.set(entry.id, entry);
  return withAliases(buildCatalog([...byId.values()]), aliases);
}
