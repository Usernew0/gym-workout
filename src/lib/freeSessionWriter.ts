/**
 * How a free session gets saved, and the shape the real writer will have.
 *
 * The card never talks to storage. It calls a writer that answers one question: did this land?
 * Until the `freeSessions` collection exists, the app is mounted with `unconfiguredWriter`, which
 * answers honestly that it did not land, so the screen says so and the draft keeps the workout.
 * Swapping in the real writer is one line: the card and its props do not change.
 */
import type { FreeSession } from './freeSession.js';

export interface SaveResult {
  ok: boolean;
  /** Why it did not land, when it did not. Shown to the member as a plain sentence. */
  error?: string;
}

export interface FreeSessionWriter {
  save: (session: FreeSession) => Promise<SaveResult>;
}

/** The writer the app is mounted with until the collection lands. It never claims a save. */
export const unconfiguredWriter: FreeSessionWriter = {
  save: async () => ({ ok: false, error: 'free-sessions-not-configured' }),
};

/** A writer for proofs and the harness: it can be told to land or to fail, and it records calls. */
export function fakeWriter(options: { fail?: boolean } = {}): FreeSessionWriter & { saved: FreeSession[] } {
  const saved: FreeSession[] = [];
  return {
    saved,
    save: async (session: FreeSession) => {
      if (options.fail) return { ok: false, error: 'refused-by-test' };
      saved.push(session);
      return { ok: true };
    },
  };
}
