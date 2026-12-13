/**
 * Personal records per exercise, built from the member's own logged sets.
 *
 * Two rules hold this file together.
 *
 * 1. A logged set reaches an exercise through the catalogue's alias map, never through
 *    string equality. A sheet that writes "DB Incline Press" and one that writes
 *    "Incline Dumbbell Press" are the same exercise when the catalogue says so, and a
 *    name the catalogue has never seen is reported as unmatched instead of being folded
 *    into the nearest name. A wrong personal record is worse than a blank one.
 *
 * 2. The 1RM figure is a calculation, not a measurement. It is Epley's formula
 *    (weight x (1 + reps / 30)), every surface that shows it says "estimated", and a set
 *    above EPLEY_MAX_REPS gets no figure at all: the formula drifts badly there, and a
 *    confident wrong number is worse than none.
 *
 * Nothing here reads React, Firebase or the DOM, so the server can compute the same
 * records for a bot reply.
 */
import { matchExercise } from './catalog.js';
import type { CatalogIndex } from './types.js';
import type { ExerciseLogEntry, SetLogEntry, SetType, WeightUnit, WorkoutPlan } from '../../types.js';

export const LBS_PER_KG = 2.2046226218;

/** The formula named wherever an estimated 1RM is shown. */
export const ONE_REP_MAX_FORMULA = 'Epley';
/** Epley: 1RM = w x (1 + reps / 30). Above this rep count the estimate is not offered. */
export const EPLEY_MAX_REPS = 12;

const toKg = (value: number, unit?: WeightUnit): number =>
  unit === 'lbs' ? value / LBS_PER_KG : value;

export const fromKg = (kg: number, unit?: WeightUnit): number =>
  unit === 'lbs' ? kg * LBS_PER_KG : kg;

