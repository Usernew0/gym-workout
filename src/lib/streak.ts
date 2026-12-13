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
import type { ExerciseLogEntry, SetLogEntry, WeightUnit } from '../types.js';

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

export interface DayScan {
  days: TrainedDay[];
  /** Sets with a stamp that were counted, warm-ups excluded. */
  countedSets: number;
  /** Working sets with no stamp: imported or legacy rows, never assigned to a day. */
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
): DayScan {
  const byDay = new Map<string, { sets: number; volumeKg: number; exercises: Set<string> }>();
  let countedSets = 0;
  let undatedSets = 0;
  let warmupSets = 0;

  for (const week of Object.keys(logs || {})) {
    const byExercise = logs?.[week] || {};
    for (const exerciseId of Object.keys(byExercise)) {
      for (const set of byExercise[exerciseId]?.setEntries || []) {
        if (!isWorkingSet(set)) { warmupSets += 1; continue; }
        if (!set.performedAt) { undatedSets += 1; continue; }
        // A set that carries the offset it was performed at is placed with that, not with the
        // reader's current one, so travel and daylight-saving changes cannot move it.
        const date = dayKeyOf(
          set.performedAt,
          Number.isFinite(set.performedOffsetMinutes) ? (set.performedOffsetMinutes as number) : offsetMinutes,
        );
        if (!date) { undatedSets += 1; continue; }
        countedSets += 1;
        const bucket = byDay.get(date) || { sets: 0, volumeKg: 0, exercises: new Set<string>() };
        bucket.sets += 1;
        bucket.volumeKg += setVolumeKg(set, fallbackUnit);
        bucket.exercises.add(exerciseId);
        byDay.set(date, bucket);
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
  /** Undated sets in the whole record, which the report cannot place in any month. */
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
