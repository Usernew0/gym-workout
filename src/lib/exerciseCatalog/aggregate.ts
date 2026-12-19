/**
 * Turns what a member actually logged into per-muscle and per-region working-set
 * estimates for a 7 or 30 day window.
 *
 * What this is: a count of completed sets, attributed to muscles through the
 * reviewed catalogue. What this is not: a measurement of muscle activation, and
 * never a statement that an exercise isolated a muscle. A set of bench press counts
 * once for the chest and a half for each assisting muscle; the half is a bookkeeping
 * convention the caller sets, not a finding.
 *
 * Dating is the honest weak point, so it is graded and reported rather than assumed.
 * A plan stores logs per week key (`w1`, `w2`...) with no timestamp per set, and a log
 * entry's `updatedAt` is when the entry was last *edited*, not when the set was
 * performed: fixing a typo in week 2 today would otherwise make three-week-old work
 * look like this week's. So:
 *
 *   - A real session record wins: sessions carry the plan week and day they trained, so
 *     exactly one session in that week for that plan day dates the set from the session
 *     start. That is the only date a member-facing headline counts by default.
 *   - Otherwise the last-edit time is used as an upper bound, never later than the
 *     first edit recorded in a *later* plan week. Plan weeks are sequential, so work
 *     filed under week 2 cannot have been performed after week 3 started: editing
 *     week 2 today cannot make it look like this week's training.
 *   - The newest week with logs has no later week to bound it, so its last-edit time
 *     stands. Those sets are reported as edit-dated, and the confidence drops when
 *     there are enough of them.
 *   - Two sessions on the same plan day are ambiguous, so the set stays undated.
 *   - With no edit time, the set is undated.
 *
 * `dateBasis: 'session-only'` (the default, and what the member-facing map uses) counts
 * only sets with a real session date. Sets that only have an edit time are excluded and
 * reported as `editDatedSets`; they never colour the dated headline. `'graded'` is the
 * diagnostics basis: it keeps the bounded edit times in the counts so a developer or the
 * admin can see an estimate, and it must not be presented as the member's training dates.
 */
import type { ExerciseLogEntry, WorkoutPlan } from '../../types.js';
import { parseSetsCount } from '../sheetParser.js';
import { matchExercise } from './catalog.js';
import { MUSCLE_BY_ID, MUSCLES, REGIONS } from './taxonomy.js';
import type { BodyView, MuscleId, RegionId } from './taxonomy.js';
import type { FreeSession } from '../freeSession.js';
import type { CatalogIndex } from './types.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** An assisting muscle is credited with this share of a set by default. */
export const DEFAULT_SECONDARY_WEIGHT = 0.5;
/** Below this many mapped, dated sets the map says so instead of colouring. */
export const LOW_CONFIDENCE_SETS = 6;
/** Below this share of sets resolving to a reviewed exercise the map is low confidence. */
export const LOW_CONFIDENCE_MAPPED_SHARE = 0.6;

