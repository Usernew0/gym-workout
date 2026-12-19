/**
 * The focus panel's reasoning: what to work on next, and the reason each line is there.
 *
 * The rule this module exists to keep: the app says nothing about a specific muscle until
 * it has enough of the member's own logged work to say it with a straight face. Four weeks
 * is the floor. Below that the honest answer is coverage, not a target: train the whole
 * body two or three times a week, with the two patterns beginners skip (the hinge, and
 * pulling) called out by name. That is guidance, not a verdict on his body.
 *
 * Coverage is for the member with no programme. A member who uploaded or follows his own
 * programme is never told to cover the whole body, to add a hinge, or to pull more: those
 * are rules for someone choosing a plan, and he has already chosen one. For him the panel
 * reads his own programme instead: how many of its weeks he actually trained, which muscles
 * the programme covers and which large groups it never lists, and (once four weeks are
 * logged) the weekly sets per muscle against the 10-20 landmark.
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
import { MUSCLES, MUSCLE_BY_ID } from './taxonomy.js';
import { aggregateMuscleFocus } from './aggregate.js';
import type { MuscleFocusSummary } from './aggregate.js';
import { matchExercise } from './catalog.js';
import { CORE_LIFT_IDS, bodyWeightInUnit, parseCoreLift, relativeStrength } from '../trainingProfile.js';
import type { CoreLiftId, TrainingProfile } from '../trainingProfile.js';

/** Weekly working sets a large muscle group is usually given. Reported, not enforced. */
export const WEEKLY_SETS_MIN = 10;
/** Below this many logged sets in a window, the app will not name a weak or neglected group:
 *  a session or two is not a period, and a verdict drawn from it is a guess in a chart's
 *  clothing. */
export const MIN_SETS_TO_JUDGE = 10;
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
  | 'programme-adherence'
  | 'programme-not-uploaded'
  | 'programme-covered'
  | 'programme-missing'
  | 'programme-covers-all'
  | 'programme-unmapped'
  | 'programme-volume-later'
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
  /** Several muscles named in one line. The panel prints their names in his own language. */
  muscles?: MuscleId[];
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
  /**
   * Which rules the panel is allowed to use:
   *   - `programme`: he follows a written programme, so his programme is the subject and
   *     the generic coverage rules are never shown;
   *   - `volume`: no programme, four weeks or more logged, so the numbers speak;
   *   - `coverage`: no programme and too little history, so it is guidance only.
   */
  mode: 'programme' | 'volume' | 'coverage';
  /** Distinct weeks that hold at least one real session or one performed set. History span. */
  loggedWeeks: number;
  /** Sessions started inside the window. The header states this, never a week count that
   *  the window cannot contain. */
  sessionsInWindow: number;
  windowDays: number;
  items: FocusItem[];
  weeklySets: FocusWeeklyRow[];
  pushPull: { push: number; pull: number; ratio: number | null } | null;
  /** His own programme, read from the plan itself. Null when he follows none. */
  programme: ProgrammeInfo | null;
  basis: {
    windowDays: number;
    loggedWeeks: number;
    minLoggedWeeks: number;
    datedSets: number;
    sessionsInWindow: number;
    usingEstimate: boolean;
  };
}

/** One week of his programme, as the app can actually see it. */
export interface ProgrammeWeek {
  weekKey: string;
  /** Exercises with a tick or with logged sets that week. */
  done: number;
  /** Exercises the plan lists. */
  total: number;
  pct: number;
  /** True when the week holds a session or a logged set: a week he reached. */
  trained: boolean;
}

/** What his own programme says, independent of how much of it he has done. */
export interface ProgrammeInfo {
  planId: string;
  title: string;
  weeksPlanned: number;
  /** Weeks he actually reached: a session started or a set logged. */
  weeksTrained: number;
  perWeek: ProgrammeWeek[];
  /** Mean share of the week's exercises done, over the weeks he reached. */
  adherencePct: number;
  /** Muscles the programme trains as the main muscle of at least one exercise. */
  coveredMuscles: MuscleId[];
  /** Large groups no exercise in the programme trains as its main muscle. */
  missingMuscles: MuscleId[];
  /** Exercises in the plan that the catalogue cannot place, so their muscle is unknown. */
  unmappedExercises: number;
  mappedExercises: number;
}

/**
 * One of the three lines under the map on the progress tab. Three, always: a line that
 * cannot be answered says so rather than disappearing and leaving the member counting rows.
 */
export interface ProgressHeadline {
  /** Which of the three rows this is. The label never changes; the sentence may. */
  label: 'improved' | 'neglected' | 'focusNext' | 'notYet' | 'held';
  /** The copy to print. Several ids share a label, so a row can say it has nothing to report. */
  id: ProgressItemId;
  values: Record<string, string | number>;
  muscle?: MuscleId;
  tone: 'neutral' | 'watch' | 'good';
}

