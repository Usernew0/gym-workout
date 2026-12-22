/**
 * Training days, the streak, and the month in numbers.
 *
 * Everything here is arithmetic over sets the member actually logged, and four rules keep it
 * from claiming more than the record supports.
 *
 * 1. A set counts on the day it was performed, in the member's own timezone, using the stamp
 *    written when the set first held a value. A row with no stamp is an imported or legacy row:
 *    it is counted as undated and never placed on a guessed day.
 * 2. A warm-up is not training. A day of warm-ups only is not a training day, and warm-up
 *    volume is not volume.
 * 3. A streak is consecutive local days with at least one working set. Today not being logged
 *    yet does not break it, because the day is not over; a missed day does.
 * 4. A month is the member's calendar month, and the report names the first and last day it
 *    actually saw work, so an empty month cannot look like a busy one.
 */
import type { ExerciseLogEntry, SetLogEntry, WeightUnit, WorkoutPlan } from '../types.js';
import { parseSetsCount } from './sheetParser.js';
import { planAnchor, resolveEntryDate } from './setDates.js';

/** Minutes to add to UTC to get the member's local time, e.g. Cairo is 120. */
export type OffsetMinutes = number;

export interface TrainedDay {
  /** The local day, YYYY-MM-DD. */
  date: string;
  /** Working sets only: warm-ups are excluded here and everywhere below. */
  sets: number;
  /** Weight moved, in kilograms, for the working sets that carried a weight and reps. */
  volumeKg: number;
  /** How many different exercises were logged that day. */
  exercises: number;
}

/**
 * The local day a session places an entry on, or null when no session does.
 *
 * Only a real session counts. `resolveEntryDate` also knows how to fall back to a sheet week's
 * edit time; that fallback is imported history here, never a training day, so it is refused by
 * name rather than by accident.
 */
function sessionDateFor(
  plan: WorkoutPlan,
  exerciseId: string,
  week: string,
  entry: ExerciseLogEntry,
  offsetMinutes: OffsetMinutes,
): string | null {
  const day = (plan.exercises || []).find((exercise) => exercise.id === exerciseId)?.day;
  const resolved = resolveEntryDate(plan, day, week, entry, 'sequence-bound', planAnchor(plan));
  if (resolved.source !== 'session' && resolved.source !== 'session-late') return null;
  if (resolved.at === null) return null;
  return dayKeyOf(new Date(resolved.at).toISOString(), offsetMinutes);
}

export interface DayScan {
  days: TrainedDay[];
  /** Sets with a stamp that were counted, warm-ups excluded. */
  countedSets: number;
  /**
   * Working sets the app cannot place on a day: no stamp of their own and no session behind
   * them. This is imported history, and it is the same number the muscle chart reports as
   * imported, for the same plan, by the same rule (setDates.ts).
   */
  undatedSets: number;
  /** Warm-up sets seen, counted here only so the report can say they were left out. */
  warmupSets: number;
}

const LB_PER_KG = 2.2046226218;

const parseNumber = (value?: string): number => {
  const parsed = parseFloat((value || '').trim().replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
};

const round1 = (value: number): number => Math.round(value * 10) / 10;

/**
 * The local day an instant belongs to.
 *
 * The offset is passed in rather than read from the clock so a proof can pin it, and so the
 * caller decides whose midnight is meant.
 */
export function dayKeyOf(iso: string, offsetMinutes: OffsetMinutes): string | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const shifted = new Date(ms + offsetMinutes * 60_000);
  if (Number.isNaN(shifted.getTime())) return null;
  return shifted.toISOString().slice(0, 10);
}

/** Only a warm-up is not training. A drop set and a failure set are work, and an untyped set is work. */
export const isWorkingSet = (set: SetLogEntry): boolean =>
  (set.setType || 'working') !== 'warmup';

const setVolumeKg = (set: SetLogEntry, fallbackUnit: WeightUnit): number => {
  const weight = parseNumber(set.weight);
  const reps = parseNumber(set.reps);
  if (weight <= 0 || reps <= 0) return 0;
  const unit = set.unit || fallbackUnit;
  return unit === 'lbs' ? (weight * reps) / LB_PER_KG : weight * reps;
};

/**
 * Every logged set across a plan's weeks, grouped into local training days, newest first.
 *
 * `logs` is the plan's exerciseLogs: week key -> exercise id -> entry. The exercise id is only
 * used to count how many different exercises a day held.
 */
