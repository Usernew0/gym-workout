/**
 * A workout that is not on any plan.
 *
 * The member is in the gym, the sheet says bench press, and they want to log it without
 * creating a plan first. This module is that session: what it holds, what it may claim, and
 * what it refuses to guess.
 *
 * Four rules.
 *
 * 1. A session is dated by the member's own day, and carries its own start and end. How long it
 *    took is only reported when both ends exist and the end is after the start; the gap between
 *    the first and last set is not a duration, it is a guess.
 * 2. A warm-up is logged and kept, and it is not work: it is not in the set count or the volume.
 * 3. An exercise that is not in the catalogue is kept under the name the member typed and
 *    reported as unmatched, never folded into the nearest catalogue entry.
 * 4. A session with no working set is not a session. It is not saved and not counted.
 */
import type { SetLogEntry, WeightUnit } from '../types.js';
import type { TrainedDay } from './streak.js';

const LB_PER_KG = 2.2046226218;
const round1 = (value: number): number => Math.round(value * 10) / 10;

/** The fields the loader's own check can fault on. The reason stays on the set, for the admin panel. */
export type SetFault = 'weight' | 'reps' | 'rpe' | 'rir' | 'unit';

/** A set as it comes back from the loader: it may carry the reason the check set it aside. */
export interface FreeSessionSet extends SetLogEntry {
  excludedReason?: SetFault;
}

export interface FreeSessionExercise {
  /** Stable id inside the session. */
  id: string;
  /** What the member calls it, which is what the screen shows. */
  name: string;
  /** The catalogue entry it was matched to, when it was matched at all. */
  catalogueId?: string;
  sets: FreeSessionSet[];
}

export interface FreeSession {
  id: string;
  /** The member's local day, YYYY-MM-DD. */
  date: string;
  /** When the session was started and finished, ISO. Both are optional and neither is inferred. */
  startedAt?: string;
  endedAt?: string;
  title?: string;
  note?: string;
  exercises: FreeSessionExercise[];
  updatedAt?: string;
}

/**
 * A saved set the display leaves out, with the reason.
 *
 * One field, one meaning: this is only for sets that are not shown. A warm-up is shown and is its
 * own quantity in the summary, so it is never one of these. The reasons come from this module's
 * own bounds check: they are named rather than collapsed into one number, because an admin has to
 * be able to tell a weight that is not positive from an rpe outside its range.
 */
export interface ExcludedSet {
  exerciseId: string;
  exerciseName: string;
  setNumber: number;
  /**
   * `'incomplete'` for a row with nothing in it, otherwise the field the loader's check faulted on.
   * `'warmup'` stays in the union for older summaries; a warm-up is shown and counted, so it is
   * never a left-out set and the grouping ignores it.
   */
  reason: 'warmup' | 'incomplete' | SetFault;
}
export interface SessionSummary {
  exercises: number;
  /** Working sets only. */
  workingSets: number;
  /** Warm-up sets, kept separate so the count can say they were left out. */
  warmupSets: number;
  /** Weight moved by the working sets, in kilograms. */
  volumeKg: number;
  /** Minutes, only when both ends are known and in order. */
  durationMinutes: number | null;
  /** Why there is no duration, when there is none. */
  durationMissing?: 'noStart' | 'noEnd' | 'outOfOrder';
  /** Exercises the catalogue does not know, by the name the member typed. */
  unmatched: string[];
  /** Sets that were logged but cannot count, named so a screen can say what was left out. */
  excluded: ExcludedSet[];
}

export const isWorkingSet = (set: SetLogEntry): boolean => (set.setType || 'working') !== 'warmup';

