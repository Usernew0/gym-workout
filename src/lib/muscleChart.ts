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
import { phraseForCount } from './counts';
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

/**
 * The number beside a bar, written the way the language writes a count.
 *
 * The same helper the lines under the bars use, so a bar reading two sets and a line reading two
 * sets cannot disagree: one, the dual, three to ten and eleven and above all take their own form.
 */
export const chartValueLabel = (lang: Lang, sets: number): string => phraseForCount(lang, 'set', sets);

/** True when there is nothing to draw, so the chart shows its empty state instead. */
export const muscleChartIsEmpty = (rows: MuscleChartRow[]): boolean => rows.length === 0;

/** How many sets in the window could not be attributed to a muscle, and why. */
export function unattributedSets(summary: MuscleFocusSummary | null | undefined): number {
  return (summary?.unmapped || []).reduce((total, row) => total + row.sets, 0);
}

// ------------------------------------------------------------------ what the numbers are made of

/** A count the chart has to state beside the bars, with the sets it is about. */
export type ChartFactKey =
  | 'counted'
  | 'warmupLeftOut'
  | 'undated'
  | 'noTrainingDate'
  | 'outsideWindow'
  | 'datedByPerformed'
  | 'datedBySession'
  | 'datedByPlanWeek'
  | 'lateLogged';

export interface ChartFact {
  key: ChartFactKey;
  sets: number;
}

/** A statement that has to stay next to the numbers, and is shown only when it is true. */
export type ChartCaveatKey =
  | 'assistingIsAttribution'
  | 'editTimeIsNotWorkoutTime'
  | 'headlineIsSessionDatedOnly'
  | 'sessionLinkIsAnAssociation'
  | 'lateLogsAreEstimates'
  | 'editTimeBoundedByNextWeek';

export interface ChartEvidence {
  /** What the bars were counted from, in the order a member reads them. */
  facts: ChartFact[];
  /** Why the counts are what they are. Each one is true for this summary or it is absent. */
  caveats: ChartCaveatKey[];
}

/**
 * The evidence under the bars.
 *
 * These counters describe how the sets were dated, not what counts as work: the chart's rows
 * are the same either way. Everything here comes from the summary the aggregation produced;
 * nothing is re-derived, and a zero is never printed, so a clean window carries no lines.
 */
export function chartEvidence(summary: MuscleFocusSummary | null | undefined): ChartEvidence {
  if (!summary) return { facts: [], caveats: [] };
  const { totals, dateLink, inputs } = summary;
  const facts: ChartFact[] = [];
  const push = (key: ChartFactKey, sets: number) => { if (sets > 0) facts.push({ key, sets }); };

  push('counted', totals.workingSets);
  push('warmupLeftOut', totals.warmupSets);
  push('undated', totals.undatedSets);
  push('noTrainingDate', totals.editDatedSets);
  push('outsideWindow', totals.outsideWindowSets);
  // The split is over the sets that were counted, not over every link the aggregation found:
  // a late log is linked to its session too, and it is not in the count, so it is named on its
  // own line below instead of being added to the session total.
  push('datedByPerformed', totals.datedByPerformedSets);
  push('datedBySession', totals.datedBySessionSets);
  // Sets dated from the plan week they sit in are neither: saying "dated by a session" about
  // them claimed an association the aggregation never found.
  push('datedByPlanWeek', totals.datedByEditSets);
  push('lateLogged', dateLink.lateLogged);

  const caveats: ChartCaveatKey[] = [];
  // Only when a share was actually credited to an assisting muscle: the default weight alone
  // would put this line on every window, including one where nothing was shared.
  if (inputs.secondaryWeight > 0 && summary.muscles.some((row) => row.assisted > 0)) {
    caveats.push('assistingIsAttribution');
  }
  if (totals.editDatedSets > 0) {
    caveats.push('editTimeIsNotWorkoutTime');
    caveats.push('headlineIsSessionDatedOnly');
  }
  if (dateLink.linkedBySession > 0) caveats.push('sessionLinkIsAnAssociation');
  if (dateLink.lateLogged > 0) caveats.push('lateLogsAreEstimates');
  if (totals.clampedSets > 0) caveats.push('editTimeBoundedByNextWeek');
  // `unmapped` is named by the line above the caveats, with its own count, so it is not repeated.

  return { facts, caveats };
}

/** One line of the "not on the map" list: a name, its sets, and why it is not there. */
export interface UnmappedLine {
  name: string;
  sets: number;
  reason: 'not-in-catalogue' | 'pending-review' | 'retired';
}

/**
 * The exercises the map could not place, by the name the member typed.
 *
 * A count alone leaves a member asking which exercise it was; naming them answers that without
 * pretending the catalogue knows them. Heaviest first, capped, with the number left over reported so
 * the list never implies it is complete when it is not.
 */
export function unmappedLines(
  summary: MuscleFocusSummary | null | undefined,
  top = 4,
): { lines: UnmappedLine[]; more: number } {
  const rows = [...(summary?.unmapped || [])]
    .filter((row) => row.sets > 0)
    .sort((a, b) => b.sets - a.sets || a.name.localeCompare(b.name));
  return {
    lines: rows.slice(0, Math.max(1, top)).map((row) => ({ name: row.name, sets: row.sets, reason: row.reason })),
    more: Math.max(0, rows.length - Math.max(1, top)),
  };
}

/**
 * How much a window's numbers can carry, in the words the member gets.
 *
 * The aggregation already works this out and writes down why; nothing showed it. The level alone is a
 * verdict without a reason, so the reasons travel with it, capped so the line stays readable. A window
 * with nothing in it has no confidence to report and says nothing.
 */
export type ConfidenceLevel = 'high' | 'medium' | 'low' | 'none';

export interface ChartConfidence {
  level: ConfidenceLevel;
  /** Why, in the aggregation's own slugs, most important first. */
  reasons: string[];
}

export function chartConfidence(summary: MuscleFocusSummary | null | undefined): ChartConfidence | null {
  if (!summary) return null;
  if (summary.totals.workingSets === 0) return null;
  const level = summary.coverage.confidence;
  const reasons = (summary.coverage.reasons || []).slice(0, 2);
  return { level, reasons };
}