export function scanDays(
  logs: Record<string, Record<string, ExerciseLogEntry>> | undefined,
  offsetMinutes: OffsetMinutes,
  fallbackUnit: WeightUnit = 'kg',
  /** Days from work that is not on a plan, such as a free session. Omitted means plan work only. */
  extraDays: TrainedDay[] = [],
  /**
   * The plan those logs belong to, when the caller has it.
   *
   * It is what lets a set with no stamp of its own be dated by the session that trained its week
   * and day. Without it this scanner can only see the stamp, which is why the month card used to
   * call a session-dated set "imported" while the chart beside it counted that set as work on a
   * real day. Passing the plan is the fix: one rule, the one in setDates.ts.
   */
  plan?: WorkoutPlan,
): DayScan {
  const byDay = new Map<string, { sets: number; volumeKg: number; exercises: Set<string> }>();
  let countedSets = 0;
  let undatedSets = 0;
  let warmupSets = 0;

  const place = (date: string, sets: number, volumeKg: number, exerciseId: string) => {
    const bucket = byDay.get(date) || { sets: 0, volumeKg: 0, exercises: new Set<string>() };
    bucket.sets += sets;
    bucket.volumeKg += volumeKg;
    bucket.exercises.add(exerciseId);
    byDay.set(date, bucket);
  };

  for (const week of Object.keys(logs || {})) {
    const byExercise = logs?.[week] || {};
    for (const exerciseId of Object.keys(byExercise)) {
      const entry = byExercise[exerciseId];
      const sets = entry?.setEntries || [];
      /* An entry with no per-set rows is a sheet's own count ("3" in the sets column). It is one
         row, so it can only be placed by a session: otherwise it is imported history. */
      if (sets.length === 0) {
        /* A row with nothing in it is not a set: `parseSetsCount('')` answers 1, which would
           invent a set for every notes-only row. */
        const rawCount = (entry?.sets || '').trim();
        if (!rawCount) continue;
        const legacy = parseSetsCount(rawCount);
        if (legacy <= 0) continue;
        const date = plan ? sessionDateFor(plan, exerciseId, week, entry, offsetMinutes) : null;
        if (date === null) { undatedSets += legacy; continue; }
        countedSets += legacy;
        place(date, legacy, 0, exerciseId);
        continue;
      }
      /* The entry's own date, resolved once. Only a session places it: a sheet week's edit time
         is not a workout time, so an entry whose only date is that one stays imported. */
      let entryDate: string | null | undefined;
      const dateForEntry = (): string | null => {
        if (entryDate !== undefined) return entryDate;
        entryDate = plan ? sessionDateFor(plan, exerciseId, week, entry, offsetMinutes) : null;
        return entryDate;
      };
      for (const set of sets) {
        if (!isWorkingSet(set)) { warmupSets += 1; continue; }
        /* A row with no reps is not a completed set. The chart already refuses it; this scanner
           counted it as imported, which is why the month card could print 309 while the map
           beside it read 302 for the same plan. A row the member opened and left empty is not
           work, and it is not history either. */
        if (parseNumber(set.reps) <= 0) continue;
        if (!set.performedAt) {
          const date = dateForEntry();
          if (date === null) { undatedSets += 1; continue; }
          countedSets += 1;
          place(date, 1, setVolumeKg(set, fallbackUnit), exerciseId);
          continue;
        }
        // A set that carries the offset it was performed at is placed with that, not with the
        // reader's current one, so travel and daylight-saving changes cannot move it.
        const date = dayKeyOf(
          set.performedAt,
          Number.isFinite(set.performedOffsetMinutes) ? (set.performedOffsetMinutes as number) : offsetMinutes,
        );
        if (!date) { undatedSets += 1; continue; }
        countedSets += 1;
        place(date, 1, setVolumeKg(set, fallbackUnit), exerciseId);
      }
    }
  }

  // Work from outside the plan joins the day it was done, so a free session on a plan day adds to
  // that day instead of becoming a second one.
  for (const extra of extraDays) {
    const bucket = byDay.get(extra.date);
    if (!bucket) {
      byDay.set(extra.date, { sets: extra.sets, volumeKg: extra.volumeKg, exercises: new Set(['__free__']) });
      continue;
    }
    bucket.sets += extra.sets;
    bucket.volumeKg += extra.volumeKg;
    bucket.exercises.add('__free__');
  }

  const days = [...byDay.entries()]
    .map(([date, bucket]) => ({
      date,
      sets: bucket.sets,
      volumeKg: round1(bucket.volumeKg),
      exercises: bucket.exercises.size,
    }))
    .sort((a, b) => b.date.localeCompare(a.date));

  return { days, countedSets, undatedSets, warmupSets };
}

