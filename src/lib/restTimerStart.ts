/**
 * When a rest timer has earned the right to start.
 *
 * The timer is meant to follow a set the member just finished. The commit that saves sets runs
 * for every change to an exercise — a corrected weight, a deleted row, a note typed and undone,
 * a flush when they leave the tab — so "the exercise has a logged set" is not the same question as
 * "a set was just finished". Asking the first question started the timer for an edit to a set that
 * had been logged days ago, and named the last set in the row rather than the one that changed.
 *
 * So the rule is the difference between what was stored and what is being stored: a set counts as
 * finished when it carries both a weight and a rep count, and the timer starts only when that count
 * goes up. An edit, a deletion, a re-save of the same numbers, or opening a card and closing it
 * again all leave the count where it was, and none of them start anything.
 */
import type { SetLogEntry } from '../types.js';

/** A set the member actually did: it has both a weight and a rep count. */
export const isFinishedSet = (row: SetLogEntry | null | undefined): boolean =>
  Boolean(row) && (row?.weight || '').trim() !== '' && (row?.reps || '').trim() !== '';

/** How many finished sets a list holds. */
export const finishedSetCount = (entries: SetLogEntry[] | null | undefined): number =>
  (entries || []).filter(isFinishedSet).length;

/** Whether this save finished a set that was not finished before. */
export function finishedASet(
  previous: SetLogEntry[] | null | undefined,
  next: SetLogEntry[] | null | undefined
): boolean {
  return finishedSetCount(next) > finishedSetCount(previous);
}

/**
 * The index of the last finished set in the row being saved, or -1.
 *
 * The timer names the set it belongs to, so this is the set the timer is started for: the last one
 * in the row that carries numbers, which is the set the member has just come off.
 */
export const lastFinishedSetIndex = (entries: SetLogEntry[] | null | undefined): number =>
  [...(entries || [])].reverse().findIndex(isFinishedSet) === -1
    ? -1
    : (entries || []).length - 1 - [...(entries || [])].reverse().findIndex(isFinishedSet);
