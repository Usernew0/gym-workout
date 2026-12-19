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
  return withAliases(buildCatalog([...(SEED_CATALOG as never[]), ...created]), aliases);
}