const num = (value?: string): number => {
  const parsed = parseFloat(String(value ?? '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
};

const KG_PER_LB = 0.45359237;

/** One counted set's tonnage in kilograms: weight x reps, whatever unit it was typed in. */
const setVolumeKg = (set: { weight?: string; reps?: string; unit?: string }): number => {
  const weight = num(set.weight);
  const reps = num(set.reps);
  if (weight <= 0 || reps <= 0) return 0;
  return set.unit === 'lbs' ? weight * reps * KG_PER_LB : weight * reps;
};

export interface FocusCounts {
  /** Sets whose primary muscle is this one. */
  direct: number;
  /** Sets credited to this muscle as an assisting muscle, before weighting. */
  assisted: number;
  /** direct + assisted * secondaryWeight. The number the map colours by. */
  estimated: number;
}

/**
 * The three headline numbers on the progress screen, all read from this one pass so the
 * cards and the map can never tell two different stories about the same window.
 */
export interface PeriodTotals {
  /** Sessions started inside the window. A workout is a session record, not an inference. */
  workouts: number;
  /** Weight x reps over the counted working sets, in kilograms. */
  volumeKg: number;
  /** The counted working sets: the same ones the map colours by. */
  sets: number;
}

/** A window and the equal window before it, which is the only honest comparison. */
export interface PeriodComparison {
  days: number;
  current: PeriodTotals;
  previous: PeriodTotals;
  /** False when the previous window holds nothing, so a change has no baseline. */
  hasPrevious: boolean;
}

/** Percent change from the previous window, or null when there is nothing to compare. */
export function changePercent(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export interface MuscleFocusRow extends FocusCounts {
  muscle: MuscleId;
  labelKey: string;
  label: { en: string; ar: string };
  bodyView: BodyView;
  /** Share of the window's attributed sets, 0..1. */
  share: number;
  /** The same estimate over the equal window before this one, for the change. */
  previousEstimated: number;
  /** estimated - previousEstimated. Positive means more work than the window before. */
  changeSets: number;
  lastLoggedAt?: string;
}

export interface RegionFocusRow extends FocusCounts {
  muscle: MuscleId;
  region: RegionId;
  labelKey: string;
  label: { en: string; ar: string };
  share: number;
}

export interface UnmappedExerciseRow {
  name: string;
  nameKey: string;
  /** Completed sets in the window this name accounts for. */
  sets: number;
  /** Why it is not on the map: no catalogue entry, or an entry nobody reviewed. */
  reason: 'not-in-catalogue' | 'pending-review' | 'retired';
  plans: string[];
}

/** How a set got its date. Reported so a screen never implies more than it knows. */
export type SetDateSource =
  | 'performed'
  | 'session'
  | 'session-late'
  | 'contradicted-session'
  | 'plan-week'
  | 'edit-bounded'
  | 'ambiguous-sessions'
  | 'no-date'
  | 'no-anchor';

/** A log written this long after the session it is filed under is a late log, not proof
 *  it was performed then. Kept as a separate counter so the link can be audited. */
export const LATE_LOG_HOURS = 36;

export type Confidence = 'none' | 'low' | 'medium' | 'high';

export interface MuscleFocusSummary {
  windowDays: number;
  /**
   * Work that came in with an imported sheet: it has no date of its own and no session behind
   * it, so it is volume and history, never a training day. It is counted here, outside the
   * windows, so a screen can show the volume without inventing days for it.
   */
  imported: {
    sets: number;
    volumeKg: number;
    /** Distinct exercise names the imported sets belong to. */
    exercises: number;
    /** Plan weeks the imported sets came from. */
    weeks: number;
  };
  fromISO: string;
  toISO: string;
  generatedAtISO: string;
  totals: {
    /** Completed working sets inside the window. A warm-up is never one of these. */
    workingSets: number;
    /** Warm-up sets inside the window, reported on their own line. */
    warmupSets: number;
    /** Of those, sets that resolved to a reviewed catalogue entry. */
    mappedSets: number;
    /** Completed sets with no usable date, excluded from the window. */
    undatedSets: number;
    /** Completed sets dated outside the window. A set counted in the previous window's
     *  comparison is not one of these: it has its own home in `period.previous`. */
    outsideWindowSets: number;
    /** Sets dated from their own recorded performance time. */
    datedByPerformedSets: number;
    /** Sets dated from a session association (week/day), not a per-set time. */
    datedBySessionSets: number;
    /** Late-logged sets left out of the dated headline as estimates. */
    lateLoggedSets: number;
    /** Sets dated from the entry's last-edit time, capped at its plan week. */
    datedByEditSets: number;
    /** Of those, sets whose edit time was later than their plan week (a back-edit). */
    clampedSets: number;
    /** Sets left undated because two sessions trained the same plan week and day. */
    ambiguousDateSets: number;
    /** Sets with only an edit time. Excluded from the headline; kept for diagnostics. */
    editDatedSets: number;
    /** Sets logged at exercise level (a "3" in the sets column) with no per-set rows. */
    unstructuredSets: number;
    /** Per-set rows that carry reps but no weight, normal for bodyweight work. */
    unloadedSets: number;
  };
  /** The window's three headline numbers and the equal window before it. */
  period: PeriodComparison;
  muscles: MuscleFocusRow[];
  regions: RegionFocusRow[];
  unmapped: UnmappedExerciseRow[];
  coverage: {
    /** mappedSets / workingSets, 0 when the window is empty. */
    mappedShare: number;
    confidence: Confidence;
    /** Short, non-technical reasons behind the confidence, in order of weight. */
    reasons: string[];
  };
  /**
   * How safely the logged sets could be tied to a session. A session is identified by
   * plan week plus plan day, so a match is a week/day match, never a per-set link.
   */
  dateLink: {
    /** Sets dated from one session in that week and day, written at or after it started. */
    linkedBySession: number;
    /** Of those, sets written more than LATE_LOG_HOURS after the session started. */
    lateLogged: number;
    /** Sets carrying their own recorded performance time. The only per-set date. */
    performedAtSets: number;
    /** Sets whose log was written before the session it would be tied to: not usable. */
    contradictedByEdit: number;
    /** Sets with more than one session in that week and day. */
    ambiguousWeekDay: number;
    /** Sets with no session at all for that week and day. */
    noSessionForWeekDay: number;
    /** Sets dated from the week's own record because no session exists for that week. */
    planWeekSets: number;
  };
  inputs: { plans: number; exercisesSeen: number; secondaryWeight: number; editDatePolicy: EditDatePolicy; dateBasis: DateBasis; lateLoggedPolicy: 'exclude' | 'include' };
  /** Fixed statements a screen must keep next to the numbers. */
  caveats: string[];
}

/**
 * How much to trust an entry's last-edit time when no session record explains it.
 *   - `sequence-bound` (default): use it, but never later than the first edit recorded
 *     in a later plan week. Prevents a back-edited older week from landing in the
 *     current window.
 *   - `calendar-clamp`: bound it by the end of the week's calendar span instead
 *     (anchor + 7 days per week). Stricter when a member stays on one week for weeks,
 *     so it undercounts; useful only for a plan that keeps a strict weekly rhythm.
 *   - `exclude`: drop edit-dated sets entirely; the most conservative reading.
 *   - `trust`: take the edit time as the workout time. Only for a caller that knows
 *     edits happen at the gym, and it will misdate back-edited weeks.
 */
export type EditDatePolicy = 'sequence-bound' | 'calendar-clamp' | 'exclude' | 'trust';

/**
 * What a window's counts are allowed to be dated by.
 *   - `session-only` (default): only a real session record dates a set. Anything else is
 *     excluded from the headline and reported. Use this for anything a member sees.
 *   - `graded`: also count sets dated from a bounded edit time. Diagnostics only.
 */
export type DateBasis = 'session-only' | 'graded';

export interface AggregateOptions {
  /** "Now" for the window. Passed in so a test and the screen agree. */
  now: string | Date;
  windowDays?: number;
  index: CatalogIndex;
  /** Share of an assisting set credited to the assisting muscle. Default 0.5. */
  secondaryWeight?: number;
  /** Default `sequence-bound`. Only used by the `graded` basis. See EditDatePolicy. */
  editDatePolicy?: EditDatePolicy;
  /** Default `session-only`: only real session dates count. See DateBasis. */
  dateBasis?: DateBasis;
  /**
   * What to do with a set written long after its session. `exclude` (default) keeps it out
   * of the dated headline and reports it, because a late log is an estimate of when the
   * work happened. `include` counts it, still reported.
   */
  lateLoggedPolicy?: 'exclude' | 'include';
  /**
   * Include exercise-level logs (no per-set rows) in the counts. Off by default: the
   * app cannot tell how many of those sets were completed, so they are reported
   * separately and never colour the body on their own.
   */
  includeUnstructured?: boolean;
  /**
   * Workouts logged outside any plan. A free session is a day of work like a plan day is, so
   * it counts on the same cards and colours the same map.
   */
  freeSessions?: FreeSession[];
  /** The member's local offset, so a "day" is their day and not UTC's. Default 0. */
  offsetMinutes?: number;
}

const isoOf = (value: string | Date): string => (value instanceof Date ? value.toISOString() : new Date(value).toISOString());

const parseIso = (value?: string): number | null => {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
};

/** `w3` -> 2. Anything else has no week position and cannot be bounded. */
const weekIndex = (weekKey: string): number | null => {
  const match = /^w(\d+)$/i.exec((weekKey || '').trim());
  if (!match) return null;
  const index = parseInt(match[1], 10) - 1;
  return index >= 0 ? index : null;
};

/**
 * Where the plan's week 1 sits: the earliest session the member started, else the day
 * the plan was created. Without one of those there is nothing to bound an edit time
 * against, and edit-dated sets stay undated.
 */
const planAnchor = (plan: WorkoutPlan): number | null => {
  const sessionDates = (plan.sessions || [])
    .map((session) => parseIso(session.startedAt))
    .filter((value): value is number => value !== null);
  if (sessionDates.length > 0) return Math.min(...sessionDates);
  return parseIso(plan.createdAt);
};

/** End of the plan week a set is filed under, measured from the plan anchor. */
const weekEnd = (plan: WorkoutPlan, weekKey: string, anchor: number | null): number | null => {
  if (anchor === null) return null;
  const index = weekIndex(weekKey);
  if (index === null) return null;
  return anchor + (index + 1) * 7 * DAY_MS;
};

/**
 * The first edit recorded in any week after `weekKey`. This is the honest upper bound
 * for that week: once the member moved on to a later week, a later edit is a
 * correction, not a workout.
 */
function laterWeekBound(plan: WorkoutPlan, weekKey: string): number | null {
  const target = weekIndex(weekKey);
  if (target === null) return null;
  let bound: number | null = null;
  for (const [otherKey, logs] of Object.entries(plan.exerciseLogs || {})) {
    const otherIndex = weekIndex(otherKey);
    if (otherIndex === null || otherIndex <= target) continue;
    for (const entry of Object.values(logs || {})) {
      const edited = parseIso(entry?.updatedAt);
      if (edited === null) continue;
      if (bound === null || edited < bound) bound = edited;
    }
  }
  return bound;
}

interface ResolvedDate {
  at: number | null;
  source: SetDateSource;
  clamped: boolean;
}

/**
 * The date one week's log entry belongs to, or null when the app cannot tell.
 * A single matching session is accepted; several sessions on that plan day are
 * ambiguous, so the entry stays undated rather than borrowing the wrong one.
 */
function resolveEntryDate(
  plan: WorkoutPlan,
  day: string | undefined,
  weekKey: string,
  entry: ExerciseLogEntry,
  policy: EditDatePolicy,
  anchor: number | null,
): ResolvedDate {
  const wanted = (day || '').trim().toLowerCase();
  // A session records the plan week and the plan day it trained, so the week's session
  // for this day is a real activity date rather than an inference. An exercise with no
  // day falls back to "the one session in that week".
  const sessionDates = (plan.sessions || [])
    .filter((session) => (session.weekKey || '').trim() === (weekKey || '').trim())
    .filter((session) => !wanted || (session.day || '').trim().toLowerCase() === wanted)
    .map((session) => parseIso(session.startedAt))
    .filter((value): value is number => value !== null);
  let contradicted = false;
  if (sessionDates.length === 1) {
    const startedAt = sessionDates[0];
    const edited = parseIso(entry.updatedAt);
    // A log written before the session started cannot be the record of that session: a later
    // edit of an older week looks exactly like this. It is still a log with a date of its own,
    // so it falls through to the plan-week path below rather than being thrown away — dropping
    // it made a whole week vanish the moment a session was started in that week.
    if (edited !== null && edited < startedAt - 60_000) {
      contradicted = true;
    } else {
    const endedAt = (plan.sessions || [])
      .filter((session) => (session.weekKey || '').trim() === (weekKey || '').trim())
      .map((session) => parseIso(session.endedAt))
      .find((value): value is number => value !== null);
    const lateAfter = (endedAt ?? startedAt) + LATE_LOG_HOURS * 60 * 60 * 1000;
    if (edited !== null && edited > lateAfter) {
      return { at: startedAt, source: 'session-late', clamped: false };
    }
    return { at: startedAt, source: 'session', clamped: false };
    }
  }
  if (sessionDates.length > 1) return { at: null, source: 'ambiguous-sessions', clamped: false };

  const edited = parseIso(entry.updatedAt);
  if (edited === null) return { at: null, source: 'no-date', clamped: false };
  if (policy === 'exclude') return { at: null, source: 'no-anchor', clamped: false };
  const editSource: SetDateSource = contradicted ? 'contradicted-session' : 'plan-week';
  if (policy === 'trust') return { at: edited, source: editSource, clamped: false };

  const bound = policy === 'calendar-clamp' ? weekEnd(plan, weekKey, anchor) : laterWeekBound(plan, weekKey);
  if (policy === 'calendar-clamp' && bound === null) return { at: null, source: 'no-anchor', clamped: false };
  if (bound === null) return { at: edited, source: editSource, clamped: false };
  const at = Math.min(edited, bound);
  return { at, source: editSource, clamped: at !== edited };
}

/** A set's own recorded performance time, when it has one that is a real, past date. */
const performedAtOf = (set: { performedAt?: string }): number | null => {
  const ms = parseIso(set.performedAt);
  if (ms === null) return null;
  // A stamp in the future is not a performance time.
  return ms <= Date.now() + 60_000 ? ms : null;
};

const completedSets = (entry: ExerciseLogEntry) =>
  (entry.setEntries || []).filter((s) => num(s.reps) > 0);

export function aggregateMuscleFocus(plans: WorkoutPlan[], options: AggregateOptions): MuscleFocusSummary {
  const nowMs = Date.parse(isoOf(options.now));
  const windowDays = Math.max(1, Math.round(options.windowDays ?? 30));
  const fromMs = nowMs - windowDays * DAY_MS;
  // The equal window immediately before this one. A change against anything else would
  // compare a 7-day window with a 30-day one, which reads as progress when it is not.
  const prevFromMs = fromMs - windowDays * DAY_MS;
  const secondaryWeight = options.secondaryWeight ?? DEFAULT_SECONDARY_WEIGHT;
  const editDatePolicy: EditDatePolicy = options.editDatePolicy ?? 'sequence-bound';
  const dateBasis: DateBasis = options.dateBasis ?? 'session-only';
  const sessionOnly = dateBasis === 'session-only';
  const lateLoggedPolicy = options.lateLoggedPolicy ?? 'exclude';

  const muscleTotals = new Map<MuscleId, { direct: number; assisted: number; last?: number }>();
  const regionTotals = new Map<RegionId, { direct: number; assisted: number }>();
  // The previous window's per-muscle estimate, accumulated in the same pass and with the
  // same rules as this one, so the two numbers behind a change are never counted twice.
  const previousMuscles = new Map<MuscleId, number>();
  let volumeKg = 0;
  const previousSets = { count: 0, volumeKg: 0 };
  /* A workout is a day with at least one logged set, on a plan day or in a free session.
     Counting session records instead meant a member who logs sets inside his plan — which is
     how the app is used — saw zero workouts next to hundreds of sets. */
  /* Whether every counted set in this window carries the same day, and none of them carries a
     date of its own. That is the shape of an imported sheet: one edit time, no per-set time, so
     the whole history collapses into one day. The card says so instead of presenting it as fact. */
  const imported = { sets: 0, volumeKg: 0, exercises: new Set<string>(), weeks: new Set<string>() };
  const workoutDays = new Set<string>();
  const previousWorkoutDays = new Set<string>();
  const offsetMinutes = Number.isFinite(options.offsetMinutes) ? Number(options.offsetMinutes) : 0;
  const dayKeyOf = (ms: number): string => new Date(ms + offsetMinutes * 60_000).toISOString().slice(0, 10);
  for (const session of options.freeSessions || []) {
    const hasWork = (session?.exercises || []).some((exercise) =>
      (exercise?.sets || []).some((set) => String(set?.reps ?? '').trim() !== '' && String(set?.weight ?? '').trim() !== '')
    );
    if (!hasWork) continue;
    const ms = Date.parse(`${String(session.date || '')}T12:00:00Z`);
    if (!Number.isFinite(ms)) continue;
    if (ms >= fromMs && ms <= nowMs) workoutDays.add(String(session.date));
    else if (ms >= prevFromMs && ms < fromMs) previousWorkoutDays.add(String(session.date));
  }

  let previousWorkouts = 0;
  const unmapped = new Map<string, UnmappedExerciseRow>();
  const dateLink = {
    linkedBySession: 0, lateLogged: 0, performedAtSets: 0,
    contradictedByEdit: 0, ambiguousWeekDay: 0, noSessionForWeekDay: 0, planWeekSets: 0,
  };
  const totals = {
    workingSets: 0, mappedSets: 0, undatedSets: 0, outsideWindowSets: 0,
    datedByPerformedSets: 0, datedBySessionSets: 0, datedByEditSets: 0,
    lateLoggedSets: 0, clampedSets: 0, ambiguousDateSets: 0, editDatedSets: 0,
    unstructuredSets: 0, unloadedSets: 0, warmupSets: 0,
  };
  const exercisesSeen = new Set<string>();
  const seenPlanIds = new Set<string>();

  const bumpMuscle = (muscle: MuscleId, kind: 'direct' | 'assisted', at?: number) => {
    const row = muscleTotals.get(muscle) || { direct: 0, assisted: 0 };
    row[kind] += 1;
    if (at !== undefined) row.last = Math.max(row.last || 0, at);
    muscleTotals.set(muscle, row);
  };
  const bumpRegion = (region: RegionId, kind: 'direct' | 'assisted') => {
    const row = regionTotals.get(region) || { direct: 0, assisted: 0 };
    row[kind] += 1;
    regionTotals.set(region, row);
  };

  for (const plan of plans) {
    if (!plan || !plan.id || seenPlanIds.has(plan.id)) continue;
    seenPlanIds.add(plan.id);
    const exercises = plan.exercises || [];
    const byId = new Map(exercises.map((e) => [e.id, e]));
    const anchor = planAnchor(plan);

    /* A workout is a session the member started, and it is counted from the session record
       alone: no session, no workout. Sessions are deduped by id inside the plan, so a plan
       synced twice cannot double the headline. */

    for (const [weekKey, weekLogs] of Object.entries(plan.exerciseLogs || {})) {
      for (const [exerciseId, entry] of Object.entries(weekLogs || {})) {
        if (!entry) continue;
        const exercise = byId.get(exerciseId);
        const name = exercise?.name || '';
        exercisesSeen.add(name || exerciseId);

        const sets = completedSets(entry);
        const resolved = resolveEntryDate(plan, exercise?.day, weekKey, entry, editDatePolicy, anchor);

        /* A warm-up set is real work but it is not working-set volume, and it never colours
           a muscle. It is counted on its own line so the screen can say how many there were
           instead of the number quietly shrinking. */
        const warmupSets = sets.filter((set) => set.setType === 'warmup');
        if (warmupSets.length > 0 && resolved.at !== null && resolved.at >= fromMs && resolved.at <= nowMs) {
          totals.warmupSets += warmupSets.length;
        }
        const workingSets = sets.filter((set) => set.setType !== 'warmup');

        if (sets.length === 0) {
          const legacyCount = parseSetsCount(entry.sets);
          const legacyDated = resolved.source === 'performed' || resolved.source === 'session';
          if (legacyCount <= 0) continue;
          if (sessionOnly && !legacyDated) {
            // No date of its own and no session: imported history, never a training day.
            imported.sets += legacyCount;
            imported.exercises.add(name || exerciseId);
            imported.weeks.add(weekKey);
            continue;
          }
          if (resolved.at !== null && resolved.at >= fromMs && resolved.at <= nowMs) {
            totals.unstructuredSets += legacyCount;
          }
          continue;
        }

        const match = matchExercise(options.index, name);

        for (const set of workingSets) {
          // A recorded performance time wins over any association: it is the only date
          // that belongs to the set itself.
          const performed = performedAtOf(set);
          const at = performed ?? resolved.at;
          const source: SetDateSource = performed ? 'performed' : resolved.source;

          /* The member's own rule: a training day is a day he logged work in the app, and the
             imported sheet weeks carry no dates. A set whose only "date" is the week entry's
             last edit is imported history: it counts as volume, never as a day, and it never
             lands in a 7- or 30-day window. */
          const importedOnly = sessionOnly && !performed && (
            source === 'plan-week' ||
            source === 'contradicted-session' ||
            source === 'no-anchor' ||
            source === 'no-date' ||
            source === 'edit-bounded'
          );
          if (importedOnly) {
            if (source === 'contradicted-session') dateLink.contradictedByEdit += 1;
            if (source === 'plan-week') { dateLink.noSessionForWeekDay += 1; dateLink.planWeekSets += 1; }
            imported.sets += 1;
            imported.volumeKg += setVolumeKg(set);
            imported.exercises.add(name || exerciseId);
            imported.weeks.add(weekKey);
            continue;
          }

          if (source === 'ambiguous-sessions') { totals.ambiguousDateSets += 1; dateLink.ambiguousWeekDay += 1; }
          if (source === 'contradicted-session') dateLink.contradictedByEdit += 1;
          if (source === 'session' || source === 'session-late') {
            dateLink.linkedBySession += 1;
            if (source === 'session-late') dateLink.lateLogged += 1;
          }
          if (source === 'performed') dateLink.performedAtSets += 1;
          if (source === 'plan-week') { dateLink.noSessionForWeekDay += 1; dateLink.planWeekSets += 1; }

          if (at === null) { totals.undatedSets += 1; continue; }
          if (at >= fromMs && at <= nowMs) workoutDays.add(dayKeyOf(at));
          else if (at >= prevFromMs && at < fromMs) previousWorkoutDays.add(dayKeyOf(at));
          if (at < fromMs || at > nowMs) {
            /* The equal window before this one is the only thing a change can honestly be
               measured against, so those sets are counted here with the same rules that
               count this window instead of being thrown away. They are not "outside the
               window" for the diagnostics either: they are the baseline. */
            if (at >= prevFromMs && at < fromMs) {
              const lateExcludedBefore = source === 'session-late' && lateLoggedPolicy === 'exclude';
              const editExcludedBefore = false;
              if (!lateExcludedBefore && !editExcludedBefore) {
                previousSets.count += 1;
                previousSets.volumeKg += setVolumeKg(set);
                if (match.status !== 'unmapped' && match.entry.review.status === 'reviewed') {
                  const primary = match.entry.primary.muscle;
                  previousMuscles.set(primary, (previousMuscles.get(primary) || 0) + 1);
                  for (const secondary of match.entry.secondary) {
                    if (secondary.muscle === primary) continue;
                    previousMuscles.set(secondary.muscle, (previousMuscles.get(secondary.muscle) || 0) + secondaryWeight);
                  }
                }
              }
            } else {
              totals.outsideWindowSets += 1;
            }
            continue;
          }

          if (source === 'session-late') totals.lateLoggedSets += 1;
          const lateExcluded = source === 'session-late' && lateLoggedPolicy === 'exclude';
          /* A week dated from the plan's own record is a real date, so `session-only` no
             longer drops it; only an entry with no date at all is dropped. */
          const editExcluded = false;
          if (lateExcluded) continue;
          if (editExcluded) {
            totals.editDatedSets += 1;
            if (resolved.clamped) totals.clampedSets += 1;
            continue;
          }

          totals.workingSets += 1;
          volumeKg += setVolumeKg(set);
          if (num(set.weight) <= 0) totals.unloadedSets += 1;
          if (source === 'performed') totals.datedByPerformedSets += 1;
          else if (source === 'session' || source === 'session-late') totals.datedBySessionSets += 1;
          else { totals.datedByEditSets += 1; if (resolved.clamped) totals.clampedSets += 1; }

          if (match.status === 'unmapped') {
            const row = unmapped.get(match.nameKey) || {
              name: name || '(unnamed exercise)', nameKey: match.nameKey, sets: 0,
              reason: 'not-in-catalogue' as const, plans: [],
            };
            row.sets += 1;
            if (!row.plans.includes(plan.id)) row.plans.push(plan.id);
            unmapped.set(match.nameKey, row);
            continue;
          }

          const catalogEntry = match.entry;
          if (catalogEntry.review.status !== 'reviewed') {
            const row = unmapped.get(catalogEntry.id) || {
              name: name || catalogEntry.name.en, nameKey: catalogEntry.id, sets: 0,
              reason: catalogEntry.review.status === 'retired' ? ('retired' as const) : ('pending-review' as const),
              plans: [],
            };
            row.sets += 1;
            if (!row.plans.includes(plan.id)) row.plans.push(plan.id);
            unmapped.set(catalogEntry.id, row);
            continue;
          }

          totals.mappedSets += 1;
          bumpMuscle(catalogEntry.primary.muscle, 'direct', at);
          bumpRegion(catalogEntry.primary.region, 'direct');
          for (const secondary of catalogEntry.secondary) {
            // A muscle already counted as this exercise's primary is not an assisting one. Bench
            // press lists chest-lower as a helper, and chest-lower is the same muscle as its
            // primary chest-mid, so counting both made one set two chest sets.
            if (secondary.muscle === catalogEntry.primary.muscle) continue;
            bumpMuscle(secondary.muscle, 'assisted', at);
            bumpRegion(secondary.region, 'assisted');
          }
        }
        continue;

      }
    }
  }

  const attributedTotal = [...muscleTotals.values()].reduce(
    (sum, row) => sum + row.direct + row.assisted * secondaryWeight, 0,
  );
  const share = (value: number) => (attributedTotal > 0 ? value / attributedTotal : 0);

  const muscles: MuscleFocusRow[] = MUSCLES.map((muscle) => {
    const row = muscleTotals.get(muscle.id) || { direct: 0, assisted: 0 };
    const estimated = row.direct + row.assisted * secondaryWeight;
    const previousEstimated = previousMuscles.get(muscle.id) || 0;
    return {
      muscle: muscle.id,
      labelKey: muscle.labelKey,
      label: muscle.label,
      bodyView: muscle.bodyView,
      direct: row.direct,
      assisted: row.assisted,
      estimated: Math.round(estimated * 100) / 100,
      previousEstimated: Math.round(previousEstimated * 100) / 100,
      changeSets: Math.round((estimated - previousEstimated) * 100) / 100,
      share: Math.round(share(estimated) * 1000) / 1000,
      lastLoggedAt: row.last ? new Date(row.last).toISOString() : undefined,
    };
  }).sort((a, b) => b.estimated - a.estimated || a.muscle.localeCompare(b.muscle));

  const regions: RegionFocusRow[] = REGIONS.map((region) => {
    const row = regionTotals.get(region.id) || { direct: 0, assisted: 0 };
    const estimated = row.direct + row.assisted * secondaryWeight;
    return {
      muscle: region.muscle,
      region: region.id,
      labelKey: region.labelKey,
      label: region.label,
      direct: row.direct,
      assisted: row.assisted,
      estimated: Math.round(estimated * 100) / 100,
      share: Math.round(share(estimated) * 1000) / 1000,
    };
  }).sort((a, b) => b.estimated - a.estimated || a.region.localeCompare(b.region));

  const mappedShare = totals.workingSets > 0 ? totals.mappedSets / totals.workingSets : 0;
  const reasons: string[] = [];
  let confidence: Confidence;
  if (totals.workingSets === 0) {
    confidence = 'none';
    reasons.push(totals.undatedSets > 0 ? 'no-dated-sets' : 'no-logged-sets');
    if (imported.sets > 0) reasons.push('imported-history-has-no-dates');
    if (totals.editDatedSets > 0) reasons.push('some-sets-have-no-training-date');
  } else {
    if (mappedShare < LOW_CONFIDENCE_MAPPED_SHARE) reasons.push('many-unmapped-exercises');
    if (totals.workingSets < LOW_CONFIDENCE_SETS) reasons.push('few-sets');
    if (totals.undatedSets > 0) reasons.push('some-sets-undated');
    if (totals.clampedSets > 0) reasons.push('some-sets-dated-from-edit');
    if (totals.editDatedSets > 0) reasons.push('some-sets-have-no-training-date');
    confidence = reasons.length === 0 ? (totals.workingSets >= LOW_CONFIDENCE_SETS * 2.5 ? 'high' : 'medium')
      : 'low';
    // Dates that are all associations are not as strong as dates a set carries itself,
    // so they never read as high confidence.
    if (totals.datedByPerformedSets === 0) {
      if (!reasons.includes('dates-are-session-associations')) reasons.push('dates-are-session-associations');
      if (confidence === 'high') confidence = 'medium';
    }
  }

  return {
    windowDays,
    imported: {
      sets: imported.sets,
      volumeKg: Math.round(imported.volumeKg * 10) / 10,
      exercises: imported.exercises.size,
      weeks: imported.weeks.size,
    },
    fromISO: new Date(fromMs).toISOString(),
    toISO: new Date(nowMs).toISOString(),
    generatedAtISO: new Date(nowMs).toISOString(),
    period: {
      days: windowDays,
      current: { workouts: workoutDays.size, volumeKg: Math.round(volumeKg * 10) / 10, sets: totals.workingSets },
      previous: { workouts: previousWorkoutDays.size, volumeKg: Math.round(previousSets.volumeKg * 10) / 10, sets: previousSets.count },
      hasPrevious: previousSets.count > 0 || previousWorkouts > 0,
    },
    totals,
    muscles,
    regions,
    unmapped: [...unmapped.values()].sort((a, b) => b.sets - a.sets || a.name.localeCompare(b.name)),
    dateLink,
    coverage: { mappedShare: Math.round(mappedShare * 1000) / 1000, confidence, reasons },
    inputs: { plans: seenPlanIds.size, exercisesSeen: exercisesSeen.size, secondaryWeight, editDatePolicy, dateBasis, lateLoggedPolicy },
    caveats: [
      'counts-completed-sets-not-activation',
      'assisting-muscles-are-attribution-not-isolation',
      'edit-times-are-not-workout-times',
      'headline-counts-only-session-dated-sets',
      'session-link-is-an-association-not-verified-set-timing',
      'late-logs-are-estimates-excluded-from-the-headline',
      'edit-times-bounded-by-the-next-plan-week',
      'unmapped-exercises-stay-off-the-map',
      'imported-weeks-carry-no-dates-so-they-are-volume-not-days',
    ],
  };
}

/** The one muscle name a screen shows, in the member's language. */
export const muscleLabel = (muscle: MuscleId, lang: 'en' | 'ar') => MUSCLE_BY_ID[muscle].label[lang];
