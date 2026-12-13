/**
 * Set types on the wire.
 *
 * A set type has to survive export and re-import or a member's warm-ups would come back
 * as working sets and their volume would silently grow. The column carries one token per
 * set, in set order, separated by a pipe, the same shape the per-set times column uses.
 *
 * A token the importer does not recognise is read as a working set, which is what a set
 * without a type has always meant. It is never guessed into a warm-up, because that would
 * quietly remove a set from the member's volume.
 */
import type { SetLogEntry, SetType } from '../types.js';

export const SET_TYPES: SetType[] = ['working', 'warmup', 'drop', 'failure'];

const TOKENS: Record<string, SetType> = {
  w: 'working', work: 'working', working: 'working', normal: 'working', regular: 'working',
  u: 'warmup', warm: 'warmup', warmup: 'warmup', 'warm-up': 'warmup', warm_up: 'warmup',
  d: 'drop', drop: 'drop', 'drop-set': 'drop', dropset: 'drop',
  f: 'failure', fail: 'failure', failure: 'failure',
  // Arabic: عمل / إحماء / دروب / فشل
  'عمل': 'working', 'إحماء': 'warmup', 'احماء': 'warmup', 'دروب': 'drop', 'فشل': 'failure',
};

/** One token per set, in set order. A working set is written out too, so nothing is implied. */
export const serializeSetTypes = (entry?: { setEntries?: SetLogEntry[] } | null): string =>
  (entry?.setEntries || []).map((set) => set.setType || 'working').join(' | ');

export const parseSetTypeToken = (token: string): SetType | null => {
  const key = (token || '').trim().toLowerCase();
  if (!key) return null;
  return TOKENS[key] || null;
};

/** Read the column back, one slot per set. */
export const parseSetTypes = (raw: string): (SetType | null)[] =>
  (raw || '').split(/[|\n]/).map((part) => parseSetTypeToken(part));