export type ProgressItemId =
  | 'improved'
  | 'improved-none'
  | 'improved-nobaseline'
  | 'neglected'
  | 'neglected-none'
  | 'neglected-nodata'
  | 'focus-next'
  | 'focus-next-early'
  | 'focus-next-thin'
  | 'focus-next-none';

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
        /* A week whose sets carry no performedAt is still a week he trained: the entry's own
           updatedAt is the date the plan holds for it, and the aggregate dates those sets the
           same way. Counting them here keeps "weeks logged" in step with the cards instead of
           reading zero history for a member whose logs came from a sheet. */
        const hasWork = (entry?.setEntries ?? []).some(
          (set) => String(set?.reps ?? '').trim() !== '' && String(set?.weight ?? '').trim() !== ''
        );
        if (hasWork) {
          const key = mondayKey(entry?.updatedAt);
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
 * The plan the panel reads as "his programme": the first plan that actually lists exercises.
 * A plan with no exercises is an empty sheet, not a programme, and must not switch the panel
 * into programme mode on its own.
 */
export function pickProgrammePlan(plans: WorkoutPlan[]): WorkoutPlan | null {
  for (const plan of plans) {
    if (plan && (plan.exercises?.length ?? 0) > 0) return plan;
  }
  return null;
}

/**
 * His programme as data: the weeks it lists, what he actually ticked or logged in each, and
 * the muscles its exercises are built on. Nothing here is inferred from the catalogue beyond
 * the exercise's own main muscle; an exercise the catalogue cannot place is counted as
 * unknown rather than guessed, so a coverage claim can never rest on a guess.
 */
export function programmeInfo(plan: WorkoutPlan, index: CatalogIndex): ProgrammeInfo {
  const exercises = plan.exercises ?? [];
  const total = exercises.length;
  const planned = Math.max(1, plan.weeks || 1);
  // A plan may hold logs past its stated week count; those weeks are his programme too.
  const loggedKeys = Object.keys(plan.exerciseLogs ?? {});
  const highest = loggedKeys.reduce((max, key) => {
    const match = /^w(\d+)$/i.exec(key.trim());
    return match ? Math.max(max, parseInt(match[1], 10)) : max;
  }, planned);
  const weekKeys = Array.from({ length: highest }, (_, i) => `w${i + 1}`);

  const perWeek: ProgrammeWeek[] = weekKeys.map((weekKey) => {
    const ticks = new Set(plan.progress?.[weekKey] ?? []);
    const logs = plan.exerciseLogs?.[weekKey] ?? {};
    const logged = new Set(Object.keys(logs).filter((id) => (logs[id]?.setEntries?.length ?? 0) > 0));
    const done = exercises.filter((exercise) => ticks.has(exercise.id) || logged.has(exercise.id)).length;
    const session = (plan.sessions ?? []).some((entry) => (entry.weekKey || '').trim() === weekKey);
    return {
      weekKey,
      done,
      total,
      pct: total > 0 ? Math.round((done / total) * 100) : 0,
      trained: done > 0 || session,
    };
  });

  const reached = perWeek.filter((week) => week.trained);
  const doneTotal = reached.reduce((sum, week) => sum + week.done, 0);
  const plannedTotal = reached.reduce((sum, week) => sum + week.total, 0);
  const adherencePct = plannedTotal > 0 ? Math.round((doneTotal / plannedTotal) * 100) : 0;

  const covered = new Set<MuscleId>();
  let mappedExercises = 0;
  let unmappedExercises = 0;
  for (const exercise of exercises) {
    const match = matchExercise(index, exercise?.name);
    // "Not in the catalogue" is only true when there is no entry at all. An entry that exists
    // but has not been reviewed yet is in the catalogue; its muscles are simply not counted
    // until someone reviews it, so it must not be reported as a name the app does not know.
    if (match.status === 'unmapped') {
      unmappedExercises += 1;
      continue;
    }
    if (match.entry.review.status !== 'reviewed') continue;
    mappedExercises += 1;
    covered.add(match.entry.primary.muscle);
  }
  const coveredMuscles = MUSCLES.filter((muscle) => covered.has(muscle.id)).map((muscle) => muscle.id);
  const missingMuscles = MAJOR_MUSCLES.filter((muscle) => !covered.has(muscle));

  return {
    planId: plan.id,
    title: plan.title,
    weeksPlanned: planned,
    weeksTrained: reached.length,
    perWeek,
    adherencePct,
    coveredMuscles,
    missingMuscles,
    unmappedExercises,
    mappedExercises,
  };
}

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
  const volumeReady = loggedWeeks >= FOCUS_MIN_LOGGED_WEEKS && workingSets > 0;

  /* His programme decides which rules may speak. A member who follows one is never told to
     cover the whole body or to add a hinge: his programme is the subject, and the app reads
     it instead of replacing it.

     His own answer comes first. "No programme" means the generic rules, even when a sheet he
     does not follow is sitting on his account. With no answer at all, a plan that lists
     exercises is a programme: that is the case he complained about, and assuming otherwise
     is what put beginner rules in front of a member who had already uploaded his own work. */
  const programmePlan = pickProgrammePlan(plans);
  const followsProgramme = profile?.programme === 'following'
    || (profile?.programme !== 'none' && Boolean(programmePlan));
  const programme = programmePlan ? programmeInfo(programmePlan, index) : null;
  const mode: FocusResult['mode'] = followsProgramme ? 'programme' : volumeReady ? 'volume' : 'coverage';
  const items: FocusItem[] = [];
  const weekly = volumeReady ? setsPerWeek(summary) : [];

  if (mode === 'programme') {
    if (usingEstimate) items.push({ id: 'estimate-note', values: {}, tone: 'neutral' });

    if (!programme) {
      // He says he follows one, but no plan with exercises is on his account yet.
      items.push({ id: 'programme-not-uploaded', values: {}, tone: 'neutral' });
    } else {
      items.push({
        id: 'programme-adherence',
        values: {
          title: programme.title,
          trained: programme.weeksTrained,
          planned: programme.weeksPlanned,
          pct: programme.adherencePct,
        },
        tone: programme.weeksTrained === 0 ? 'neutral' : programme.adherencePct >= 80 ? 'good' : 'watch',
      });

      if (programme.mappedExercises > 0) {
        items.push({
          id: 'programme-covered',
          values: {
            count: programme.coveredMuscles.length,
          },
          muscles: programme.coveredMuscles,
          tone: 'neutral',
        });
      }

      if (programme.unmappedExercises > 0) {
        // Coverage cannot be claimed for an exercise the catalogue cannot place, so the gap
        // line below is replaced by this one instead of naming muscles on a guess.
        items.push({
          id: 'programme-unmapped',
          values: { unmapped: programme.unmappedExercises, total: programme.mappedExercises + programme.unmappedExercises },
          tone: 'neutral',
        });
      } else if (programme.missingMuscles.length > 0) {
        items.push({
          id: 'programme-missing',
          values: {
            count: programme.missingMuscles.length,
          },
          muscles: programme.missingMuscles,
          tone: 'watch',
        });
      } else if (programme.mappedExercises > 0) {
        items.push({ id: 'programme-covers-all', values: {}, tone: 'good' });
      }
    }

    if (volumeReady) {
      pushVolumeItems(items, summary, weekly, usingEstimate);
    } else {
      items.push({
        id: 'programme-volume-later',
        values: { weeks: loggedWeeks, min: FOCUS_MIN_LOGGED_WEEKS, days: FOCUS_WINDOW_DAYS },
        tone: 'neutral',
      });
    }
  } else if (mode === 'coverage') {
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
    items.push({ id: 'no-programme-start', values: {}, tone: 'neutral' });
  } else {
    pushVolumeItems(items, summary, weekly, usingEstimate);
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
    pushPull: volumeReady && (pushTotal > 0 || pullTotal > 0)
      ? { push: pushTotal, pull: pullTotal, ratio: pushTotal > 0 ? round1(pullTotal / pushTotal) : null }
      : null,
    programme,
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

/**
 * The readings that only exist once there is enough of his own work to read: weekly sets
 * per muscle against the landmark, the push:pull balance and the most neglected group.
 * Shared by the programme panel and the no-programme volume panel so both say it once.
 */
function pushVolumeItems(
  items: FocusItem[],
  summary: MuscleFocusSummary,
  weekly: FocusWeeklyRow[],
  usingEstimate: boolean,
): void {
  if (usingEstimate) items.push({ id: 'estimate-note', values: {}, tone: 'neutral' });

  const totalWeekly = round1(summary.totals.workingSets / (FOCUS_WINDOW_DAYS / 7));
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

/**
 * The three lines under the map on the progress tab: what improved, what was neglected, and
 * what to focus on next week. Read from the same summary the map is drawn from, so a line can
 * never contradict the picture above it.
 *
 * Three lines, always. When a line has nothing to report it says that instead of vanishing,
 * because a list that changes length is how a member loses the row he was reading.
 */
export function buildProgressHeadlines(
  summary: MuscleFocusSummary,
  loggedWeeks: number,
): ProgressHeadline[] {
  const weeks = Math.max(1, summary.windowDays / 7);
  const weeklyOf = (muscle: MuscleId) => {
    const row = summary.muscles.find((entry) => entry.muscle === muscle);
    return row ? round1(row.estimated / weeks) : 0;
  };
  const major = MAJOR_MUSCLES.map((muscle) => ({
    muscle,
    estimated: summary.muscles.find((row) => row.muscle === muscle)?.estimated ?? 0,
    change: summary.muscles.find((row) => row.muscle === muscle)?.changeSets ?? 0,
    weekly: weeklyOf(muscle),
  }));

  const headlines: ProgressHeadline[] = [];

  // Improved: the muscle that gained the most on the window before this one. A gain needs a
  // baseline: a muscle that had nothing last week and has work this week has not improved,
  // it has started, and calling that an improvement would flatter the first week of anyone.
  const gained = summary.period.hasPrevious
    ? [...summary.muscles]
      .filter((row) => row.previousEstimated > 0 && row.changeSets > 0 && row.estimated > 0)
      .sort((a, b) => b.changeSets - a.changeSets)[0]
    : undefined;
  if (gained) {
    headlines.push({
      label: 'improved',
      id: 'improved',
      muscle: gained.muscle,
      values: { sets: gained.estimated, change: gained.changeSets, unit: 'sets' },
      tone: 'good',
    });
  } else if (summary.period.hasPrevious) {
    // There is a period to compare with and nothing went up: that is a result, not a gap.
    headlines.push({
      label: 'held',
      id: 'improved-none',
      values: { days: summary.windowDays },
      tone: 'neutral',
    });
  } else {
    headlines.push({
      label: 'notYet',
      id: 'improved-nobaseline',
      values: { days: summary.windowDays },
      tone: 'neutral',
    });
  }

  // Neglected: the large group with the least work in the window. Three sets is the floor
  // below which calling it neglected is fair; above it, nothing is being neglected.
  const lowest = [...major].sort((a, b) => a.estimated - b.estimated)[0];
  if (summary.totals.workingSets === 0) {
    // No work in the window at all: nothing can be called neglected on the strength of it.
    headlines.push({ label: 'notYet', id: 'neglected-nodata', values: { days: summary.windowDays }, tone: 'neutral' });
  } else if (summary.totals.workingSets < MIN_SETS_TO_JUDGE) {
    // A handful of sets in the window is not a period you can name a weak group from.
    headlines.push({
      label: 'notYet',
      id: 'neglected-thin',
      values: { sets: summary.totals.workingSets, min: MIN_SETS_TO_JUDGE, days: summary.windowDays },
      tone: 'neutral',
    });
  } else if (lowest && lowest.estimated < 3) {
    headlines.push({
      label: 'neglected',
      id: 'neglected',
      muscle: lowest.muscle,
      values: { sets: lowest.estimated, unit: 'sets' },
      tone: 'watch',
    });
  } else {
    headlines.push({ label: 'neglected', id: 'neglected-none', values: {}, tone: 'good' });
  }

  // Focus next week: with four weeks of history the landmark decides; without it, the app
  // names the least-trained large group and says that is all it can tell him yet.
  if (loggedWeeks >= FOCUS_MIN_LOGGED_WEEKS && summary.totals.workingSets > 0) {
    const gap = [...major].sort((a, b) => (WEEKLY_SETS_MIN - b.weekly) - (WEEKLY_SETS_MIN - a.weekly))[0];
    if (gap && gap.weekly < WEEKLY_SETS_MIN) {
      headlines.push({
        label: 'focusNext',
        id: 'focus-next',
        muscle: gap.muscle,
        values: { sets: gap.weekly, min: WEEKLY_SETS_MIN, unit: 'sets' },
        tone: 'watch',
      });
    } else {
      headlines.push({ label: 'focusNext', id: 'focus-next-none', values: { min: WEEKLY_SETS_MIN }, tone: 'good' });
    }
  } else {
    const lowestMajor = [...major].sort((a, b) => a.estimated - b.estimated)[0];
    // The same floor as the neglected row: below it, naming a group to build next week is a
    // guess dressed as advice.
    if (lowestMajor && lowestMajor.estimated < 3 && summary.totals.workingSets >= MIN_SETS_TO_JUDGE) {
      headlines.push({
        label: 'focusNext',
        id: 'focus-next-early',
        muscle: lowestMajor.muscle,
        values: { sets: lowestMajor.estimated, min: WEEKLY_SETS_MIN, unit: 'sets' },
        tone: 'watch',
      });
    } else {
      headlines.push({
        label: 'notYet',
        id: summary.totals.workingSets > 0 ? 'focus-next-thin' : 'focus-next-none',
        values: { min: WEEKLY_SETS_MIN },
        tone: 'neutral',
      });
    }
  }

  return headlines;
}
