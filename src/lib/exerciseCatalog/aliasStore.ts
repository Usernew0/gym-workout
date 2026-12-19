/**
 * The admin's exercise-mapping queue, and the writes a decision makes.
 *
 * Two collections, both admin-only to write:
 *   `exerciseAliases`    one document per name the admin has decided (see aliases.ts)
 *   `exerciseCatalogue`  entries the admin created for a name the catalogue did not have
 *
 * The app reads both and merges them with the built-in catalogue, so a decision is global the
 * moment it is written: the member's own screen resolves the name on its next load, and every plan
 * carrying the name is relinked in the same batch.
 *
 * The queue is built here rather than in the screen because the numbers it shows decide what the
 * admin works on first: how many members and how many logged sets sit on each undecided name.
 */
import { collection, deleteDoc, doc, getDocs, writeBatch, type Firestore } from 'firebase/firestore';
import { db } from '../firebase.js';
import { EXERCISE_ALIAS_COLLECTION, relinkPlans, toAlias, type ExerciseAlias } from './aliases.js';
import type { CatalogExercise } from './types.js';
import type { WorkoutPlan } from '../../types.js';

export const EXERCISE_CATALOGUE_COLLECTION = 'exerciseCatalogue';

// ------------------------------------------------------------------ Firestore

const asDocs = (snapshot: { docs: Array<{ id: string; data: () => any }> }) =>
  snapshot.docs.map((row) => ({ id: row.id, data: row.data() }));

export async function loadAliases(): Promise<ExerciseAlias[]> {
  const snapshot = await getDocs(collection(db, EXERCISE_ALIAS_COLLECTION));
  return asDocs(snapshot).map((row) => ({
    nameKey: row.data.nameKey || row.id,
    name: row.data.name || '',
    catalogueId: row.data.catalogueId || '',
    source: row.data.source === 'create' ? 'create' : 'link',
    decidedBy: row.data.decidedBy || '',
    decidedAt: row.data.decidedAt || '',
  }));
}

/** Every plan in the app. The rules let an admin read them all; a member's screen never calls this. */
export async function loadAllPlans(): Promise<WorkoutPlan[]> {
  const snapshot = await getDocs(collection(db, 'workoutPlans'));
  return asDocs(snapshot).map((row) => ({ ...(row.data as WorkoutPlan), id: (row.data as WorkoutPlan).id || row.id }));
}

export async function loadCreatedEntries(): Promise<CatalogExercise[]> {
  const snapshot = await getDocs(collection(db, EXERCISE_CATALOGUE_COLLECTION));
  return asDocs(snapshot).map((row) => ({ ...(row.data as CatalogExercise), id: (row.data as CatalogExercise).id || row.id }));
}

/**
 * Take one decision back.
 *
 * Only the alias document goes: the plans keep the `catalogueId` a decision already wrote,
 * so nothing a member is looking at changes under them, and the name returns to the queue
 * where it can be decided again. Removing a decision is not a way to unmap history.
 */
export async function deleteDecision(nameKey: string, firestore: Firestore = db): Promise<void> {
  const key = String(nameKey || '').trim();
  if (!key) throw new Error('A decision is identified by its name key.');
  await deleteDoc(doc(firestore, EXERCISE_ALIAS_COLLECTION, key));
}

export interface DecisionInput {
  /** The name being decided, as it appeared. */
  name: string;
  /** The entry it belongs to. */
  catalogueId: string;
  decidedBy: string;
  source?: 'link' | 'create';
  /** The entry to create, when the decision creates one instead of linking. */
  newEntry?: CatalogExercise;
}

export interface DecisionResult {
  alias: ExerciseAlias;
  relinked: { planExercises: number; loggedSets: number; plans: number };
}

/**
 * Write one decision: the alias, any new entry, and the relink of every plan exercise carrying the
 * name, in one batch. Nothing else in the plan is written, so the member's logged sets and ticks
 * are carried through untouched.
 */
export async function commitDecision(
  input: DecisionInput,
  plans: WorkoutPlan[],
  aliases: ExerciseAlias[],
  firestore: Firestore = db
): Promise<DecisionResult> {
  const alias = toAlias(input.name, input.catalogueId, {
    decidedBy: input.decidedBy,
    source: input.source || (input.newEntry ? 'create' : 'link'),
  });
  const relink = relinkPlans(plans, [...aliases.filter((row) => row.nameKey !== alias.nameKey), alias]);
  const batch = writeBatch(firestore);

  if (input.newEntry) {
    batch.set(doc(firestore, EXERCISE_CATALOGUE_COLLECTION, input.newEntry.id), input.newEntry as unknown as Record<string, unknown>);
  }
  batch.set(doc(firestore, EXERCISE_ALIAS_COLLECTION, alias.nameKey), alias as unknown as Record<string, unknown>);

  for (const plan of relink.plans) {
    const original = plans.find((row) => row.id === plan.id);
    if (!original || original === plan) continue;
    const ref = doc(firestore, 'workoutPlans', plan.id);
    const patches: Array<[string, unknown]> = [];
    plan.exercises.forEach((exercise, index) => {
      const before = original.exercises[index] as { catalogueId?: string };
      if ((before?.catalogueId || '') !== (exercise.catalogueId || '')) {
        patches.push([`exercises.${index}.catalogueId`, exercise.catalogueId || '']);
      }
    });
    if (patches.length === 0) continue;
    batch.update(ref, Object.fromEntries(patches) as Record<string, unknown>);
  }

  await batch.commit();
  return { alias, relinked: relink.totals };
}