const parseNumber = (value?: string): number => {
  const parsed = parseFloat((value || '').trim().replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
};

const holdsValue = (set: SetLogEntry): boolean =>
  [set.weight, set.reps].some((value) => (value || '').trim() !== '');

const setVolumeKg = (set: SetLogEntry, fallbackUnit: WeightUnit): number => {
  const weight = parseNumber(set.weight);
  const reps = parseNumber(set.reps);
  if (weight <= 0 || reps <= 0) return 0;
  const unit = set.unit || fallbackUnit;
  return unit === 'lbs' ? (weight * reps) / LB_PER_KG : weight * reps;
};

/**
 * The bounds a logged set has to meet before it counts as work.
 *
 * Nothing on the server checks a free session: the member writes it straight to their own
 * document, so the numbers are whatever their device sent. They are therefore checked here,
 * on the way in from the database, and a set that fails is excluded from every total and
 * named by the summary rather than quietly added up.
 */
export const SET_LIMITS = { maxReps: 1000, maxRpe: 10, maxRir: 10 } as const;

const KNOWN_UNITS: readonly WeightUnit[] = ['kg', 'lbs'];

const numberInRange = (value: string | undefined, min: number, max: number): boolean => {
  if (value === undefined || value === null || String(value).trim() === '') return true;
  const parsed = parseNumber(value);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max;
};

/**
 * Why this set cannot count, or null when it can.
 *
 * A row nobody has typed into yet is not a failure: it holds nothing, so it is not counted
 * and not named. A row that holds something has to hold numbers the app will stand behind.
 */
export function checkSet(set: SetLogEntry): SetFault | null {
  if (!holdsValue(set)) return null;
  const weight = parseNumber(set.weight);
  if (!(weight > 0) || !Number.isFinite(weight)) return 'weight';
  const reps = parseNumber(set.reps);
  if (!Number.isInteger(reps) || reps < 1 || reps > SET_LIMITS.maxReps) return 'reps';
  if (!numberInRange(set.rpe, 0, SET_LIMITS.maxRpe)) return 'rpe';
  if (!numberInRange(set.rir, 0, SET_LIMITS.maxRir)) return 'rir';
  if (set.unit !== undefined && set.unit !== null && !KNOWN_UNITS.includes(set.unit)) return 'unit';
  return null;
}

/** Every set in the session that was logged but cannot count, with the reason. */
export function excludedSets(session: FreeSession): ExcludedSet[] {
  const out: ExcludedSet[] = [];
  for (const exercise of session.exercises) {
    for (const set of exercise.sets) {
      const reason = checkSet(set);
      if (!reason) continue;
      out.push({ exerciseId: exercise.id, exerciseName: exercise.name, setNumber: set.setNumber, reason });
    }
  }
  return out;
}

/** A new, empty session for a day. Nothing is invented beyond the day it belongs to. */
export function newSession(dateISO: string, idSeed: number, title?: string): FreeSession {
  return {
    id: `fs-${dateISO}-${Math.floor(idSeed)}`,
    date: dateISO,
    exercises: [],
    ...(title ? { title } : {}),
  };
}

/** An exercise matched to the catalogue. */
export const matchedExercise = (idSeed: number, entry: { id: string; name: string }): FreeSessionExercise => ({
  id: `fse-${Math.floor(idSeed)}`,
  name: entry.name,
  catalogueId: entry.id,
  sets: [],
});

/** An exercise the catalogue does not know, kept under the member's own words. */
export const unmatchedExercise = (idSeed: number, name: string): FreeSessionExercise => ({
  id: `fse-${Math.floor(idSeed)}`,
  name: name.trim(),
  sets: [],
});

/** One more set on an exercise, numbered in order and typed working by default. */
export function addSet(exercise: FreeSessionExercise, unit: WeightUnit): FreeSessionExercise {
  const sets = exercise.sets;
  return { ...exercise, sets: [...sets, { setNumber: sets.length + 1, weight: '', reps: '', unit }] };
}

/**
 * Patch one set in a session, by exercise id and set number.
 *
 * Set numbers are kept in order after a removal, so the screen's "set 3" is always the third
 * set of that exercise rather than the fourth row of a list with a hole in it.
 */
export function updateSet(
  session: FreeSession,
  exerciseId: string,
  setNumber: number,
  patch: Partial<SetLogEntry>,
): FreeSession {
  return {
    ...session,
    exercises: session.exercises.map((exercise) => {
      if (exercise.id !== exerciseId) return exercise;
      return {
        ...exercise,
        sets: exercise.sets.map((set) => (set.setNumber === setNumber ? { ...set, ...patch } : set)),
      };
    }),
  };
}

export function removeSet(session: FreeSession, exerciseId: string, setNumber: number): FreeSession {
  return {
    ...session,
    exercises: session.exercises.map((exercise) => {
      if (exercise.id !== exerciseId) return exercise;
      return {
        ...exercise,
        sets: exercise.sets
          .filter((set) => set.setNumber !== setNumber)
          .map((set, index) => ({ ...set, setNumber: index + 1 })),
      };
    }),
  };
}

/** Does this session hold any work at all? A row of empty sets does not. */
export function sessionHasWork(session: FreeSession): boolean {
  return session.exercises.some((exercise) =>
    exercise.sets.some((set) => holdsValue(set) && isWorkingSet(set) && checkSet(set) === null)
  );
}

/**
 * What the session can honestly say about itself.
 *
 * Duration comes from the session's own start and end. When either is missing, or the end is
 * before the start, the summary says which and reports no minutes rather than the span between
 * the first and last set.
 */
export function summariseSession(session: FreeSession, fallbackUnit: WeightUnit = 'kg'): SessionSummary {
  let workingSets = 0;
  let warmupSets = 0;
  let volumeKg = 0;
  let countedExercises = 0;
  const excluded: ExcludedSet[] = [];

  for (const exercise of session.exercises) {
    let counted = 0;
    for (const set of exercise.sets) {
      if (set.excludedReason) {
        // The loader's check set this one aside. It is named below, and it is not work: out of the
        // working count, out of the volume, and out of anything built from them.
        excluded.push({
          exerciseId: exercise.id,
          exerciseName: exercise.name,
          setNumber: set.setNumber,
          reason: set.excludedReason,
        });
        continue;
      }
      if (!holdsValue(set)) {
        // A row with nothing in it is left out of the display, so it is named.
        excluded.push({ exerciseId: exercise.id, exerciseName: exercise.name, setNumber: set.setNumber, reason: 'incomplete' });
        continue;
      }
      const reason = checkSet(set);
      if (reason) {
        excluded.push({ exerciseId: exercise.id, exerciseName: exercise.name, setNumber: set.setNumber, reason });
        continue;
      }
      // A warm-up is not an exclusion: it is shown, and it is counted as its own quantity.
      if (!isWorkingSet(set)) { warmupSets += 1; continue; }
      workingSets += 1;
      counted += 1;
      volumeKg += setVolumeKg(set, fallbackUnit);
    }
    if (counted > 0) countedExercises += 1;
  }

  let durationMinutes: number | null = null;
  let durationMissing: SessionSummary['durationMissing'];
  const startMs = session.startedAt ? Date.parse(session.startedAt) : Number.NaN;
  const endMs = session.endedAt ? Date.parse(session.endedAt) : Number.NaN;
  if (!Number.isFinite(startMs)) durationMissing = 'noStart';
  else if (!Number.isFinite(endMs)) durationMissing = 'noEnd';
  else if (endMs < startMs) durationMissing = 'outOfOrder';
  else durationMinutes = Math.round((endMs - startMs) / 60_000);

  return {
    exercises: countedExercises,
    workingSets,
    warmupSets,
    volumeKg: round1(volumeKg),
    durationMinutes,
    ...(durationMissing ? { durationMissing } : {}),
    unmatched: session.exercises.filter((exercise) => !exercise.catalogueId).map((exercise) => exercise.name),
    excluded,
  };
}

/** Newest day first, then the later start. One order for every list of sessions. */
export function sortSessions(list: FreeSession[]): FreeSession[] {
  return [...list].sort((a, b) => {
    const byDay = b.date.localeCompare(a.date);
    if (byDay !== 0) return byDay;
    return (b.startedAt || '').localeCompare(a.startedAt || '');
  });
}

/**
 * What the member has on screen, as one comparable string.
 *
 * The card says "saved" about a session, and a session keeps changing after it is saved: a set is
 * added, a number is corrected, the start time is pressed. A card that remembered only that *a*
 * save happened would keep saying "saved" over numbers that were never written, so the card
 * compares this string instead and drops back to "not saved yet" the moment the two differ.
 *
 * `updatedAt` is left out on purpose: it is stamped by the write, not typed by the member, so
 * including it would make the on-screen session differ from the saved one for no reason.
 */
export function sessionSignature(session: FreeSession): string {
  return JSON.stringify({
    id: session.id,
    date: session.date,
    title: session.title ?? '',
    note: session.note ?? '',
    startedAt: session.startedAt ?? '',
    endedAt: session.endedAt ?? '',
    exercises: session.exercises.map((exercise) => ({
      id: exercise.id,
      name: exercise.name,
      catalogueId: exercise.catalogueId ?? '',
      sets: exercise.sets.map((set) => ({
        setNumber: set.setNumber,
        setType: set.setType ?? 'working',
        weight: set.weight ?? '',
        reps: set.reps ?? '',
        unit: set.unit ?? '',
        rpe: set.rpe ?? '',
        rir: set.rir ?? '',
      })),
    })),
  });
}

/** Save a session into a list: one row per id, newest day first. */
export function mergeSession(list: FreeSession[], session: FreeSession): FreeSession[] {
  return sortSessions(list.filter((existing) => existing.id !== session.id).concat(session));
}

export function deleteSession(list: FreeSession[], id: string): FreeSession[] {
  return list.filter((session) => session.id !== id);
}

export function sessionsOn(list: FreeSession[], dateISO: string): FreeSession[] {
  return list.filter((session) => session.date === dateISO);
}

/**
 * What a free session contributes to the streak, if the caller chooses to count it.
 *
 * The day is the session's own local day, and only working sets count. This is a separate step on
 * purpose: the streak counts plan work by default, so a caller has to ask for free sessions, and
 * the choice is visible at the call site rather than buried in the scanner.
 */
export function sessionDayContribution(session: FreeSession, fallbackUnit: WeightUnit = 'kg'): TrainedDay | null {
  if (!sessionHasWork(session)) return null;
  let sets = 0;
  let volumeKg = 0;
  let exercises = 0;
  for (const exercise of session.exercises) {
    let counted = 0;
    for (const set of exercise.sets) {
      if (!holdsValue(set) || !isWorkingSet(set) || checkSet(set) !== null) continue;
      sets += 1;
      counted += 1;
      volumeKg += setVolumeKg(set, fallbackUnit);
    }
    if (counted > 0) exercises += 1;
  }
  if (sets === 0) return null;
  return { date: session.date, sets, volumeKg: round1(volumeKg), exercises };
}

/**
 * The parts of the counts line that exist.
 *
 * A zero is not information: a session with no warm-up says nothing about warm-ups rather than
 * "warm-up: 0". The caller turns these into sentences in the member's language.
 */
export function summaryLineParts(
  summary: SessionSummary,
  unit: WeightUnit,
): { working: number; warmup: number | null; moved: number; unit: WeightUnit } {
  const moved = unit === 'lbs' ? summary.volumeKg * 2.2046226218 : summary.volumeKg;
  return {
    working: summary.workingSets,
    warmup: summary.warmupSets > 0 ? summary.warmupSets : null,
    moved: Math.round(moved),
    unit,
  };
}

/**
 * The sign between a weight and its reps.
 *
 * Defined once so the recording card and the list cannot drift apart on it. Both surfaces render it
 * in its own element with margin on each side, because a plain space at this size is too narrow to
 * read as a separator.
 */
export const SET_SIGN = '\u00d7';

/** One set as plain text, for anywhere that cannot render the three parts. */
export const formatSetLine = (
  set: { weight?: string; reps?: string },
  unit: WeightUnit,
): string => `${(set.weight || '').trim() || '-'} ${unit} ${SET_SIGN} ${(set.reps || '').trim() || '-'}`;

/**
 * The left-out sets, grouped the way the member sees them.
 *
 * A row with nothing in it is its own group; every fault the check found is collapsed into one,
 * because the member needs to know a set was left out, not which field failed.
 */
export function groupExclusions(summary: SessionSummary): { incomplete: number; refused: number } {
  return {
    incomplete: summary.excluded.filter((row) => row.reason === 'incomplete').length,
    refused: summary.excluded.filter((row) => row.reason !== 'incomplete' && row.reason !== 'warmup').length,
  };
}
