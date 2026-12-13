/**
 * Where catalogue decisions live: append-only rows, nothing ever updated in place.
 *
 * Two collections, one document per decision:
 *   catalogueVideoRows     one row per video decision (a seed row is never stored here;
 *                          the seed ships with the build)
 *   catalogueExerciseRows  one row per catalogue-field decision
 *
 * and one counter document:
 *   adminSettings/catalogueSeq   { video: n, exercise: n }
 *
 * `seq` is the append order inside the store, taken inside the same transaction that
 * writes the row, so two admins deciding at the same moment cannot share a sequence
 * number. Nothing here reads the counters for a decision: the newest row for a key is
 * found by its `checkedAt` and `seq`, which is what makes a stale write detectable.
 *
 * Rows are never updated or deleted by this module. A correction is a new row that
 * points at the one it replaces (see server/catalogueAdminPolicy.ts).
 */
import { getAdminDb } from './firestoreAdmin.js';
import type { VideoRow } from '../src/lib/exerciseCatalog/library/types.js';
import type { AdminExerciseRow } from './catalogueAdminPolicy.js';

export const VIDEO_ROWS_COLLECTION = 'catalogueVideoRows';
export const EXERCISE_ROWS_COLLECTION = 'catalogueExerciseRows';
export const SEQ_COUNTER_DOC = 'catalogueSeq';

export interface CatalogueAdminRows {
  videos: VideoRow[];
  exercises: AdminExerciseRow[];
}

export interface CatalogueAdminStore {
  /** Every stored decision, in append order. Seed rows are added by the caller. */
  read(): Promise<CatalogueAdminRows>;
  /** Appends one video decision and returns the stored row, with its sequence. */
  appendVideo(row: Omit<VideoRow, 'seq'>): Promise<VideoRow>;
  /** Appends one exercise decision and returns the stored row, with its sequence. */
  appendExercise(row: Omit<AdminExerciseRow, 'seq'>): Promise<AdminExerciseRow>;
}

const pad = (value: number) => `r${String(value).padStart(9, '0')}`;

const bySeq = <T extends { seq?: number }>(a: T, b: T) => (a.seq ?? 0) - (b.seq ?? 0);

/** Firestore-backed store. Every write is a transaction; nothing is ever merged over. */
export function firestoreCatalogueAdminStore(): CatalogueAdminStore {
  return {
    async read() {
      const db = await getAdminDb();
      if (!db) return { videos: [], exercises: [] };
      const [videos, exercises] = await Promise.all([
        db.collection(VIDEO_ROWS_COLLECTION).get(),
        db.collection(EXERCISE_ROWS_COLLECTION).get(),
      ]);
      return {
        videos: videos.docs.map((doc: any) => doc.data() as VideoRow).sort(bySeq),
        exercises: exercises.docs.map((doc: any) => doc.data() as AdminExerciseRow).sort(bySeq),
      };
    },

    async appendVideo(row) {
      const db = await getAdminDb();
      if (!db) throw new Error('Database unavailable');
      return db.runTransaction(async (tx: any) => {
        const counterRef = db.collection('adminSettings').doc(SEQ_COUNTER_DOC);
        const snap = await tx.get(counterRef);
        const data = snap.exists ? snap.data() || {} : {};
        const next = (Number(data.video) || 0) + 1;
        const stored: VideoRow = { ...row, seq: next };
        tx.set(counterRef, { video: next, exercise: Number(data.exercise) || 0 }, { merge: true });
        tx.set(db.collection(VIDEO_ROWS_COLLECTION).doc(pad(next)), stored);
        return stored;
      });
    },

    async appendExercise(row) {
      const db = await getAdminDb();
      if (!db) throw new Error('Database unavailable');
      return db.runTransaction(async (tx: any) => {
        const counterRef = db.collection('adminSettings').doc(SEQ_COUNTER_DOC);
        const snap = await tx.get(counterRef);
        const data = snap.exists ? snap.data() || {} : {};
        const next = (Number(data.exercise) || 0) + 1;
        const stored: AdminExerciseRow = { ...row, seq: next };
        tx.set(counterRef, { video: Number(data.video) || 0, exercise: next }, { merge: true });
        tx.set(db.collection(EXERCISE_ROWS_COLLECTION).doc(pad(next)), stored);
        return stored;
      });
    },
  };
}

/** In-memory store: the endpoint fixtures and the local server proof use this. */
export function memoryCatalogueAdminStore(seed: CatalogueAdminRows = { videos: [], exercises: [] }): CatalogueAdminStore {
  const rows: CatalogueAdminRows = { videos: [...seed.videos], exercises: [...seed.exercises] };
  let seq = [...rows.videos, ...rows.exercises].reduce((max, row) => Math.max(max, row.seq ?? 0), 0);
  return {
    async read() {
      return { videos: [...rows.videos], exercises: [...rows.exercises] };
    },
    async appendVideo(row) {
      const stored: VideoRow = { ...row, seq: ++seq };
      rows.videos.push(stored);
      return stored;
    },
    async appendExercise(row) {
      const stored: AdminExerciseRow = { ...row, seq: ++seq };
      rows.exercises.push(stored);
      return stored;
    },
  };
}

let activeStore: CatalogueAdminStore | null = null;

/** Point the endpoint at another store. The fixtures call this; nothing else does. */
export function setCatalogueAdminStore(store: CatalogueAdminStore | null): void {
  activeStore = store;
}

export function catalogueAdminStore(): CatalogueAdminStore {
  if (!activeStore) activeStore = firestoreCatalogueAdminStore();
  return activeStore;
}

/** The stored rows, or an empty set when the database is unavailable. */
export async function readCatalogueAdminRows(): Promise<CatalogueAdminRows> {
  try {
    return await catalogueAdminStore().read();
  } catch (err) {
    // A read failure must not take the admin screen down: it shows the seed only,
    // and any write still goes through the store (which fails loudly if it cannot).
    // eslint-disable-next-line no-console
    console.error('[catalogue] could not read stored decisions', err);
    return { videos: [], exercises: [] };
  }
}