const num = (value?: string): number => {
  const parsed = parseFloat(String(value ?? '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * THE place a set is decided to count toward records.
 *
 * A set counts when it was completed with a load and was not a warm-up. A drop set or a
 * set taken to failure counts: both are real work. Every comparison below runs through
 * this function rather than re-deriving "does this set count" on its own, so there is one
 * answer to that question in the whole app.
 */
export function qualifiesForRecords(candidate: { weight: number; reps: number; setType?: SetType }): boolean {
  if (candidate.setType === 'warmup') return false;
  return candidate.weight > 0 && candidate.reps > 0;
}

/** The estimate for one set, or null when the rep count is outside the formula's range. */
export function estimateOneRepMax(weightKg: number, reps: number): number | null {
  if (reps <= 0 || weightKg <= 0) return null;
  if (reps > EPLEY_MAX_REPS) return null;
  if (reps === 1) return weightKg;
  return weightKg * (1 + reps / 30);
}

export interface RecordSet {
  planId: string;
  exerciseId: string;
  weekKey: string;
  setNumber: number;
  /** Normalized for comparison. Display converts back to the member's unit. */
  weightKg: number;
  reps: number;
  /** The set exactly as it was logged, so the card can show the member's own numbers. */
  logged: { weight: string; unit: WeightUnit; reps: string };
  /** What kind of set it was; working when the row predates set types. */
  setType: SetType;
  /** The date the app can justify for this set's session, or null when it cannot. */
  at: number | null;
  estimatedKg: number | null;
}

export interface RecordSession {
  planId: string;
  weekKey: string;
  /** Null when no session or performance time dates this week's entry. */
  at: number | null;
  sets: number;
  topSet: RecordSet | null;
}

export interface ExerciseRecords {
  exerciseId: string;
  name: { en: string; ar: string };
  matchedVia: 'name' | 'alias';
  /** Heaviest weight ever logged for the exercise. */
  bestWeight: RecordSet | null;
  /** The set with the best estimated 1RM, which is the one worth showing. */
  bestSet: RecordSet | null;
  oneRepMax: { kg: number; set: RecordSet } | null;
  /** Sets too long to estimate, counted so a screen can say why there is no figure. */
  oneRepMaxSkipped: number;
  /** Newest first, at most five. */
  sessions: RecordSession[];
  sets: number;
}

export interface UnmatchedExercise {
  name: string;
  sets: number;
  /** Titles of the plans the sets came from, for the admin to find the sheet. */
  plans: string[];
}

export interface RecordBook {
  byExercise: Map<string, ExerciseRecords>;
  unmatched: UnmatchedExercise[];
}

export interface BuildRecordsOptions {
  /** Skip one week's entry, used when the entry being saved is compared with the past. */
  ignore?: { planId: string; weekKey: string; exerciseId: string };
}

const parseIso = (value?: string): number | null => {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
};

/**
 * The date one week's log entry can claim, with the same care the map takes: a set's own
 * performance time wins; otherwise the single session the plan recorded for that week and
 * day; otherwise nothing. Several sessions for one week and day is ambiguous, so it stays
 * undated rather than borrowing the wrong one.
 */
function entryDate(plan: WorkoutPlan, day: string | undefined, weekKey: string, entry: ExerciseLogEntry): number | null {
  const wanted = (day || '').trim().toLowerCase();
  const dates = (plan.sessions || [])
    .filter((session) => (session.weekKey || '').trim() === weekKey.trim())
    .filter((session) => !wanted || (session.day || '').trim().toLowerCase() === wanted)
    .map((session) => parseIso(session.startedAt))
    .filter((value): value is number => value !== null);
  if (dates.length === 1) return dates[0];
  if (dates.length > 1) return null;
  const edited = parseIso(entry.updatedAt);
  return edited;
}

/** Every logged set in the plan, with its exercise id, unit and date resolved. */
function collectSets(plan: WorkoutPlan, options: BuildRecordsOptions): RecordSet[] {
  const planUnit: WeightUnit = plan.defaultWeightUnit || 'kg';
  const byId = new Map((plan.exercises || []).map((ex) => [ex.id, ex]));
  const out: RecordSet[] = [];
  for (const [weekKey, weekLogs] of Object.entries(plan.exerciseLogs || {})) {
    for (const [exerciseId, entry] of Object.entries(weekLogs || {})) {
      if (!entry) continue;
      if (options.ignore
        && options.ignore.planId === plan.id
        && options.ignore.weekKey === weekKey
        && options.ignore.exerciseId === exerciseId) continue;
      const day = byId.get(exerciseId)?.day;
      const entryAt = entryDate(plan, day, weekKey, entry);
      const rows: SetLogEntry[] = (entry.setEntries && entry.setEntries.length > 0)
        ? entry.setEntries
        : (entry.weight || entry.reps
          ? [{ setNumber: 1, weight: entry.weight || '', unit: entry.unit || planUnit, reps: entry.reps || '' }]
          : []);
      rows.forEach((row, index) => {
        const weight = num(row.weight);
        const reps = num(row.reps);
        const setType: SetType = row.setType || 'working';
        if (!qualifiesForRecords({ weight, reps, setType })) return;
        const unit = row.unit || entry.unit || planUnit;
        const performedAt = parseIso(row.performedAt);
        const weightKg = toKg(weight, unit);
        out.push({
          planId: plan.id,
          exerciseId,
          weekKey,
          setNumber: row.setNumber || index + 1,
          weightKg,
          reps,
          logged: { weight: (row.weight || '').trim(), unit, reps: (row.reps || '').trim() },
          setType,
          at: performedAt ?? entryAt,
          estimatedKg: estimateOneRepMax(weightKg, reps),
        });
      });
    }
  }
  return out;
}

/** Build the per-exercise record book for one member's plans. */
export function buildRecords(plans: WorkoutPlan[], index: CatalogIndex, options: BuildRecordsOptions = {}): RecordBook {
  const byExercise = new Map<string, ExerciseRecords>();
  const unmatched = new Map<string, UnmatchedExercise>();
  const collected = new Map<string, RecordSet[]>();
  const viaById = new Map<string, 'name' | 'alias'>();
  const seenPlanIds = new Set<string>();

  for (const plan of plans) {
    if (!plan || !plan.id || seenPlanIds.has(plan.id)) continue;
    seenPlanIds.add(plan.id);
    const names = new Map((plan.exercises || []).map((ex) => [ex.id, ex.name || '']));

    for (const set of collectSets(plan, options)) {
      const name = names.get(set.exerciseId) || '';
      if (!name) continue;
      const match = matchExercise(index, name);
      if (match.status === 'unmapped') {
        const row = unmatched.get(match.nameKey) || { name: match.name, sets: 0, plans: [] };
        row.sets += 1;
        if (!row.plans.includes(plan.title)) row.plans.push(plan.title);
        unmatched.set(match.nameKey, row);
        continue;
      }
      if (!viaById.has(match.entry.id) || match.via === 'name') viaById.set(match.entry.id, match.via);
      const bucket = collected.get(match.entry.id) || [];
      bucket.push(set);
      collected.set(match.entry.id, bucket);
    }
  }

  for (const [exerciseId, sets] of collected) {
    const entry = index.byId.get(exerciseId);
    if (!entry) continue;
    byExercise.set(exerciseId, summarize(entry.id, entry.name, viaById.get(exerciseId) || 'name', sets));
  }

  return { byExercise, unmatched: [...unmatched.values()].sort((a, b) => b.sets - a.sets) };
}

function summarize(
  exerciseId: string,
  name: { en: string; ar: string },
  matchedVia: 'name' | 'alias',
  sets: RecordSet[],
): ExerciseRecords {
  let bestWeight: RecordSet | null = null;
  let bestSet: RecordSet | null = null;
  let skipped = 0;
  for (const set of sets) {
    if (!bestWeight || set.weightKg > bestWeight.weightKg) bestWeight = set;
    if (set.estimatedKg === null) {
      if (set.reps > EPLEY_MAX_REPS) skipped += 1;
      continue;
    }
    if (!bestSet || (set.estimatedKg || 0) > (bestSet.estimatedKg || 0)) bestSet = set;
  }

  const bySession = new Map<string, RecordSession>();
  for (const set of sets) {
    const key = `${set.planId}|${set.weekKey}`;
    const session = bySession.get(key) || { planId: set.planId, weekKey: set.weekKey, at: null, sets: 0, topSet: null };
    session.sets += 1;
    if (set.at !== null) session.at = session.at === null ? set.at : Math.max(session.at, set.at);
    if (!session.topSet || set.weightKg > session.topSet.weightKg) session.topSet = set;
    bySession.set(key, session);
  }

  const sessions = [...bySession.values()]
    .sort((a, b) => {
      const atA = a.at ?? 0;
      const atB = b.at ?? 0;
      if (atA !== atB) return atB - atA;
      return b.weekKey.localeCompare(a.weekKey, undefined, { numeric: true });
    })
    .slice(0, 5);

  return {
    exerciseId,
    name,
    matchedVia,
    bestWeight,
    bestSet,
    oneRepMax: bestSet && bestSet.estimatedKg !== null ? { kg: bestSet.estimatedKg, set: bestSet } : null,
    oneRepMaxSkipped: skipped,
    sessions,
    sets: sets.length,
  };
}

export interface RecordEvent {
  kind: 'weight' | 'oneRepMax';
  /** The set that set the record. */
  set: RecordSet;
  previousWeightKg: number | null;
  previousOneRepMaxKg: number | null;
}

/** Every set that reaches one catalogue exercise, across every plan, by alias or name. */
function collectEntrySets(
  plans: WorkoutPlan[],
  index: CatalogIndex,
  entryId: string,
  ignore?: { planId: string; weekKey: string; exerciseId: string },
): RecordSet[] {
  const out: RecordSet[] = [];
  const seen = new Set<string>();
  for (const plan of plans) {
    if (!plan || !plan.id || seen.has(plan.id)) continue;
    seen.add(plan.id);
    const names = new Map((plan.exercises || []).map((ex) => [ex.id, ex.name || '']));
    for (const set of collectSets(plan, ignore ? { ignore } : {})) {
      const match = matchExercise(index, names.get(set.exerciseId) || '');
      if (match.status === 'matched' && match.entry.id === entryId) out.push(set);
    }
  }
  return out;
}

/**
 * Does this save beat the member's own history?
 *
 * Three rules keep the badge honest:
 *   - the comparison is against the member's own logged sets for the same catalogue
 *     exercise, whichever name or alias each plan used;
 *   - the set being judged is left out of the history it is measured against, so a set
 *     cannot beat itself;
 *   - a set that already existed with a value before this save is an edit, not a new
 *     record, so `previous` (the entry as it was stored) suppresses it. The first set a
 *     member ever logs is their baseline, not a record.
 */
export function detectSavedRecord(
  plans: WorkoutPlan[],
  index: CatalogIndex,
  target: { planId: string; weekKey: string; exerciseId: string; name: string; previous?: SetLogEntry[] },
): RecordEvent | null {
  const match = matchExercise(index, target.name);
  if (match.status !== 'matched') return null;

  const plan = plans.find((p) => p.id === target.planId);
  const entry = plan?.exerciseLogs?.[target.weekKey]?.[target.exerciseId];
  if (!plan || !entry) return null;

  const entrySets = collectEntrySets([plan], index, match.entry.id).filter(
    (set) => set.weekKey === target.weekKey && set.exerciseId === target.exerciseId,
  );
  if (entrySets.length === 0) return null;

  // A set that already held a value before this save is an edit, not a new set.
  const existedBefore = new Set(
    (target.previous || [])
      .filter((row) => num(row.weight) > 0 && num(row.reps) > 0)
      .map((row) => row.setNumber),
  );
  const fresh = entrySets.filter((set) => !existedBefore.has(set.setNumber));
  if (fresh.length === 0) return null;

  const history = collectEntrySets(plans, index, match.entry.id).filter(
    (set) => !(set.planId === target.planId && set.weekKey === target.weekKey && set.exerciseId === target.exerciseId),
  );
  // Nothing logged before this entry is a baseline, not a record.
  if (history.length === 0) return null;

  let previousWeightKg: number | null = null;
  let previousOneRepMaxKg: number | null = null;
  for (const set of history) {
    if (previousWeightKg === null || set.weightKg > previousWeightKg) previousWeightKg = set.weightKg;
    if (set.estimatedKg !== null && (previousOneRepMaxKg === null || set.estimatedKg > previousOneRepMaxKg)) {
      previousOneRepMaxKg = set.estimatedKg;
    }
  }

  let bestWeightSet: RecordSet | null = null;
  let bestOneRepMaxSet: RecordSet | null = null;
  for (const set of fresh) {
    if (!bestWeightSet || set.weightKg > bestWeightSet.weightKg) bestWeightSet = set;
    if (set.estimatedKg !== null && (!bestOneRepMaxSet || (set.estimatedKg || 0) > (bestOneRepMaxSet.estimatedKg || 0))) {
      bestOneRepMaxSet = set;
    }
  }

  if (bestOneRepMaxSet && bestOneRepMaxSet.estimatedKg !== null && previousOneRepMaxKg !== null
    && bestOneRepMaxSet.estimatedKg > previousOneRepMaxKg + 0.001) {
    return { kind: 'oneRepMax', set: bestOneRepMaxSet, previousWeightKg, previousOneRepMaxKg };
  }
  if (bestWeightSet && previousWeightKg !== null && bestWeightSet.weightKg > previousWeightKg + 0.001) {
    return { kind: 'weight', set: bestWeightSet, previousWeightKg, previousOneRepMaxKg };
  }
  return null;
}
