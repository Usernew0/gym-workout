/**
 * What the app hands the free-session card.
 *
 * The card takes a writer and a streak line, and both are decided here rather than inside the card,
 * so the screen stays a screen and this stays provable. The covered-day sentence is driven by the
 * plan's own logged days: a session recorded on a day the plan already covers adds to that day, and
 * one recorded on a day the plan does not cover is the day itself.
 */
import { scanDays, type DayScan } from './streak';
import type { FreeSession } from './freeSession';
import type { FreeSessionWriter } from './freeSessionWriter';
import type { ExerciseLogEntry, WeightUnit } from '../types';

export interface FreeSessionMountInput {
  planLogs: Record<string, Record<string, ExerciseLogEntry>> | undefined;
  offsetMinutes: number;
  unit: WeightUnit;
  /** Whether work outside the plan counts for the streak. The current answer is yes. */
  countsForStreak: boolean;
}

export interface FreeSessionMountProps {
  streak: { counts: boolean; dayAlreadyTrained: boolean };
  writer: FreeSessionWriter;
}

/** The plan's own days, from the same scanner the streak card uses. */
export function planDayScan(input: Pick<FreeSessionMountInput, 'planLogs' | 'offsetMinutes' | 'unit'>): DayScan {
  return scanDays(input.planLogs, input.offsetMinutes, input.unit);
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
  scan: DayScan = planDayScan(input),
): FreeSessionMountProps {
  return {
    streak: {
      counts: input.countsForStreak,
      dayAlreadyTrained: scan.days.some((day) => day.date === session.date),
    },
    writer,
  };
}
