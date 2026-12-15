/**
 * The focus panel's reasoning: what to work on next, and the reason each line is there.
 *
 * The rule this module exists to keep: the app says nothing about a specific muscle until
 * it has enough of the member's own logged work to say it with a straight face. Four weeks
 * is the floor. Below that the honest answer is coverage, not a target: train the whole
 * body two or three times a week, with the two patterns beginners skip (the hinge, and
 * pulling) called out by name. That is guidance, not a verdict on his body.
 *
 * Past four weeks it reads the last four weeks of dated sets and reports:
 *   - weekly working sets per muscle against the 10-20 set landmark for a large group;
 *   - the push-to-pull balance, with the counting rule stated so the number is auditable;
 *   - the single most neglected large group.
 * Core lifts, when he entered them, are reported as relative strength with the reason that
 * it is context and not a priority.
 *
 * What it never does: claim a muscle is "weak" or "underdeveloped", predict what training
 * will do to how he looks, or tell a beginner to specialise. Every item carries `reason`
 * so no line can appear on the screen without saying why it is there.
 *
 * Counting is not repeated here: the sets come from `aggregateMuscleFocus`, so the panel and
 * the body map can never disagree about what a set counted for.
 */
import type { WorkoutPlan } from '../../types.js';
import type { CatalogIndex } from './types.js';
import type { BilingualLabel, MuscleId } from './taxonomy.js';
import { MUSCLE_BY_ID } from './taxonomy.js';
import { aggregateMuscleFocus } from './aggregate.js';
import type { MuscleFocusSummary } from './aggregate.js';
import { CORE_LIFT_IDS, bodyWeightInUnit, parseCoreLift, relativeStrength } from '../trainingProfile.js';
import type { CoreLiftId, TrainingProfile } from '../trainingProfile.js';

/** Weekly working sets a large muscle group is usually given. Reported, not enforced. */
export const WEEKLY_SETS_MIN = 10;
export const WEEKLY_SETS_MAX = 20;
/** The window the panel reads. Four weeks, so one bad week does not become a verdict. */
export const FOCUS_WINDOW_DAYS = 28;
/** Weeks of real logs before the panel will name a muscle at all. */
export const FOCUS_MIN_LOGGED_WEEKS = 4;

/**
 * How the push:pull line is counted, stated on the screen with the number.
 * Shoulders sit with push and traps with pull because that is where the catalogue files
 * their sets; legs and core are in neither side, so the ratio is upper-body only.
 */
export const PUSH_MUSCLES: readonly MuscleId[] = ['chest', 'shoulders', 'triceps'];
export const PULL_MUSCLES: readonly MuscleId[] = ['back', 'biceps', 'forearms', 'traps'];

/**
 * The groups the 10-20 landmark is written for. Small groups are left out of the landmark
 * and the neglect line on purpose: they get a real share of their work from compound sets,
 * so judging them on their own count would be a false precision.
 */
export const MAJOR_MUSCLES: readonly MuscleId[] = ['chest', 'back', 'shoulders', 'quads', 'hamstrings', 'glutes'];

export type FocusItemId =
  | 'no-logs'
  | 'short-history'
  | 'no-recent-work'
  | 'estimate-note'
  | 'coverage-full-body'
  | 'coverage-hinge'
  | 'coverage-pull'
  | 'programme-keep'
  | 'no-programme-start'
  | 'weekly-total'
  | 'volume-low'
  | 'volume-high'
  | 'push-pull'
  | 'neglected'
  | 'no-neglected'
  | 'strength';

export interface FocusItem {
  id: FocusItemId;
  /** The numbers and names the line needs. The copy lives in i18n and fills these in. */
  values: Record<string, string | number>;
  muscle?: MuscleId;
  /** `watch` is a gap worth acting on, `good` is a line that says nothing is wrong. */
  tone: 'neutral' | 'watch' | 'good';
}

export interface FocusWeeklyRow {
  muscle: MuscleId;
  label: BilingualLabel;
  /** Weekly working sets over the window, one decimal. */
  sets: number;
}

export interface FocusResult {
  mode: 'coverage' | 'volume';
  /** Distinct weeks that hold at least one real session or one performed set. History span. */
  loggedWeeks: number;
  /** Sessions started inside the window. The header states this, never a week count that
   *  the window cannot contain. */
  sessionsInWindow: number;
  windowDays: number;
  items: FocusItem[];
  weeklySets: FocusWeeklyRow[];
  pushPull: { push: number; pull: number; ratio: number | null } | null;
  basis: {
    windowDays: number;
    loggedWeeks: number;
    minLoggedWeeks: number;
    datedSets: number;
    sessionsInWindow: number;
    usingEstimate: boolean;
  };
}

