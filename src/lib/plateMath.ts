/**
 * Plate loading and warm-up ramps.
 *
 * Both are arithmetic on the member's own numbers, so they live here with no React, no
 * Firebase and no server: the browser can compute them, and a proof can check them.
 *
 * Two rules keep the answers honest.
 *
 * 1. A weight that cannot be made from the plates on hand is reported as the closest weight
 *    that can, with the gap named. The screen never shows a target the member cannot load.
 * 2. A warm-up ramp is rounded to weights that can actually be loaded, and each step says
 *    what it was rounded from, so 82.5% of 92.5 kg does not silently become a tidy number.
 *
 * The plate list is the member's own until the admin inventory exists: a default set is
 * assumed only when nothing is stored, and the answer says which list was used.
 */
import type { WeightUnit } from '../types.js';

export interface PlateSet {
  /** The bar's own weight, in the same unit as the plates. */
  barKg: number;
  /** Plates available, heaviest first is not required; each may repeat. */
  plates: number[];
  unit: WeightUnit;
}

/** A common gym set, used only when the member has stored nothing. */
export const DEFAULT_PLATE_SET: PlateSet = {
  barKg: 20,
  plates: [25, 20, 15, 10, 5, 2.5, 1.25],
  unit: 'kg',
};

export const DEFAULT_LB_PLATE_SET: PlateSet = {
  barKg: 45,
  plates: [45, 35, 25, 10, 5, 2.5],
  unit: 'lbs',
};

/**
 * Does the plate calculator apply to this exercise at all?
 *
 * Only a barbell is loaded with plates on a bar. A dumbbell, a machine, a cable stack or a
 * bodyweight movement is not, so the calculator shows nothing for them rather than a
 * breakdown that describes different equipment. The answer comes from the catalogue's own
 * equipment field, never from the exercise's name.
 */
export const showsPlateCalculator = (equipment?: string): boolean => equipment === 'barbell';

/**
 * Which weight the plate panel is describing, and where that number came from.
 *
 * The weight that matters is the one about to be loaded, so a set the member is filling in
 * wins over history. Only when no row is being edited does the panel fall back to the
 * heaviest set already logged this week, then to last week's best, and with no history at
 * all it reports nothing and the panel stays away.
 */
export type PlateWeightSource = 'editing' | 'thisWeek' | 'lastWeek';

export interface PlateWeightPick {
  kg: number;
  source: PlateWeightSource;
}

interface WeightRow {
  weight?: string;
  unit?: WeightUnit;
}

const LB_PER_KG = 2.2046226218;

/** A logged row's weight in the plate set's unit: the row's own unit wins, converted if needed. */
const rowKg = (row: WeightRow | undefined, unit: WeightUnit): number => {
  if (!row) return 0;
  const value = parseFloat((row.weight || '').replace(',', '.'));
  if (!Number.isFinite(value)) return 0;
  const rowUnit: WeightUnit = row.unit || unit;
  if (rowUnit === unit) return value;
  return rowUnit === 'lbs' ? value / LB_PER_KG : value * LB_PER_KG;
};

const heaviest = (rows: WeightRow[] | undefined, unit: WeightUnit): number =>
  (rows || []).reduce((max, row) => Math.max(max, rowKg(row, unit)), 0);

export function pickPlateWeight(
  thisWeek: WeightRow[] | undefined,
  lastWeek: WeightRow[] | undefined,
  unit: WeightUnit,
  editingIndex?: number | null,
): PlateWeightPick | null {
  if (editingIndex !== undefined && editingIndex !== null) {
    const editingKg = rowKg(thisWeek?.[editingIndex], unit);
    if (editingKg > 0) return { kg: editingKg, source: 'editing' };
  }
  const thisWeekKg = heaviest(thisWeek, unit);
  if (thisWeekKg > 0) return { kg: thisWeekKg, source: 'thisWeek' };
  const lastWeekKg = heaviest(lastWeek, unit);
  if (lastWeekKg > 0) return { kg: lastWeekKg, source: 'lastWeek' };
  return null;
}

