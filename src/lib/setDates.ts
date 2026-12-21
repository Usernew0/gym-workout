/**
 * When a set was done: the one rule every counter uses.
 *
 * It lived inside the muscle chart's aggregate, which meant the streak and the plan totals each
 * grew their own weaker version. The audit found the result on one screen: the chart said 302
 * imported sets and the month card beside it said 312, because the streak refused a session
 * date the chart accepted. The rule is here once, and every surface asks this file.
 *
 * A set's date comes from, in order:
 *   1. the set's own recorded performance time, when it has a real one;
 *   2. the session that trained that plan week and day, when exactly one session did;
 *   3. nothing. A sheet's week edit time is not a workout time, so a set with only that is
 *      imported history: volume the member did, on no day the app can name.
 */
import type { ExerciseLogEntry, WorkoutPlan } from '../types.js';

export const DAY_MS = 24 * 60 * 60 * 1000;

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

export type EditDatePolicy = 'sequence-bound' | 'calendar-clamp' | 'exclude' | 'trust';

export const parseIso = (value?: string): number | null => {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
};

/** `w3` -> 2. Anything else has no week position and cannot be bounded. */
export const weekIndex = (weekKey: string): number | null => {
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
export const planAnchor = (plan: WorkoutPlan): number | null => {
  const sessionDates = (plan.sessions || [])
    .map((session) => parseIso(session.startedAt))
    .filter((value): value is number => value !== null);
  if (sessionDates.length > 0) return Math.min(...sessionDates);
  return parseIso(plan.createdAt);
};

/** End of the plan week a set is filed under, measured from the plan anchor. */
export const weekEnd = (plan: WorkoutPlan, weekKey: string, anchor: number | null): number | null => {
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
export function laterWeekBound(plan: WorkoutPlan, weekKey: string): number | null {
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

export interface ResolvedDate {
  at: number | null;
  source: SetDateSource;
  clamped: boolean;
}

/**
 * The date one week's log entry belongs to, or null when the app cannot tell.
 * A single matching session is accepted; several sessions on that plan day are
 * ambiguous, so the entry stays undated rather than borrowing the wrong one.
 */
export function resolveEntryDate(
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

