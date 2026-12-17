/**
 * Free sessions in Firestore: one document per session, keyed by the id the model makes.
 *
 * The rules give the owner the write and the delete and give an admin a read, so this module
 * only ever writes the signed-in member's own documents. The owner username is taken from the
 * caller, never from the document, so a session cannot be written under another member's name.
 *
 * A failed write throws and changes nothing here: the caller keeps the session on screen and
 * the draft in `freeSessionDraft.ts` keeps it on the device, which is what makes "not saved"
 * survivable rather than a lost workout.
 */
import { collection, deleteDoc, doc, getDocs, query, setDoc, where } from 'firebase/firestore';
import { db } from './firebase.js';
import { handleFirestoreError, OperationType } from './firebaseService.js';
import { FreeSession } from './freeSession.js';
import type { FreeSessionWriter } from './freeSessionWriter.js';
import {
  FREE_SESSIONS_COLLECTION,
  FreeSessionRecord,
  sessionsFromRecords,
  toSessionRecord,
} from './freeSessionRecord.js';

/** Firestore refuses an undefined value anywhere in a document, so they are dropped first. */
const stripUndefined = (value: any): any => {
  if (Array.isArray(value)) return value.map(stripUndefined);
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (entry === undefined) continue;
      out[key] = stripUndefined(entry);
    }
    return out;
  }
  return value;
};

/** The signed-in member's own sessions, newest day first. */
export async function loadFreeSessions(ownerUsername: string): Promise<FreeSession[]> {
  const owner = String(ownerUsername || '').trim().toLowerCase();
  if (!owner) return [];
  try {
    const snapshot = await getDocs(
      query(collection(db, FREE_SESSIONS_COLLECTION), where('ownerUsername', '==', owner))
    );
    // `hasPendingWrites` is the difference between a workout the server holds and one this device
    // is still trying to write; the read-side check drops the second, so the list only ever shows
    // what is actually recorded. See `sessionsFromRecords`.
    return sessionsFromRecords(
      snapshot.docs.map((entry) => ({
        id: entry.id,
        data: entry.data(),
        pending: entry.metadata.hasPendingWrites,
      }))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, FREE_SESSIONS_COLLECTION);
    throw err;
  }
}

/**
 * Save one session under the member's own name.
 *
 * A set with merge on the session id, so saving the same session twice replaces it instead of
 * duplicating it, and a save that only carries part of the session leaves the rest in place.
 */
export async function saveFreeSession(session: FreeSession, ownerUsername: string): Promise<FreeSessionRecord> {
  const record = toSessionRecord(session, ownerUsername);
  if (!record.ownerUsername) throw new Error('A free session needs an owner.');
  try {
    await setDoc(doc(db, FREE_SESSIONS_COLLECTION, record.id), stripUndefined(record), { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${FREE_SESSIONS_COLLECTION}/${record.id}`);
    throw err;
  }
  return record;
}

/** Delete one session. The rules allow this for its owner only. */
export async function deleteFreeSessionDoc(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, FREE_SESSIONS_COLLECTION, id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${FREE_SESSIONS_COLLECTION}/${id}`);
    throw err;
  }
}

/**
 * The real writer, in the shape the card already takes.
 *
 * Swapping it in is one line in the mount: the card, its props and the draft do not change.
 * It answers `ok: false` with the reason when the write does not land, which is what makes the
 * screen say "not saved" instead of pretending, and what keeps the draft on the device.
 */
export function freeSessionWriterFor(ownerUsername: string): FreeSessionWriter {
  return {
    save: async (session) => {
      try {
        await saveFreeSession(session, ownerUsername);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'free-session-write-failed' };
      }
    },
  };
}
