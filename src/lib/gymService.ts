/**
 * Gym workout plan persistence.
 * Firestore is the single source of truth: all reads and writes go directly
 * to Firestore with no local cache.
 */

import { collection, doc, onSnapshot, query, setDoc, deleteDoc, runTransaction, updateDoc, where, FieldPath } from 'firebase/firestore';
import { db } from './firebase.js';
import { isExerciseComplete } from './exerciseCompletion';
import { sanitizeForFirestore, handleFirestoreError, OperationType } from './firebaseService.js';
import {
  mapToDb,
  safeUpsert,
  ensureSupabaseConfigured,
  supabaseDelete,
} from './supabaseService.js';
import { WorkoutPlan, WorkoutExercise, ExerciseLogEntry, SetLogEntry, SetType, WeightUnit } from '../types.js';
import { ParsedExerciseRow, parseSetsCount, normalizeExerciseMatchKey, type ParsedSheetSession } from './sheetParser.js';
import { mergeSheetSessions } from './sessionSheet.js';

import { anyLogMapHasField, previousLogsHaveField, warmupLogsHaveField } from './planColumns.js';
import { stampPerformedAt } from './setTiming.js';
export { planHasRpeColumn, planHasRirColumn } from './planColumns.js';

export function newId(prefix = 'wp'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export interface WorkoutPlansSyncState {
  /** true while the listener is answering from the local cache (offline or not yet caught up). */
  fromCache: boolean;
  /** true while a write of ours is still queued for the server. */
  pendingWrites: boolean;
}

const syncStateListeners = new Set<(state: WorkoutPlansSyncState) => void>();

/** Lets the UI show "saved on this device, waiting to sync" instead of guessing. */
export function onWorkoutPlansSyncState(
  listener: (state: WorkoutPlansSyncState) => void
): () => void {
  syncStateListeners.add(listener);
  return () => {
    syncStateListeners.delete(listener);
  };
}

/**
 * @param ownerUsername when set, the listener is limited to that member's plans.
 *   The published rules only let a member list plans they own, and Firestore
 *   rejects an unfiltered collection listen outright, so a member listener must
 *   carry this filter or it comes back empty with "Missing or insufficient permissions".
 */
export function subscribeToWorkoutPlans(
  callback: (plans: WorkoutPlan[]) => void,
  options?: { ownerUsername?: string }
): () => void {
  const owner = String(options?.ownerUsername || '').trim();
  let unsubscribe = () => {};
  try {
    unsubscribe = onSnapshot(
      owner
        ? query(collection(db, 'workoutPlans'), where('ownerUsername', '==', owner))
        : collection(db, 'workoutPlans'),
      { includeMetadataChanges: true },
      (snapshot) => {
        const list: WorkoutPlan[] = [];
        snapshot.forEach((d) => list.push(d.data() as WorkoutPlan));
        const meta = (snapshot.metadata || {}) as { fromCache?: boolean; hasPendingWrites?: boolean };
        syncStateListeners.forEach((listener) =>
          listener({ fromCache: Boolean(meta.fromCache), pendingWrites: Boolean(meta.hasPendingWrites) })
        );
        callback(list);
      },
      (error) => {
        console.warn('Workout plans realtime sync unavailable:', error?.message || error);
        try {
          handleFirestoreError(error, OperationType.GET, 'workoutPlans');
        } catch {
          // surface diagnostic context cleanly without crashing UI listener
        }
      }
    );
  } catch (error: any) {
    console.warn('Workout plans subscription failed:', error?.message || error);
  }

  return () => unsubscribe();
}

export async function saveWorkoutPlanDoc(plan: WorkoutPlan): Promise<void> {
  const now = new Date().toISOString();
  const stamped: WorkoutPlan = sanitizeForFirestore({
    ...plan,
    createdAt: plan.createdAt || now,
    updatedAt: now,
    weeks: Math.max(1, Number(plan.weeks) || 1),
    exercises: Array.isArray(plan.exercises) ? plan.exercises : [],
  });

  try {
    await setDoc(doc(db, 'workoutPlans', stamped.id), stamped);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workoutPlans/${stamped.id}`);
    throw err;
  }

  try {
    if (await ensureSupabaseConfigured()) {
      await safeUpsert('workout_plans', mapToDb(stamped), 'id');
    }
  } catch (err) {
    console.warn('Optional Supabase workout_plans mirror warning:', err);
  }
}

/**
 * Concurrency-safe writes for the two things members change while training.
 *
 * A full-document save (`saveWorkoutPlanDoc`) rewrites everything, so a second tab
 * or phone that saves afterwards erases what the first one logged. These helpers
 * touch only the field they own, so two devices logging different exercises or
 * weeks merge instead of overwriting each other.
 */
export async function saveExerciseLogEntry(
  planId: string,
  weekKeyValue: string,
  exerciseId: string,
  entry: ExerciseLogEntry,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'workoutPlans', planId), {
      [`exerciseLogs.${weekKeyValue}.${exerciseId}`]: sanitizeForFirestore(entry),
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workoutPlans/${planId}`);
    throw err;
  }
}