export interface BuildFocusOptions {
  plans: WorkoutPlan[];
  index: CatalogIndex;
  now: string | Date;
  profile?: TrainingProfile | null;
  bodyWeightKg?: number | null;
}

const DAY_MS = 86_400_000;
const round1 = (value: number) => Math.round(value * 10) / 10;

/** The Monday that starts the week an instant falls in, as YYYY-MM-DD. */
function mondayKey(iso?: string): string | null {
  if (!iso) return null;
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return null;
  const date = new Date(time);
  const day = (date.getUTCDay() + 6) % 7;
  const monday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - day * DAY_MS);
  return monday.toISOString().slice(0, 10);
}

/**
 * How many separate weeks hold evidence that he trained: a started session, or a set that
 * carries its own performance time. Nothing is inferred from edit times or from plan age:
 * a plan created five weeks ago is not five weeks of training.
 */
/** Sessions whose start falls inside the window, counted once each. */
export function countSessionsInWindow(plans: WorkoutPlan[], now: string | Date, windowDays: number): number {
  const end = typeof now === 'string' ? Date.parse(now) : now.getTime();
  if (!Number.isFinite(end)) return 0;
  const start = end - windowDays * DAY_MS;
  let count = 0;
  for (const plan of plans) {
    for (const session of plan.sessions ?? []) {
      const time = Date.parse(session?.startedAt || '');
      if (Number.isFinite(time) && time >= start && time <= end) count += 1;
    }
  }
  return count;
}

export function countLoggedWeeks(plans: WorkoutPlan[]): number {
  const weeks = new Set<string>();
  for (const plan of plans) {
    for (const session of plan.sessions ?? []) {
      const key = mondayKey(session?.startedAt);
      if (key) weeks.add(key);
    }
    for (const week of Object.values(plan.exerciseLogs ?? {})) {
      for (const entry of Object.values(week ?? {})) {
        for (const set of entry?.setEntries ?? []) {
          const key = mondayKey(set?.performedAt);
          if (key) weeks.add(key);
        }
      }
    }
  }
  return weeks.size;
}

const setsPerWeek = (summary: MuscleFocusSummary): FocusWeeklyRow[] => {
  const weeks = Math.max(1, summary.windowDays / 7);
  return summary.muscles.map((row) => ({
    muscle: row.muscle,
    label: row.label,
    sets: round1(row.estimated / weeks),
  }));
};

const labelOf = (muscle: MuscleId, lang: 'en' | 'ar') => MUSCLE_BY_ID[muscle].label[lang];

/**
 * The panel's answer. Pure: same plans, same clock, same profile, same lines.
 */