export interface PlateLoad {
  /** Plates for one side, heaviest first. */
  perSide: number[];
  /** The weight the bar will actually hold. */
  loadedKg: number;
  /** How far the request was from what can be loaded, 0 when it matches exactly. */
  gapKg: number;
  /** True when the request could be loaded exactly. */
  exact: boolean;
}

const EPS = 0.001;
const round = (value: number): number => Math.round(value * 1000) / 1000;

/**
 * The closest loadable weight at or below the request, and the plates that make it.
 *
 * Below the bar, nothing can be loaded: the answer is the bare bar and the gap says so.
 */
export function loadPlates(targetKg: number, set: PlateSet = DEFAULT_PLATE_SET): PlateLoad {
  const bar = set.barKg > 0 ? set.barKg : 0;
  const request = Number.isFinite(targetKg) ? targetKg : 0;
  if (request <= bar) {
    return { perSide: [], loadedKg: bar, gapKg: round(Math.max(0, request - bar)), exact: Math.abs(request - bar) < EPS };
  }
  const perSideTarget = (request - bar) / 2;
  const plates = [...set.plates].filter((plate) => plate > 0).sort((a, b) => b - a);

  const chosen: number[] = [];
  let remaining = perSideTarget;
  for (const plate of plates) {
    while (remaining + EPS >= plate) {
      chosen.push(plate);
      remaining = round(remaining - plate);
    }
  }

  const loadedKg = round(bar + chosen.reduce((sum, plate) => sum + plate, 0) * 2);
  return { perSide: chosen, loadedKg, gapKg: round(Math.max(0, request - loadedKg)), exact: Math.abs(request - loadedKg) < EPS };
}

/**
 * A weight as it should read: the number, then the unit, always in that order and never
 * separated. Arabic renders right to left, so a bare "50.5 kg" inside an Arabic sentence
 * can put the unit before the number; every surface wraps this phrase in its own bidi
 * island so the pair travels together.
 */
export const formatPlateWeight = (kg: number, unit: WeightUnit): string =>
  `${Math.round(kg * 100) / 100} ${unit}`;

/** Fill a localized template with one weight phrase, kept whole. */
export const fillWeight = (template: string, kg: number, unit: WeightUnit): string =>
  (template || '').replace('{weight}', formatPlateWeight(kg, unit));

export interface WarmupStep {
  /** Share of the working weight this step is for. */
  percent: number;
  /** The working weight it was calculated from. */
  fromKg: number;
  /** What the arithmetic gave, before the plates had their say. */
  idealKg: number;
  /** What can actually be loaded, and what the step says to put on the bar. */
  kg: number;
  /** The gap between the ideal and the loadable weight, 0 when they match. */
  roundedKg: number;
  plates: number[];
}

/** A short ramp to the working weight: empty bar, then these shares of it. */
export const DEFAULT_RAMP_PERCENTS = [50, 70, 85];

/**
 * The ramp to a working weight, in order, each step loadable with the plates on hand.
 *
 * A step that would be the working weight itself is dropped: a warm-up that equals the work
 * set is not a warm-up. Steps that cannot beat the bar are dropped for the same reason.
 */
export function warmupRamp(
  workingKg: number,
  set: PlateSet = DEFAULT_PLATE_SET,
  percents: number[] = DEFAULT_RAMP_PERCENTS,
): WarmupStep[] {
  const working = Number.isFinite(workingKg) ? workingKg : 0;
  const steps: WarmupStep[] = [];
  let previous = set.barKg > 0 ? set.barKg : 0;

  for (const percent of [...percents].sort((a, b) => a - b)) {
    if (percent <= 0 || percent >= 100) continue;
    const ideal = round((working * percent) / 100);
    if (ideal <= previous + EPS) continue;
    const load = loadPlates(ideal, set);
    if (load.loadedKg <= previous + EPS) continue;
    steps.push({
      percent,
      fromKg: working,
      idealKg: ideal,
      kg: load.loadedKg,
      roundedKg: round(ideal - load.loadedKg),
      plates: load.perSide,
    });
    previous = load.loadedKg;
  }
  return steps;
}
