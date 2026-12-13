/**
 * The unsaved free session, kept on the device.
 *
 * A workout is recorded in a gym basement with one bar of signal. If the save fails, or the page is
 * reloaded before it succeeds, the member's numbers must still be there when they come back. This
 * module is that safety net, and it holds three rules.
 *
 * 1. It keeps exactly one draft per member: the session in progress. A draft is not a history and
 *    is never merged into one.
 * 2. A draft is cleared only when the save has landed, by the caller. Nothing here decides that a
 *    session is saved.
 * 3. A draft that cannot be read back exactly is dropped rather than repaired: a session that lost
 *    half its sets is worse than an empty screen, because the member would log it again believing
 *    the first attempt was theirs.
 *
 * The storage is passed in, so this is provable without a browser and the app decides which
 * storage it uses.
 */
import type { FreeSession } from './freeSession.js';

export interface DraftStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export const FREE_SESSION_DRAFT_VERSION = 1;

export const draftKey = (username: string): string =>
  `gymworkout_free_session_${(username || 'member').toLowerCase().trim()}_v${FREE_SESSION_DRAFT_VERSION}`;

interface StoredDraft {
  version: number;
  savedAtMs: number;
  session: FreeSession;
}

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * Is this a session this module is willing to hand back?
 *
 * Checked field by field rather than trusted, because the value has been through a string on a
 * device that may have an older build in another tab.
 */
export function isUsableSession(value: unknown): value is FreeSession {
  if (!value || typeof value !== 'object') return false;
  const session = value as Partial<FreeSession>;
  if (typeof session.id !== 'string' || session.id.trim() === '') return false;
  if (typeof session.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(session.date)) return false;
  if (!Array.isArray(session.exercises)) return false;
  return session.exercises.every((exercise) => {
    if (!exercise || typeof exercise !== 'object') return false;
    const row = exercise as unknown as Record<string, unknown>;
    if (typeof row.id !== 'string' || typeof row.name !== 'string') return false;
    if (!Array.isArray(row.sets)) return false;
    return (row.sets as unknown[]).every((set) => {
      if (!set || typeof set !== 'object') return false;
      const entry = set as unknown as Record<string, unknown>;
      return isFiniteNumber(entry.setNumber) && typeof entry.weight === 'string' && typeof entry.reps === 'string';
    });
  });
}

/** Write the draft. A session with no exercise is not worth keeping and clears the slot instead. */
export function writeDraft(storage: DraftStorage, username: string, session: FreeSession, nowMs: number): void {
  const key = draftKey(username);
  if (!session.exercises.length) {
    storage.removeItem(key);
    return;
  }
  const payload: StoredDraft = { version: FREE_SESSION_DRAFT_VERSION, savedAtMs: nowMs, session };
  storage.setItem(key, JSON.stringify(payload));
}

/**
 * Read the draft back, or nothing.
 *
 * A value written by another version, a value that is not JSON, and a value that is missing a
 * field are all treated the same way: no draft, rather than a partial one.
 */
export function readDraft(storage: DraftStorage, username: string): FreeSession | null {
  const raw = storage.getItem(draftKey(username));
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const stored = parsed as Partial<StoredDraft>;
  if (stored.version !== FREE_SESSION_DRAFT_VERSION) return null;
  if (!isUsableSession(stored.session)) return null;
  return stored.session;
}

/** The moment the draft was written, so a screen can say how old it is. Null when there is none. */
export function draftSavedAt(storage: DraftStorage, username: string): number | null {
  const raw = storage.getItem(draftKey(username));
  if (!raw) return null;
  try {
    const stored = JSON.parse(raw) as Partial<StoredDraft>;
    return isFiniteNumber(stored.savedAtMs) ? stored.savedAtMs : null;
  } catch {
    return null;
  }
}

/** Clear the draft, which the caller does only once a save has landed. */
export function clearDraft(storage: DraftStorage, username: string): void {
  storage.removeItem(draftKey(username));
}
