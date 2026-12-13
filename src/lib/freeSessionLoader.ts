/**
 * Reading a member's free sessions back into the screen.
 *
 * The card writes; this reads. Both talk to the same collection through the same store, so the
 * list a member sees after a save is the document the save wrote, not a copy kept in memory.
 *
 * Three rules, because a list is easy to get subtly wrong:
 *
 * 1. Read once on mount, then only when something asks: a save that reported it landed, or the
 *    member asking again. No polling.
 * 2. A failed read keeps the list it already had and reports the error. An empty list on failure
 *    would say "you have no sessions", which is a different and worse claim than "we could not
 *    load them".
 * 3. Nothing is shaped here. `loadFreeSessions` already returns FreeSession[], newest day first,
 *    through the read-side sanity pass; the list component filters to its own day. A loader that
 *    grouped or filtered would be a second opinion about the same data.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FreeSession } from './freeSession.js';

export type SessionReader = (ownerUsername: string) => Promise<FreeSession[]>;

export interface SessionLoaderState {
  sessions: FreeSession[];
  loading: boolean;
  /** Why the last read failed, when it did. The list is the last one that worked. */
  error: string | null;
}

export interface SessionLoader {
  get: () => SessionLoaderState;
  subscribe: (listener: (state: SessionLoaderState) => void) => () => void;
  load: () => Promise<FreeSession[]>;
}

/** The loader without React, so it can be proved without a renderer. */
export function createSessionLoader(read: SessionReader, ownerUsername: string): SessionLoader {
  let state: SessionLoaderState = { sessions: [], loading: true, error: null };
  const listeners = new Set<(state: SessionLoaderState) => void>();
  const set = (next: SessionLoaderState) => {
    state = next;
    listeners.forEach((listener) => listener(next));
  };

  const load = async (): Promise<FreeSession[]> => {
    set({ ...state, loading: true, error: null });
    try {
      const sessions = await read(ownerUsername);
      set({ sessions, loading: false, error: null });
      return sessions;
    } catch (err) {
      set({
        sessions: state.sessions,
        loading: false,
        error: err instanceof Error ? err.message : 'free-sessions-read-failed',
      });
      return state.sessions;
    }
  };

  return {
    get: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load,
  };
}

/** Only a save that landed is worth a read: a refused one changed nothing. */
export function refreshAfterSave(result: { ok: boolean }, refresh: () => void): boolean {
  if (!result.ok) return false;
  refresh();
  return true;
}

/** The hook the mount uses: read once, keep the last good list, refresh on demand. */
export function useFreeSessions(ownerUsername: string, read: SessionReader) {
  const [state, setState] = useState<SessionLoaderState>({ sessions: [], loading: true, error: null });
  const loaderRef = useRef<SessionLoader | null>(null);

  useEffect(() => {
    const loader = createSessionLoader(read, ownerUsername);
    loaderRef.current = loader;
    const unsubscribe = loader.subscribe(setState);
    void loader.load();
    return unsubscribe;
  }, [ownerUsername, read]);

  const refresh = useCallback(() => {
    void loaderRef.current?.load();
  }, []);

  return { ...state, refresh };
}