/**
 * Write only the named top-level fields of a plan. Anything another tab changed
 * (logs, notes, weeks) is left exactly as it is.
 */
export async function patchWorkoutPlanFields(
  planId: string,
  fields: Record<string, unknown>,
): Promise<void> {
  const ref = doc(db, 'workoutPlans', planId);
  try {
    const args: any[] = [];
    Object.entries(fields).forEach(([key, value]) => {
      args.push(key, sanitizeForFirestore(value));
    });
    args.push('updatedAt', new Date().toISOString());
    await (updateDoc as any)(ref, ...args);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workoutPlans/${planId}`);
    throw err;
  }
}

/**
 * Apply an admin's worksheet edits without clobbering anyone else's.
 *
 * The caller sends only what it changed: top-level fields, and per-exercise fields
 * keyed by exercise id. This reads the plan inside a transaction, applies those
 * changes onto whatever the document holds now, and writes the exercises list back
 * as a whole array. Array elements are never addressed by dot path, which is what
 * once turned a plan's exercises into a map.
 */
export async function applyWorksheetChanges(
  planId: string,
  scalarChanges: Record<string, unknown>,
  exerciseChanges: Record<string, Record<string, unknown>>,
): Promise<void> {
  const ref = doc(db, 'workoutPlans', planId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('This plan no longer exists.');
      const data: any = snap.data() || {};
      const current: any[] = Array.isArray(data.exercises) ? data.exercises : [];
      const clean = (input: Record<string, unknown>) => {
        const out: Record<string, unknown> = {};
        Object.entries(input).forEach(([key, value]) => {
          if (value !== undefined) out[key] = sanitizeForFirestore(value);
        });
        return out;
      };
      const nextExercises = current.map((ex) => {
        const id = String(ex?.id || '');
        const changes = id ? exerciseChanges[id] : undefined;
        if (!changes) return ex;
        const cleaned = clean(changes);
        return Object.keys(cleaned).length > 0 ? { ...ex, ...cleaned } : ex;
      });
      const patch: Record<string, unknown> = clean(scalarChanges);
      if (Object.keys(exerciseChanges).length > 0) patch.exercises = nextExercises;
      patch.updatedAt = new Date().toISOString();
      tx.update(ref, patch);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workoutPlans/${planId}`);
    throw err;
  }
}

/**
 * Write only the named sub-fields of one exercise's log entry. Two tabs editing
 * the same exercise (sets here, the note there) no longer erase each other.
 */
export async function patchExerciseLogEntry(
  planId: string,
  weekKeyValue: string,
  exerciseId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const ref = doc(db, 'workoutPlans', planId);
  try {
    const args: any[] = [];
    Object.entries(patch).forEach(([key, value]) => {
      args.push(new FieldPath('exerciseLogs', weekKeyValue, exerciseId, key), sanitizeForFirestore(value));
    });
    args.push('updatedAt', new Date().toISOString());
    await (updateDoc as any)(ref, ...args);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workoutPlans/${planId}`);
    throw err;
  }
}

/**
 * Save one exercise's set log and, when the caller asked for it, its completion
 * tick. The week's completed list is read inside the transaction, so a second tab
 * ticking a different exercise at the same moment keeps both ticks.
 * Returns the completed exercise ids for the week after the write.
 */
export async function saveExerciseSetLog(params: {
  planId: string;
  weekKeyValue: string;
  exerciseId: string;
  entry: ExerciseLogEntry;
  previousEntry?: ExerciseLogEntry | null;
  markDone?: boolean;
}): Promise<string[]> {
  const { planId, weekKeyValue, exerciseId, entry, previousEntry, markDone } = params;
  const ref = doc(db, 'workoutPlans', planId);
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const data: any = snap.data() || {};
      const currentDone: string[] = Array.isArray(data?.progress?.[weekKeyValue])
        ? data.progress[weekKeyValue]
        : [];
      let nextDone = currentDone;
      if (markDone === true && !currentDone.includes(exerciseId)) {
        nextDone = [...currentDone, exerciseId];
      } else if (markDone === false) {
        nextDone = currentDone.filter((id: string) => id !== exerciseId);
      }

      // Immutability is enforced here, where the stored entry is known, so every caller
      // gets the same rule: a set is stamped once, an ordinary edit keeps the stamp, and
      // clearing a set clears it.
      const storedEntry = data?.exerciseLogs?.[weekKeyValue]?.[exerciseId] as ExerciseLogEntry | undefined;
      /* A session with no end is a workout in progress: a row he changes now was performed now. */
      const sessionRunning = Array.isArray(data?.sessions)
        && data.sessions.some((session: any) => session && !session.endedAt);
      const stampedEntry = stampPerformedAt(entry, storedEntry, new Date().toISOString(), { duringSession: sessionRunning });

      const args: any[] = [];
      Object.entries(sanitizeForFirestore(stampedEntry) as Record<string, unknown>).forEach(([key, value]) => {
        args.push(new FieldPath('exerciseLogs', weekKeyValue, exerciseId, key), value);
      });
      if (previousEntry) {
        args.push(new FieldPath('previousLogs', exerciseId), sanitizeForFirestore(previousEntry));
      }
      if (nextDone !== currentDone) {
        args.push(new FieldPath('progress', weekKeyValue), nextDone);
      }
      args.push('updatedAt', new Date().toISOString());
      (tx.update as any)(ref, ...args);
      return nextDone;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workoutPlans/${planId}`);
    throw err;
  }
}

