/**
 * When an exercise counts as done.
 *
 * The screen gives every set two columns: weight and reps. The member asked for the exercise to be
 * marked done when the weights row is complete, or the reps row is complete, or both — so the rule
 * is one column at a time, and the two together are the same answer rather than a third condition.
 *
 * Two consequences worth writing down, because both were the opposite before:
 *  - A row carrying only a weight (or only reps) counts toward its column, so a set logged with a
 *    weight and the reps still coming does not hold the exercise back.
 *  - A row with neither column filled is not complete, so a plan row the member never touched keeps
 *    the exercise open. That is what makes "complete" mean every row of the exercise.
 *
 * The superset strip counts held sets with the same rule (`heldSetCount`), so the strip and the tick
 * on the card it sits in can never disagree about how far the member has got.
 */
import type { SetLogEntry } from '../types.js';

/** True when every row of the exercise carries a value in this column. */
export function isColumnComplete(entries: SetLogEntry[], field: 'weight' | 'reps'): boolean {
  return entries.length > 0 && entries.every((row) => (row[field] || '').trim() !== '');
}

/** Done when either column is complete; both complete is the same answer. */
export function isExerciseComplete(entries: SetLogEntry[]): boolean {
  return isColumnComplete(entries, 'weight') || isColumnComplete(entries, 'reps');
}

/** How many rows hold a value in either column — the count the superset strip advances on. */
export function heldSetCount(entries: SetLogEntry[]): number {
  return entries.filter((row) => (row.weight || '').trim() !== '' || (row.reps || '').trim() !== '').length;
}
