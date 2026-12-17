/**
 * The shape a free session takes in Firestore, and the shape it has to be in to come back.
 *
 * One document per session in `freeSessions`, keyed by the id the model makes
 * (`fs-<local day>-<ms>`), with `ownerUsername` as the only owner key: the rules pin it on
 * create and on update, so a session can never be rewritten to another member's name, and
 * there is no second key that no rule enforces.
 *
 * Nothing on the server checks these numbers. So the record is capped on the way out and
 * checked on the way in: a set that fails the bounds in freeSession.ts is dropped by the
 * summary that names it, and a document that is not a session at all is refused here rather
 * than rendered as one.
 */
import type { SetLogEntry, SetType, WeightUnit } from '../types.js';
import { FreeSession, FreeSessionExercise, sortSessions } from './freeSession.js';

export const FREE_SESSIONS_COLLECTION = 'freeSessions';

/** The same numbers the rules enforce, so a document the app would refuse to draw is not
 *  written in the first place. */
export const FREE_SESSION_CAPS = { title: 200, note: 200, exercises: 60, setsPerExercise: 30 } as const;

export interface FreeSessionRecord extends FreeSession {
  /** The only owner key on the document. Lowercase, pinned by the rules. */
  ownerUsername: string;
  createdAt: string;
  updatedAt: string;
}

const capText = (value: string | undefined, max: number): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
};

const text = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.slice(0, max) : value === undefined || value === null ? '' : String(value).slice(0, max);

/**
 * The document to write.
 *
 * Saving twice on the same id replaces rather than duplicates (a set with merge), so the
 * caps are applied on every save rather than only on the first one.
 */
export function toSessionRecord(
  session: FreeSession,
  ownerUsername: string,
  now: Date = new Date()
): FreeSessionRecord {
  const stamp = now.toISOString();
  const record: FreeSessionRecord = {
    id: session.id,
    date: session.date,
    ownerUsername: String(ownerUsername || '').trim().toLowerCase(),
    createdAt: (session as { createdAt?: string }).createdAt || stamp,
    updatedAt: stamp,
    exercises: session.exercises.slice(0, FREE_SESSION_CAPS.exercises).map((exercise) => ({
      ...exercise,
      sets: exercise.sets.slice(0, FREE_SESSION_CAPS.setsPerExercise),
    })),
  };
  const title = capText(session.title, FREE_SESSION_CAPS.title);
  if (title) record.title = title;
  const note = capText(session.note, FREE_SESSION_CAPS.note);
  if (note) record.note = note;
  if (session.startedAt) record.startedAt = session.startedAt;
  if (session.endedAt) record.endedAt = session.endedAt;
  return record;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A document from Firestore, or null when it is not a session.
 *
 * A document without an id or a local day cannot be placed on a calendar, so it is refused
 * rather than guessed at. Everything else is kept in the shape the app knows: unknown fields
 * are dropped, sets are numbered in order, and the unit is kept only when it is one of the two
 * the app understands.
 */
export function sanitizeFreeSession(raw: any, fallbackId = ''): FreeSession | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : fallbackId;
  const date = typeof raw.date === 'string' ? raw.date.trim() : '';
  if (!id || !DAY.test(date)) return null;

  const exercises: FreeSessionExercise[] = [];
  const rawExercises = Array.isArray(raw.exercises) ? raw.exercises : [];
  for (const item of rawExercises.slice(0, FREE_SESSION_CAPS.exercises)) {
    if (!item || typeof item !== 'object') continue;
    const sets: SetLogEntry[] = [];
    const rawSets = Array.isArray(item.sets) ? item.sets : [];
    for (const entry of rawSets.slice(0, FREE_SESSION_CAPS.setsPerExercise)) {
      if (!entry || typeof entry !== 'object') continue;
      const setNumber = Number(entry.setNumber);
      const set: SetLogEntry = {
        setNumber: Number.isFinite(setNumber) ? setNumber : sets.length + 1,
        weight: text(entry.weight, 24),
        reps: text(entry.reps, 24),
      };
      const SET_TYPES = ['working', 'warmup', 'drop', 'failure'];
      if (typeof entry.setType === 'string' && SET_TYPES.includes(entry.setType)) set.setType = entry.setType as SetType;
      if (entry.unit === 'kg' || entry.unit === 'lbs') set.unit = entry.unit as WeightUnit;
      if (typeof entry.rpe === 'string') set.rpe = entry.rpe.slice(0, 8);
      if (typeof entry.rir === 'string') set.rir = entry.rir.slice(0, 8);
      sets.push(set);
    }
    exercises.push({
      id: text(item.id, 64) || `fse-${exercises.length + 1}`,
      name: text(item.name, 120),
      ...(typeof item.catalogueId === 'string' && item.catalogueId ? { catalogueId: item.catalogueId.slice(0, 120) } : {}),
      sets,
    });
  }

  const session: FreeSession = { id, date, exercises };
  const title = capText(raw.title, FREE_SESSION_CAPS.title);
  if (title) session.title = title;
  const note = capText(raw.note, FREE_SESSION_CAPS.note);
  if (note) session.note = note;
  if (typeof raw.startedAt === 'string' && raw.startedAt.trim()) session.startedAt = raw.startedAt.trim();
  if (typeof raw.endedAt === 'string' && raw.endedAt.trim()) session.endedAt = raw.endedAt.trim();
  if (typeof raw.updatedAt === 'string' && raw.updatedAt.trim()) session.updatedAt = raw.updatedAt.trim();
  return session;
}

/**
 * A member's sessions, newest day first, with anything unreadable left out.
 *
 * `pending` marks a document this device wrote that the server has not accepted yet. Firestore
 * applies a write to the local cache first, so a read taken while the write is still in flight —
 * or one that fell back to the cache because the backend could not be reached — hands back a
 * document that is not on the server at all. Rendering it would put a row under «المتسجل هنا» for
 * a workout that is not recorded, and the row would vanish without a word if the write were then
 * refused. So a pending document is not a session yet: it comes back on the next read once the
 * write lands, which is exactly when the card is allowed to say it was saved.
 */
export function sessionsFromRecords(records: Array<{ id: string; data: any; pending?: boolean }>): FreeSession[] {
  const out: FreeSession[] = [];
  for (const record of records) {
    if (record.pending) continue;
    const session = sanitizeFreeSession({ ...record.data, id: record.data?.id || record.id }, record.id);
    if (session) out.push(session);
  }
  return sortSessions(out);
}
