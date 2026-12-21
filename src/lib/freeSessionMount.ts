/**
 * What the app hands the free-session card.
 *
 * The card takes a writer and a streak line, and both are decided here rather than inside the card,
 * so the screen stays a screen and this stays provable. The covered-day sentence is driven by the
 * plan's own logged days: a session recorded on a day the plan already covers adds to that day, and
 * one recorded on a day the plan does not cover is the day itself.
 */
import { scanDays, type DayScan, type TrainedDay } from './streak.js';
import { summariseSession, type FreeSession } from './freeSession.js';
import type { FreeSessionWriter } from './freeSessionWriter.js';
import type { ExerciseLogEntry, WeightUnit, WorkoutPlan } from '../types.js';

export interface FreeSessionMountInput {
  planLogs: Record<string, Record<string, ExerciseLogEntry>> | undefined;
  offsetMinutes: number;
  unit: WeightUnit;
  /** Whether work outside the plan counts for the streak. The current answer is yes. */
  countsForStreak: boolean;
  /**
   * The plan those logs belong to. Optional so a caller with only logs still works, but a member
   * surface should pass it: without it a set that only a session can date is counted as imported,
   * which is the disagreement the audit found between the month card and the chart.
   */
  plan?: WorkoutPlan;
}

export interface FreeSessionMountProps {
  streak: { counts: boolean; dayAlreadyTrained: boolean };
  writer: FreeSessionWriter;
}

/** The plan's own days, from the same scanner the streak card uses. */
export function planDayScan(input: Pick<FreeSessionMountInput, 'planLogs' | 'offsetMinutes' | 'unit' | 'plan'>): DayScan {
  return scanDays(input.planLogs, input.offsetMinutes, input.unit, [], input.plan);
}

/**
 * The days the saved free sessions cover, ready to join the plan's own days.
 *
 * A session with no working set is not a session. If every set failed the loader's check it
 * contributes nothing here, so a card that shows nothing cannot move the streak.
 */
export function trainedDaysFromSessions(sessions: FreeSession[], unit: WeightUnit): TrainedDay[] {
  return sessions.flatMap((session) => {
    const summary = summariseSession(session, unit);
    if (summary.workingSets === 0) return [];
    return [{ date: session.date, sets: summary.workingSets, volumeKg: summary.volumeKg, exercises: summary.exercises }];
  });
}

/**
 * One scan over the plan's days and the free sessions' days.
 *
 * The card's sentence and the streak's number both read this, so they cannot disagree: a session
 * the sentence promises counts is a day the run crosses, and a session the card shows nothing for
 * is a day it does not.
 */
export function freeDayScan(sessions: FreeSession[], input: FreeSessionMountInput): DayScan {
  return scanDays(
    input.planLogs,
    input.offsetMinutes,
    input.unit,
    trainedDaysFromSessions(sessions, input.unit),
    input.plan,
  );
}

/**
 * The two props the card needs, for one session.
 *
 * `dayAlreadyTrained` is read from the plan's logged days, so the sentence the member sees before
 * saving is a fact about their plan and not something the caller has to remember to pass.
 */
export function freeSessionCardProps(
  session: FreeSession,
  input: FreeSessionMountInput,
  writer: FreeSessionWriter,
  /** What the loader returned. The session being recorded is not counted as its own day's work. */
  sessions: FreeSession[] = [],
  scan: DayScan = freeDayScan(sessions.filter((row) => row.id !== session.id), input),
): FreeSessionMountProps {
  return {
    streak: {
      counts: input.countsForStreak,
      dayAlreadyTrained: scan.days.some((day) => day.date === session.date),
    },
    writer,
  };
}
