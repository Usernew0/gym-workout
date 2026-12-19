/**
 * Stamping when a set was performed.
 *
 * A logged set gets `performedAt` the first time it holds a value, and that stamp never
 * changes on an ordinary edit: correcting a weight or a rep count is not a new
 * performance. Clearing a set clears its stamp, so re-entering it later is a new
 * performance with a new time, not a resurrection of the old one.
 *
 * A set that already held values without a stamp is left without one. Those are imported
 * or legacy rows, and inventing a time for them would be exactly the guessing the body map
 * refuses to do.
 *
 * One exception, and it is the member's own act: while a session is running, a row he fills or
 * changes is work he is doing now, so it is stamped even though it already held values from the
 * sheet. Without this, overwriting an imported row during a workout never produced a date, and
 * today's training never reached the 7-day window. A row he did not touch is still left alone.
 */
import type { ExerciseLogEntry, SetLogEntry } from '../types.js';

export const setHasValues = (set?: SetLogEntry | null): boolean => {
  if (!set) return false;
  return [set.weight, set.reps, set.rpe, set.rir].some((value) => (value || '').trim() !== '');
};

/** The device's offset, in minutes east of UTC, at a given instant. */
export const offsetMinutesAt = (iso: string): number | undefined => {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return undefined;
  return -new Date(ms).getTimezoneOffset();
};

export interface StampOptions {
  /** A session is running: a changed row is work performed now, even if it held values before. */
  duringSession?: boolean;
}

const sameValues = (a?: SetLogEntry | null, b?: SetLogEntry | null): boolean =>
  (['weight', 'reps', 'rpe', 'rir'] as const).every(
    (field) => ((a?.[field] as string | undefined) || '').trim() === ((b?.[field] as string | undefined) || '').trim(),
  ) && (a?.unit || '') === (b?.unit || '');

const isValidStamp = (value?: string): boolean => {
  if (!value) return false;
  const ms = Date.parse(value);
  return Number.isFinite(ms);
};

/**
 * Apply the performed-at rules to one log entry.
 *
 * @param next     the entry the caller is about to save
 * @param previous the entry currently stored, used only to keep an existing stamp
 * @param nowIso   the stamp for a set that is being logged for the first time
 */
export function stampPerformedAt(
  next: ExerciseLogEntry,
  previous: ExerciseLogEntry | undefined | null,
  nowIso: string,
  options: StampOptions = {},
): ExerciseLogEntry {
  const nextSets = next.setEntries || [];
  if (nextSets.length === 0) return next;

  let changed = false;
  const stamped = nextSets.map((set, index) => {
    const before = previous?.setEntries?.[index];
    const holdsValue = setHasValues(set);

    if (!holdsValue) {
      if (set.performedAt === undefined && set.performedOffsetMinutes === undefined) return set;
      changed = true;
      const { performedAt: _drop, performedOffsetMinutes: _dropOffset, ...rest } = set;
      return rest;
    }

    if (isValidStamp(set.performedAt)) return set;

    if (isValidStamp(before?.performedAt)) {
      changed = true;
      // The stamp and its offset are kept together: correcting a weight is not a new performance.
      return before!.performedOffsetMinutes === undefined
        ? { ...set, performedAt: before!.performedAt }
        : { ...set, performedAt: before!.performedAt, performedOffsetMinutes: before!.performedOffsetMinutes };
    }

    // The set already held values before this save but never carried a stamp: an imported
    // or legacy row. Leave it unstamped instead of inventing a time for it — unless a session
    // is running and the values actually changed, which is work done now.
    if (setHasValues(before)) {
      if (!options.duringSession || sameValues(set, before)) return set;
      changed = true;
      const sessionOffset = offsetMinutesAt(nowIso);
      return sessionOffset === undefined
        ? { ...set, performedAt: nowIso }
        : { ...set, performedAt: nowIso, performedOffsetMinutes: sessionOffset };
    }

    changed = true;
    const offset = offsetMinutesAt(nowIso);
    return offset === undefined
      ? { ...set, performedAt: nowIso }
      : { ...set, performedAt: nowIso, performedOffsetMinutes: offset };
  });

  return changed ? { ...next, setEntries: stamped } : next;
}

/** ISO stamps per set, pipe-separated, for the export column. Empty sets export as an
 *  empty slot so the positions still line up with the set numbers. */
export const serializeSetTimes = (entry?: ExerciseLogEntry | null): string =>
  (entry?.setEntries || [])
    .map((set) => {
      if (!isValidStamp(set.performedAt)) return '';
      // The offset travels with the stamp as "@minutes east of UTC", so a re-imported plan keeps
      // the day each set was actually performed on instead of resolving it with a later offset.
      return Number.isFinite(set.performedOffsetMinutes)
        ? `${set.performedAt}@${set.performedOffsetMinutes}`
        : (set.performedAt as string);
    })
    .join(' | ');

/** Read the export column back. Anything that is not a date is skipped, never guessed. */
export const parseSetTimes = (raw: string): (string | null)[] =>
  (raw || '')
    .split(/[|\n]/)
    .map((part) => part.trim())
    .map((part) => (isValidStamp(part) ? new Date(Date.parse(part)).toISOString() : null));