/** One day earlier, as a date string. Works across month and year ends. */
export function previousDay(dateISO: string): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d - 1));
  return shifted.toISOString().slice(0, 10);
}

export interface StreakResult {
  /** Consecutive days ending today, or ending yesterday when today has no sets yet. */
  current: number;
  /** The longest run in the whole record. */
  longest: number;
  /** True when today itself has work, which is what makes the current run "today's". */
  trainedToday: boolean;
  /** The first day of the current run, or null when there is none. */
  currentStart: string | null;
}

/**
 * The streak, in local days.
 *
 * A day with no work ends the run. Today is the exception: a member who has not trained yet
 * today has not missed a day, so the run is measured from yesterday and `trainedToday` says
 * which of the two it is. An empty record has a streak of zero, not one.
 */
export function streaks(days: TrainedDay[], todayISO: string): StreakResult {
  const trained = new Set(days.map((day) => day.date));
  const trainedToday = trained.has(todayISO);

  let current = 0;
  let cursor = trainedToday ? todayISO : previousDay(todayISO);
  while (trained.has(cursor)) {
    current += 1;
    cursor = previousDay(cursor);
  }
  const currentStart = current > 0
    ? new Date(Date.parse(`${cursor}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
    : null;

  const ascending = days.map((day) => day.date).sort((a, b) => a.localeCompare(b));
  let longest = 0;
  let run = 0;
  let previous: string | null = null;
  for (const date of ascending) {
    run = previous && previousDay(date) === previous ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = date;
  }

  return { current, longest, trainedToday, currentStart };
}

export interface MonthReport {
  /** The month asked for, YYYY-MM. */
  month: string;
  /** Days with at least one working set. */
  trainedDays: number;
  workingSets: number;
  volumeKg: number;
  /** The first and last day of the month that saw work, or null for an empty month. */
  firstDay: string | null;
  lastDay: string | null;
  /** Imported sets in the whole record: no stamp and no session, so no month can hold them. */
  undatedSets: number;
  warmupSets: number;
}

/** Is this a real YYYY-MM? */
export function isMonthKey(value: string): boolean {
  if (!/^\d{4}-\d{2}$/.test(value)) return false;
  const month = Number(value.slice(5, 7));
  return month >= 1 && month <= 12;
}

/**
 * The month in numbers. Only days inside the month count, and an empty month reports zeros
 * with no first or last day, so it cannot be mistaken for a month with work in it.
 */
export function monthReport(scan: DayScan, month: string): MonthReport {
  const inMonth = isMonthKey(month) ? scan.days.filter((day) => day.date.startsWith(`${month}-`)) : [];
  const dates = inMonth.map((day) => day.date).sort((a, b) => a.localeCompare(b));
  return {
    month,
    trainedDays: inMonth.length,
    workingSets: inMonth.reduce((sum, day) => sum + day.sets, 0),
    volumeKg: round1(inMonth.reduce((sum, day) => sum + day.volumeKg, 0)),
    firstDay: dates.length > 0 ? dates[0] : null,
    lastDay: dates.length > 0 ? dates[dates.length - 1] : null,
    undatedSets: scan.undatedSets,
    warmupSets: scan.warmupSets,
  };
}

/**
 * Today, as the device's own clock sees it: YYYY-MM-DD in local time.
 *
 * This is the same day the app's water counter uses, so the streak and the rest of the screen
 * agree about what day it is. The offset used to place past sets is the device's current one,
 * which is right except across a daylight-saving change: a set performed before the change is
 * placed with today's offset, and near midnight that can be an hour out.
 */
export function localDateKey(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** The device's current offset in minutes east of UTC, the same convention scanDays takes. */
export const localOffsetMinutes = (now: Date = new Date()): number => -now.getTimezoneOffset();

/** The month a date falls in, YYYY-MM. */
export const monthOf = (dateISO: string): string => dateISO.slice(0, 7);
