/**
 * What a progress card is allowed to say about a change.
 *
 * Two separate questions, and the card used to answer only the second:
 *  - is there anything in this window at all? With nothing logged, "−100%" against a period
 *    that had data reads as a collapse rather than as an empty week.
 *  - is there a period before this one to compare with? With no baseline, a change has no
 *    meaning and the card says so instead of printing a number.
 *
 * A change is printed only when both answers are yes.
 */
import { changePercent } from './exerciseCatalog/aggregate.js';

export interface PeriodFigures {
  workouts: number;
  volumeKg: number;
  sets: number;
}

/** True when the window holds anything a member would recognise as work. */
export function periodHasData(period: PeriodFigures): boolean {
  return period.sets > 0 || period.volumeKg > 0 || period.workouts > 0;
}

/**
 * The percentage a card shows, or null when there is nothing honest to show.
 *
 * Null is what makes the card print its dash: no data in this window, or no earlier period
 * to compare against.
 */
export function cardChange(
  hasData: boolean,
  hasPrevious: boolean,
  nowValue: number,
  beforeValue: number,
): number | null {
  if (!hasData || !hasPrevious) return null;
  return changePercent(nowValue, beforeValue);
}