export function buildFocus({ plans, index, now, profile, bodyWeightKg }: BuildFocusOptions): FocusResult {
  const nowIso = typeof now === 'string' ? now : now.toISOString();
  const loggedWeeks = countLoggedWeeks(plans);
  const sessionsInWindow = countSessionsInWindow(plans, nowIso, FOCUS_WINDOW_DAYS);
  const dated = aggregateMuscleFocus(plans, { now: nowIso, windowDays: FOCUS_WINDOW_DAYS, index });
  // The same window with late-written sets kept in. Used only when the dated window has
  // nothing, so a member whose history came from a sheet sees a labelled estimate rather
  // than an empty panel.
  const estimate = aggregateMuscleFocus(plans, {
    now: nowIso, windowDays: FOCUS_WINDOW_DAYS, index, lateLoggedPolicy: 'include',
  });
  const usingEstimate = dated.totals.workingSets === 0 && estimate.totals.workingSets > 0;
  const summary = usingEstimate ? estimate : dated;
  const workingSets = summary.totals.workingSets;
  const mode: FocusResult['mode'] = loggedWeeks >= FOCUS_MIN_LOGGED_WEEKS && workingSets > 0 ? 'volume' : 'coverage';
  const items: FocusItem[] = [];
  const weekly = mode === 'volume' ? setsPerWeek(summary) : [];

  if (mode === 'coverage') {
    if (loggedWeeks === 0 && workingSets === 0) {
      items.push({ id: 'no-logs', values: {}, tone: 'neutral' });
    } else if (loggedWeeks > 0 && loggedWeeks < FOCUS_MIN_LOGGED_WEEKS) {
      items.push({ id: 'short-history', values: { weeks: loggedWeeks }, tone: 'neutral' });
    } else {
      // Four weeks or more of history, but nothing dated inside the last four weeks.
      items.push({ id: 'no-recent-work', values: { weeks: loggedWeeks, days: FOCUS_WINDOW_DAYS }, tone: 'watch' });
    }
    items.push({ id: 'coverage-full-body', values: {}, tone: 'neutral' });
    items.push({ id: 'coverage-hinge', values: {}, tone: 'watch' });
    items.push({ id: 'coverage-pull', values: {}, tone: 'watch' });
    if (profile?.programme === 'following') {
      items.push({ id: 'programme-keep', values: {}, tone: 'good' });
    } else if (profile?.programme === 'none') {
      items.push({ id: 'no-programme-start', values: {}, tone: 'neutral' });
    }
  } else {
    if (usingEstimate) items.push({ id: 'estimate-note', values: {}, tone: 'neutral' });

    const totalWeekly = round1(workingSets / (FOCUS_WINDOW_DAYS / 7));
    items.push({ id: 'weekly-total', values: { sets: totalWeekly, weeks: FOCUS_WINDOW_DAYS / 7 }, tone: 'neutral' });

    const major = MAJOR_MUSCLES
      .map((muscle) => weekly.find((row) => row.muscle === muscle))
      .filter((row): row is FocusWeeklyRow => Boolean(row));
    const low = major.filter((row) => row.sets < WEEKLY_SETS_MIN).sort((a, b) => a.sets - b.sets).slice(0, 2);
    for (const row of low) {
      items.push({
        id: 'volume-low',
        muscle: row.muscle,
        values: { muscle: labelOf(row.muscle, 'en'), sets: row.sets, min: WEEKLY_SETS_MIN },
        tone: 'watch',
      });
    }
    const high = major.filter((row) => row.sets > WEEKLY_SETS_MAX).sort((a, b) => b.sets - a.sets).slice(0, 1);
    for (const row of high) {
      items.push({
        id: 'volume-high',
        muscle: row.muscle,
        values: { muscle: labelOf(row.muscle, 'en'), sets: row.sets, max: WEEKLY_SETS_MAX },
        tone: 'watch',
      });
    }

    const sum = (ids: readonly MuscleId[]) => round1(
      weekly.filter((row) => ids.includes(row.muscle)).reduce((total, row) => total + row.sets, 0),
    );
    const push = sum(PUSH_MUSCLES);
    const pull = sum(PULL_MUSCLES);
    if (push > 0 || pull > 0) {
      items.push({
        id: 'push-pull',
        values: { push, pull, ratio: push > 0 ? round1(pull / push) : 0 },
        tone: pull < push ? 'watch' : 'good',
      });
    }

    const lowest = major.length > 0
      ? major.reduce((min, row) => (row.sets < min.sets ? row : min), major[0])
      : null;
    if (lowest && lowest.sets < WEEKLY_SETS_MIN) {
      items.push({
        id: 'neglected',
        muscle: lowest.muscle,
        values: { muscle: labelOf(lowest.muscle, 'en'), sets: lowest.sets },
        tone: 'watch',
      });
    } else if (lowest) {
      items.push({ id: 'no-neglected', values: {}, tone: 'good' });
    }
  }

  // Relative strength: context only, and only for a lift he actually entered.
  const weightKg = bodyWeightKg && bodyWeightKg > 0 ? bodyWeightKg : null;
  for (const liftId of CORE_LIFT_IDS as readonly CoreLiftId[]) {
    const lift = parseCoreLift(profile?.coreLifts?.[liftId]);
    const ratio = relativeStrength(lift, weightKg);
    if (!lift || ratio === null || !weightKg) continue;
    items.push({
      id: 'strength',
      values: {
        lift: liftId,
        ratio: round1(ratio),
        weight: `${round1(lift.weight)} ${lift.unit}`,
        bodyweight: `${bodyWeightInUnit(weightKg, lift.unit)} ${lift.unit}`,
        reps: lift.reps,
      },
      tone: 'neutral',
    });
  }

  const pushTotal = round1(weekly.filter((row) => PUSH_MUSCLES.includes(row.muscle)).reduce((n, row) => n + row.sets, 0));
  const pullTotal = round1(weekly.filter((row) => PULL_MUSCLES.includes(row.muscle)).reduce((n, row) => n + row.sets, 0));

  return {
    mode,
    loggedWeeks,
    sessionsInWindow,
    windowDays: FOCUS_WINDOW_DAYS,
    items,
    weeklySets: weekly,
    pushPull: mode === 'volume' && (pushTotal > 0 || pullTotal > 0)
      ? { push: pushTotal, pull: pullTotal, ratio: pushTotal > 0 ? round1(pullTotal / pushTotal) : null }
      : null,
    basis: {
      windowDays: FOCUS_WINDOW_DAYS,
      loggedWeeks,
      minLoggedWeeks: FOCUS_MIN_LOGGED_WEEKS,
      datedSets: workingSets,
      sessionsInWindow,
      usingEstimate,
    },
  };
}