/**
 * Tick or untick one exercise inside a transaction, so a concurrent tick of a
 * different exercise in another tab is merged rather than lost. Returns the
 * week's completed exercise ids after the write.
 */
export async function setExerciseCompletion(
  planId: string,
  weekKeyValue: string,
  exerciseId: string,
  done: boolean,
): Promise<string[]> {
  const ref = doc(db, 'workoutPlans', planId);
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const data: any = snap.data() || {};
      const current: string[] = Array.isArray(data?.progress?.[weekKeyValue])
        ? data.progress[weekKeyValue]
        : [];
      const next = done
        ? current.includes(exerciseId)
          ? current
          : [...current, exerciseId]
        : current.filter((id) => id !== exerciseId);
      tx.update(ref, {
        [`progress.${weekKeyValue}`]: next,
        updatedAt: new Date().toISOString(),
      });
      return next;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workoutPlans/${planId}`);
    throw err;
  }
}

export async function deleteWorkoutPlanDoc(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'workoutPlans', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `workoutPlans/${id}`);
    throw err;
  }

  try {
    if (await ensureSupabaseConfigured()) {
      await supabaseDelete('workout_plans', 'id', id);
    }
  } catch (err) {
    console.warn('Optional Supabase workout_plans delete mirror warning:', err);
  }
}

export interface NewWorkoutPlanInput {
  ownerUsername: string;
  title: string;
  description?: string;
  instructions?: string;
  sheetName?: string;
  defaultWeightUnit?: WeightUnit;
  weeks: number;
  hasRpeColumn?: boolean;
  hasRirColumn?: boolean;
  exercises: ParsedExerciseRow[];
  /** Session rows from the sheet's «وقت التمرين»/Duration column, restored into plan.sessions. */
  sessions?: ParsedSheetSession[];
  importSheetData?: boolean; // Defaults to true: import pre-filled weights/reps/weeks/done if present
  sourceFileName?: string;
  createdBy: string;
  assignedByAdmin?: boolean;
}

function buildEntryFromSheetEntries(
  rawEntries: Array<{ setNumber: number; weight: string; unit?: WeightUnit; reps: string; rpe?: string; rir?: string; performedAt?: string; setType?: SetType }>,
  targetSetCount: number,
  fallbackUnit: WeightUnit,
  nowIso: string,
  weekNote?: string
): ExerciseLogEntry {
  const count = Math.max(targetSetCount, rawEntries.length, 1);
  const setEntries: SetLogEntry[] = Array.from({ length: count }, (_, idx) => {
    const src = rawEntries[idx];
    return {
      setNumber: idx + 1,
      weight: (src?.weight || '').trim(),
      unit: src?.unit || fallbackUnit,
      reps: (src?.reps || '').trim(),
      ...(src?.rpe?.trim() ? { rpe: src.rpe.trim() } : {}),
      ...(src?.rir?.trim() ? { rir: src.rir.trim() } : {}),
      // Only an exported time comes through here. A sheet without one leaves the set
      // unstamped, so an import never invents when the work happened.
      ...(src?.performedAt ? { performedAt: src.performedAt } : {}),
      // A type only comes from the sheet's own column; nothing is inferred.
      ...(src?.setType && src.setType !== 'working' ? { setType: src.setType } : {}),
    };
  });
  const firstPopulated = setEntries.find(s => s.weight || s.reps || s.rpe || s.rir);
  const cleanNote = (weekNote || '').trim();
  return {
    sets: String(setEntries.length),
    weight: firstPopulated?.weight || '',
    unit: firstPopulated?.unit || fallbackUnit,
    reps: firstPopulated?.reps || '',
    setEntries,
    ...(cleanNote ? { notes: cleanNote, noteEnabled: true } : {}),
    updatedAt: nowIso,
  };
}

function entryHasLoggedMetrics(entry?: ExerciseLogEntry): boolean {
  if (!entry) return false;
  if (
    entry.setEntries?.some(
      s =>
        (s.weight || '').trim() !== '' ||
        (s.reps || '').trim() !== '' ||
        (s.rpe || '').trim() !== '' ||
        (s.rir || '').trim() !== ''
    )
  ) {
    return true;
  }
  return Boolean(entry.weight?.trim() || entry.reps?.trim());
}

function mergeLogEntryWithSheet(
  existingEntry: ExerciseLogEntry | undefined,
  rawEntries: Array<{ setNumber: number; weight: string; unit?: WeightUnit; reps: string; rpe?: string; rir?: string; performedAt?: string; setType?: SetType }>,
  targetSetCount: number,
  fallbackUnit: WeightUnit,
  nowIso: string,
  overwriteExisting: boolean,
  weekNote?: string
): ExerciseLogEntry {
  const incoming = buildEntryFromSheetEntries(rawEntries, targetSetCount, fallbackUnit, nowIso, weekNote);
  if (!existingEntry || !entryHasLoggedMetrics(existingEntry)) {
    const preservedNote = (existingEntry?.notes || '').trim();
    const incomingNote = (weekNote || '').trim();
    const finalNote = overwriteExisting ? (incomingNote || preservedNote) : (preservedNote || incomingNote);
    return {
      ...incoming,
      ...(finalNote ? { notes: finalNote, noteEnabled: existingEntry?.noteEnabled ?? true } : {}),
      ...(existingEntry?.noteEnabled !== undefined ? { noteEnabled: existingEntry.noteEnabled || Boolean(finalNote) } : {}),
    };
  }

  const existingSets = existingEntry.setEntries || [];
  const totalCount =
    overwriteExisting && rawEntries.length > 0
      ? Math.max(incoming.setEntries.length, targetSetCount, 1)
      : Math.max(existingSets.length, incoming.setEntries.length, targetSetCount, 1);
  const mergedSets: SetLogEntry[] = Array.from({ length: totalCount }, (_, idx) => {
    const exS = existingSets[idx];
    const inS = incoming.setEntries[idx];
    const exWt = (exS?.weight || '').trim();
    const exRp = (exS?.reps || '').trim();
    const exRpe = (exS?.rpe || '').trim();
    const exRir = (exS?.rir || '').trim();
    const inWt = (inS?.weight || '').trim();
    const inRp = (inS?.reps || '').trim();
    const inRpe = (inS?.rpe || '').trim();
    const inRir = (inS?.rir || '').trim();

    if (overwriteExisting) {
      return {
        setNumber: idx + 1,
        weight: inWt !== '' ? inWt : exWt,
        unit: inS?.unit || exS?.unit || existingEntry.unit || fallbackUnit,
        reps: inRp !== '' ? inRp : exRp,
        ...((inRpe !== '' ? inRpe : exRpe) ? { rpe: inRpe !== '' ? inRpe : exRpe } : {}),
        ...((inRir !== '' ? inRir : exRir) ? { rir: inRir !== '' ? inRir : exRir } : {}),
        // A stored stamp is the original performance time and always wins; an exported
        // one is only used when the stored set has none.
        ...(exS?.performedAt || inS?.performedAt ? { performedAt: exS?.performedAt || inS?.performedAt } : {}),
        ...(inS?.setType || exS?.setType ? { setType: (inS?.setType || exS?.setType) as SetType } : {}),
      };
    }

    // Backfill only empty fields per set while keeping all user-logged values intact
    return {
      setNumber: idx + 1,
      weight: exWt !== '' ? exWt : inWt,
      unit: exS?.unit || inS?.unit || existingEntry.unit || fallbackUnit,
      reps: exRp !== '' ? exRp : inRp,
      ...((exRpe !== '' ? exRpe : inRpe) ? { rpe: exRpe !== '' ? exRpe : inRpe } : {}),
      ...((exRir !== '' ? exRir : inRir) ? { rir: exRir !== '' ? exRir : inRir } : {}),
      ...(exS?.performedAt || inS?.performedAt ? { performedAt: exS?.performedAt || inS?.performedAt } : {}),
      ...(exS?.setType || inS?.setType ? { setType: (exS?.setType || inS?.setType) as SetType } : {}),
    };
  });

  const firstPopulated = mergedSets.find(s => s.weight || s.reps || s.rpe || s.rir);
  const preservedNote = (existingEntry.notes || '').trim();
  const incomingNote = (weekNote || '').trim();
  const finalNote = overwriteExisting ? (incomingNote || preservedNote) : (preservedNote || incomingNote);

  return {
    ...existingEntry,
    sets: String(mergedSets.length),
    weight: firstPopulated?.weight || existingEntry.weight || '',
    unit: firstPopulated?.unit || existingEntry.unit || fallbackUnit,
    reps: firstPopulated?.reps || existingEntry.reps || '',
    setEntries: mergedSets,
    ...(finalNote ? { notes: finalNote, noteEnabled: existingEntry.noteEnabled ?? true } : {}),
    updatedAt: nowIso,
  };
}

function applyParsedSheetDataForExercise(
  exId: string,
  row: Partial<ParsedExerciseRow>,
  defaultUnit: WeightUnit,
  exerciseLogs: { [weekKey: string]: { [exerciseId: string]: ExerciseLogEntry } },
  previousLogs: { [exerciseId: string]: ExerciseLogEntry },
  progress: { [weekKey: string]: string[] },
  nowIso: string,
  overwriteExisting: boolean
): number {
  let highestWeek = 0;
  const targetCount = parseSetsCount(row.sets);
  const rowUnit: WeightUnit = row.loggedUnit || defaultUnit;

  if (row.weeklyLogs) {
    for (const [k, weekData] of Object.entries(row.weeklyLogs)) {
      const wk = Number(k);
      const wkUnit: WeightUnit = weekData.unit || rowUnit;
      const populated = (weekData.entries || []).filter(
        e => e.weight.trim() !== '' || e.reps.trim() !== '' || (e.rpe || '').trim() !== '' || (e.rir || '').trim() !== ''
      );
      const hasWeekNote = Boolean(weekData.weekNote?.trim());

      if (wk === 0) {
        if (populated.length > 0 || hasWeekNote) {
          previousLogs[exId] = mergeLogEntryWithSheet(
            previousLogs[exId],
            weekData.entries,
            targetCount,
            wkUnit,
            nowIso,
            overwriteExisting,
            weekData.weekNote
          );
        }
        continue;
      }

      if (wk >= 1 && wk <= 52) {
        highestWeek = Math.max(highestWeek, wk);
        const wKey = `w${wk}`;
        if (!exerciseLogs[wKey]) exerciseLogs[wKey] = {};
        const hasPopulatedOrNote = populated.length > 0 || hasWeekNote;
        if (hasPopulatedOrNote) {
          exerciseLogs[wKey][exId] = mergeLogEntryWithSheet(
            exerciseLogs[wKey][exId],
            weekData.entries,
            targetCount,
            wkUnit,
            nowIso,
            overwriteExisting,
            weekData.weekNote
          );
        }

        const list = progress[wKey] || [];
        if (weekData.completed === true) {
          if (!list.includes(exId)) progress[wKey] = [...list, exId];
        } else if (weekData.completed === false && overwriteExisting) {
          if (list.includes(exId)) progress[wKey] = list.filter(id => id !== exId);
        } else if (populated.length > 0) {
          const mergedSets = exerciseLogs[wKey][exId]?.setEntries || [];
          const allSetsComplete = isExerciseComplete(mergedSets);
          if (allSetsComplete) {
            if (!list.includes(exId)) progress[wKey] = [...list, exId];
          } else if (overwriteExisting && list.includes(exId)) {
            progress[wKey] = list.filter(id => id !== exId);
          }
        }
      }
    }
  } else if (row.loggedWeight?.trim() || row.loggedReps?.trim()) {
    highestWeek = Math.max(highestWeek, 1);
    const wKey = 'w1';
    if (!exerciseLogs[wKey]) exerciseLogs[wKey] = {};
    const synth = Array.from({ length: targetCount }, (_, idx) => ({
      setNumber: idx + 1,
      weight: (row.loggedWeight || '').trim(),
      unit: rowUnit,
      reps: (row.loggedReps || '').trim(),
    }));
    exerciseLogs[wKey][exId] = mergeLogEntryWithSheet(
      exerciseLogs[wKey][exId],
      synth,
      targetCount,
      rowUnit,
      nowIso,
      overwriteExisting
    );
    const mergedSets = exerciseLogs[wKey][exId]?.setEntries || [];
    const list = progress[wKey] || [];
    if (isExerciseComplete(mergedSets) && row.completed !== false) {
      if (!list.includes(exId)) progress[wKey] = [...list, exId];
    }
  }

  if (row.completed === true) {
    highestWeek = Math.max(highestWeek, 1);
    const list = progress.w1 || [];
    if (!list.includes(exId)) progress.w1 = [...list, exId];
  } else if (row.completed === false && overwriteExisting) {
    const list = progress.w1 || [];
    if (list.includes(exId)) progress.w1 = list.filter(id => id !== exId);
  }

  return highestWeek;
}

export function buildWorkoutPlan(input: NewWorkoutPlanInput): WorkoutPlan {
  const now = new Date().toISOString();
  const defaultUnit: WeightUnit = input.defaultWeightUnit || 'kg';
  const shouldImportData = input.importSheetData !== false;

  const progress: { [weekKey: string]: string[] } = {};
  const exerciseLogs: { [weekKey: string]: { [exerciseId: string]: ExerciseLogEntry } } = {};
  const previousLogs: { [exerciseId: string]: ExerciseLogEntry } = {};
  let maxSheetWeek = 1;

  const exercises: WorkoutExercise[] = input.exercises
    .filter((e) => e.name || e.sets || e.reps || e.rpe || e.rir || e.notes || e.video || e.loggedWeight || e.weeklyLogs)
    .map((e) => {
      const id = newId('ex');
      if (shouldImportData) {
        const wk = applyParsedSheetDataForExercise(
          id,
          e,
          defaultUnit,
          exerciseLogs,
          previousLogs,
          progress,
          now,
          true
        );
        if (wk > maxSheetWeek) maxSheetWeek = wk;
      }

      const resolvedTargetRpe = (e.rpe || '').trim();
      const resolvedTargetRir = (e.rir || '').trim();
      return {
        id,
        name: e.name || 'Exercise',
        ...(e.day?.trim() ? { day: e.day.trim() } : {}),
        sets: e.sets,
        reps: e.reps,
        ...(resolvedTargetRpe ? { targetRpe: resolvedTargetRpe } : {}),
        ...(resolvedTargetRir ? { targetRir: resolvedTargetRir } : {}),
        notes: e.notes,
        videoUrl: e.video,
        ...(e.isSuperset ? { isSuperset: true } : {}),
        ...(e.supersetGroup?.trim() ? { supersetGroup: e.supersetGroup.trim() } : {}),
      };
    });

  const hasRpeColumn = Boolean(
    input.hasRpeColumn ||
      exercises.some(ex => Boolean(ex.targetRpe)) ||
      anyLogMapHasField(exerciseLogs, 'rpe') ||
      previousLogsHaveField(previousLogs, 'rpe')
  );
  const hasRirColumn = Boolean(
    input.hasRirColumn ||
      exercises.some(ex => Boolean(ex.targetRir)) ||
      anyLogMapHasField(exerciseLogs, 'rir') ||
      previousLogsHaveField(previousLogs, 'rir')
  );

  return {
    id: newId('plan'),
    ownerUsername: input.ownerUsername.trim(),
    title: input.title.trim() || 'Workout Plan',
    description: input.description?.trim() || undefined,
    instructions: input.instructions?.trim() || undefined,
    sheetName: input.sheetName?.trim() || undefined,
    defaultWeightUnit: defaultUnit,
    weeks: Math.max(1, Number(input.weeks) || 1, maxSheetWeek),
    hasRpeColumn,
    hasRirColumn,
    exercises,
    sourceFileName: input.sourceFileName,
    createdBy: input.createdBy,
    assignedByAdmin: !!input.assignedByAdmin,
    progress,
    ...(shouldImportData && input.sessions?.length
      ? { sessions: mergeSheetSessions([], input.sessions).sessions }
      : {}),
    exerciseLogs,
    previousLogs,
    createdAt: now,
  };
}

export interface MergeWorksheetUpdatesInput {
  title?: string;
  description?: string;
  instructions?: string;
  sheetName?: string;
  defaultWeightUnit?: WeightUnit;
  weeks?: number;
  hasRpeColumn?: boolean;
  hasRirColumn?: boolean;
  sourceFileName?: string;
  /** Session rows from the sheet's «وقت التمرين»/Duration column; empty/invalid cells never erase a recorded duration. */
  sessions?: ParsedSheetSession[];
  importSheetData?: boolean; // Defaults to true: fills missing week/exercise logs from sheet without overwriting saved logs
  replaceExistingWeekLogs?: boolean; // When true during update-sheet, replaces matching week set values with updated sheet values
  exercises: Array<
    Partial<WorkoutExercise> &
      Partial<ParsedExerciseRow> & {
        name: string;
        video?: string;
      }
  >;
}

/**
 * Merge modified worksheet rows or edited plan data into an existing WorkoutPlan
 * WITHOUT losing saved exerciseLogs (per-week weights/reps), previousLogs, or progress.
 * If the incoming sheet also brings pre-filled weights/reps/weeks for empty/new slots, imports them cleanly.
 */
export function mergeUpdatedWorksheetIntoPlan(
  existing: WorkoutPlan,
  updates: MergeWorksheetUpdatesInput
): WorkoutPlan {
  const now = new Date().toISOString();
  const usedIds = new Set<string>();
  const defaultUnit: WeightUnit = updates.defaultWeightUnit || existing.defaultWeightUnit || 'kg';
  const shouldImportSheetData = updates.importSheetData !== false;
  const shouldOverwriteWeeks = Boolean(updates.replaceExistingWeekLogs);

  const nextExerciseLogs: { [weekKey: string]: { [exerciseId: string]: ExerciseLogEntry } } = {};
  Object.entries(existing.exerciseLogs || {}).forEach(([wk, map]) => {
    nextExerciseLogs[wk] = { ...map };
  });
  const nextPreviousLogs: { [exerciseId: string]: ExerciseLogEntry } = { ...(existing.previousLogs || {}) };
  const nextProgress: { [weekKey: string]: string[] } = {};
  Object.entries(existing.progress || {}).forEach(([wk, ids]) => {
    nextProgress[wk] = [...ids];
  });

  let maxSheetWeek = 1;

  const mergedExercises: WorkoutExercise[] = updates.exercises
    .filter((e) => e.name || e.sets || e.reps || e.targetRpe || e.rpe || e.targetRir || e.rir || e.notes || e.videoUrl || e.video || e.loggedWeight || e.weeklyLogs)
    .map((e) => {
      const strictName = normalizeExerciseMatchKey(e.name, false);
      const looseName = normalizeExerciseMatchKey(e.name, true);
      const normDay = normalizeExerciseMatchKey(e.day, false);

      let matchedExisting: WorkoutExercise | undefined;

      // 1. Direct ID match
      if (e.id && !usedIds.has(e.id)) {
        matchedExisting = existing.exercises.find((ex) => ex.id === e.id);
      }

      // 2. Match by strict canonical name + same normalized day header
      if (!matchedExisting && strictName && normDay) {
        matchedExisting = existing.exercises.find(
          (ex) =>
            !usedIds.has(ex.id) &&
            normalizeExerciseMatchKey(ex.name, false) === strictName &&
            normalizeExerciseMatchKey(ex.day, false) === normDay
        );
      }

      // 2b. Match by strict canonical name + fuzzy day overlap (e.g. "Push" vs "Day 1 - Push")
      if (!matchedExisting && strictName && normDay) {
        matchedExisting = existing.exercises.find((ex) => {
          if (usedIds.has(ex.id)) return false;
          if (normalizeExerciseMatchKey(ex.name, false) !== strictName) return false;
          const exDay = normalizeExerciseMatchKey(ex.day, false);
          return exDay !== '' && (exDay.includes(normDay) || normDay.includes(exDay));
        });
      }

      // 3. Match by loose canonical name (ignoring NBSP/dashes/"1."/"[SS]") + exact/fuzzy day
      if (!matchedExisting && looseName && normDay) {
        matchedExisting = existing.exercises.find((ex) => {
          if (usedIds.has(ex.id)) return false;
          if (normalizeExerciseMatchKey(ex.name, true) !== looseName) return false;
          const exDay = normalizeExerciseMatchKey(ex.day, false);
          return exDay !== '' && (exDay === normDay || exDay.includes(normDay) || normDay.includes(exDay));
        });
      }

      // 4. Match by strict canonical name alone
      if (!matchedExisting && strictName) {
        matchedExisting = existing.exercises.find(
          (ex) => !usedIds.has(ex.id) && normalizeExerciseMatchKey(ex.name, false) === strictName
        );
      }

      // 5. Match by loose canonical name alone
      if (!matchedExisting && looseName) {
        matchedExisting = existing.exercises.find(
          (ex) => !usedIds.has(ex.id) && normalizeExerciseMatchKey(ex.name, true) === looseName
        );
      }

      const resolvedId = matchedExisting ? matchedExisting.id : (e.id || newId('ex'));
      usedIds.add(resolvedId);

      if (shouldImportSheetData) {
        const wk = applyParsedSheetDataForExercise(
          resolvedId,
          e,
          defaultUnit,
          nextExerciseLogs,
          nextPreviousLogs,
          nextProgress,
          now,
          shouldOverwriteWeeks
        );
        if (wk > maxSheetWeek) maxSheetWeek = wk;
      }

      // If the updated sheet increased target sets count (e.g. 3 -> 4), expand existing saved setEntries for untouched weeks too
      const newTargetSets = e.sets?.trim() ? parseSetsCount(e.sets) : 0;
      if (newTargetSets > 1) {
        Object.keys(nextExerciseLogs).forEach((wKey) => {
          const exLog = nextExerciseLogs[wKey]?.[resolvedId];
          if (exLog?.setEntries && exLog.setEntries.length > 0 && exLog.setEntries.length < newTargetSets) {
            const expanded: SetLogEntry[] = [
              ...exLog.setEntries,
              ...Array.from({ length: newTargetSets - exLog.setEntries.length }, (_, offset) => ({
                setNumber: exLog.setEntries!.length + offset + 1,
                weight: '',
                unit: exLog.unit || defaultUnit,
                reps: '',
              })),
            ];
            nextExerciseLogs[wKey][resolvedId] = {
              ...exLog,
              sets: String(expanded.length),
              setEntries: expanded,
              updatedAt: now,
            };
            // Re-evaluate completion checkmark since a new unfilled set was added
            if (shouldOverwriteWeeks && Array.isArray(nextProgress[wKey])) {
              const allFilled = isExerciseComplete(expanded);
              if (!allFilled && nextProgress[wKey].includes(resolvedId)) {
                nextProgress[wKey] = nextProgress[wKey].filter(id => id !== resolvedId);
              }
            }
          }
        });
      }

      const resolvedVideo = (e.videoUrl ?? e.video ?? '').trim();
      const resolvedTargetRpe = (e.targetRpe ?? e.rpe ?? '').trim();
      const resolvedTargetRir = (e.targetRir ?? e.rir ?? '').trim();

      // A blank cell in the updated sheet means "leave it alone", never "erase it".
      // Only a value the sheet actually carries replaces what is stored.
      const keepOr = (incoming: string | undefined, stored: string | undefined) =>
        (incoming || '').trim() ? (incoming as string).trim() : (stored || '').trim();
      const nextDay = keepOr(e.day, matchedExisting?.day);
      const nextSets = keepOr(e.sets, matchedExisting?.sets);
      const nextReps = keepOr(e.reps, matchedExisting?.reps);
      const nextRpe = keepOr(resolvedTargetRpe, matchedExisting?.targetRpe);
      const nextRir = keepOr(resolvedTargetRir, matchedExisting?.targetRir);
      const nextNotes = keepOr(e.notes, matchedExisting?.notes);
      const nextVideo = keepOr(resolvedVideo, matchedExisting?.videoUrl);
      const nextSupersetGroup = keepOr(e.supersetGroup, matchedExisting?.supersetGroup);

      return {
        id: resolvedId,
        name: (e.name || matchedExisting?.name || 'Exercise').trim(),
        ...(nextDay ? { day: nextDay } : {}),
        ...(nextSets ? { sets: nextSets } : {}),
        ...(nextReps ? { reps: nextReps } : {}),
        ...(nextRpe ? { targetRpe: nextRpe } : {}),
        ...(nextRir ? { targetRir: nextRir } : {}),
        ...(nextNotes ? { notes: nextNotes } : {}),
        ...(nextVideo ? { videoUrl: nextVideo } : {}),
        ...((e.isSuperset || matchedExisting?.isSuperset) ? { isSuperset: true } : {}),
        ...(nextSupersetGroup ? { supersetGroup: nextSupersetGroup } : {}),
      };
    });

  const resolvedHasRpeColumn =
    typeof updates.hasRpeColumn === 'boolean'
      ? Boolean(
          updates.hasRpeColumn ||
            mergedExercises.some(ex => Boolean(ex.targetRpe)) ||
            anyLogMapHasField(nextExerciseLogs, 'rpe') ||
            previousLogsHaveField(nextPreviousLogs, 'rpe')
        )
      : Boolean(
          existing.hasRpeColumn ||
            mergedExercises.some(ex => Boolean(ex.targetRpe)) ||
            anyLogMapHasField(nextExerciseLogs, 'rpe') ||
            previousLogsHaveField(nextPreviousLogs, 'rpe')
        );

  const resolvedHasRirColumn =
    typeof updates.hasRirColumn === 'boolean'
      ? Boolean(
          updates.hasRirColumn ||
            mergedExercises.some(ex => Boolean(ex.targetRir)) ||
            anyLogMapHasField(nextExerciseLogs, 'rir') ||
            previousLogsHaveField(nextPreviousLogs, 'rir')
        )
      : Boolean(
          existing.hasRirColumn ||
            mergedExercises.some(ex => Boolean(ex.targetRir)) ||
            anyLogMapHasField(nextExerciseLogs, 'rir') ||
            previousLogsHaveField(nextPreviousLogs, 'rir')
        );

  return {
    ...existing,
    title: updates.title !== undefined ? (updates.title.trim() || existing.title) : existing.title,
    description: updates.description !== undefined ? (updates.description.trim() || undefined) : existing.description,
    instructions: updates.instructions !== undefined ? (updates.instructions.trim() || undefined) : existing.instructions,
    sheetName: updates.sheetName !== undefined ? (updates.sheetName.trim() || existing.sheetName) : existing.sheetName,
    defaultWeightUnit: defaultUnit,
    weeks: Math.max(
      1,
      updates.weeks !== undefined ? (Number(updates.weeks) || 1) : existing.weeks,
      maxSheetWeek
    ),
    hasRpeColumn: resolvedHasRpeColumn,
    hasRirColumn: resolvedHasRirColumn,
    sourceFileName: updates.sourceFileName || existing.sourceFileName,
    exercises: mergedExercises,
    // Strictly preserve all saved workout data, warmups, & history + merge new prefilled slots
    warmupExercises: existing.warmupExercises || [],
    warmupLogs: existing.warmupLogs || {},
    sessions:
      shouldImportSheetData && updates.sessions?.length
        ? mergeSheetSessions(existing.sessions, updates.sessions).sessions
        : existing.sessions,
    progress: nextProgress,
    exerciseLogs: nextExerciseLogs,
    previousLogs: nextPreviousLogs,
    createdAt: existing.createdAt,
    updatedAt: now,
  };
}
