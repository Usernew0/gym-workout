/**
 * The rows a muscle set-count chart draws.
 *
 * The muscle comes from the catalogue, never from a sheet column: "muscle group" is already
 * used by the sheet parser as another name for the Day column, so reading a muscle out of a
 * sheet would chart the days. Every row here is a muscle the catalogue attributed sets to.
 *
 * Counts are completed sets, not muscle activation. A screen that draws these says so.
 */
import type { Lang } from './i18n.js';
import type { MuscleFocusSummary } from './exerciseCatalog/aggregate.js';

export interface MuscleChartRow {
  id: string;
  label: string;
  /** Completed sets attributed to the muscle inside the window. */
  sets: number;
  /** Share of the window's attributed sets, 0..1. */
  share: number;
}

/**
 * The muscles with work in the window, heaviest first, at most `top` of them.
 *
 * A muscle with no sets is left out rather than drawn as a zero bar: an empty bar looks
 * like a measurement of nothing, and the screen already has an empty state for a window
 * with no sets at all.
 */
export function buildMuscleChartRows(
  summary: MuscleFocusSummary | null | undefined,
  lang: Lang,
  top = 8,
): MuscleChartRow[] {
  const rows = (summary?.muscles || [])
    .map((row) => ({
      id: row.muscle as string,
      label: (row.label && (row.label[lang] || row.label.en)) || row.muscle,
      sets: row.direct + row.assisted,
      share: row.share,
    }))
    .filter((row) => row.sets > 0);
  return rows
    .sort((a, b) => b.sets - a.sets || a.id.localeCompare(b.id))
    .slice(0, Math.max(1, top));
}

/** True when there is nothing to draw, so the chart shows its empty state instead. */
export const muscleChartIsEmpty = (rows: MuscleChartRow[]): boolean => rows.length === 0;

/** How many sets in the window could not be attributed to a muscle, and why. */
export function unattributedSets(summary: MuscleFocusSummary | null | undefined): number {
  return (summary?.unmapped || []).reduce((total, row) => total + row.sets, 0);
}
