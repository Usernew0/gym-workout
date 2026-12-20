/**
 * The audit trail, written on the server.
 *
 * The browser used to append to `activityLogs` directly, which needed a Firestore
 * client session the panel does not have (the custom token is issued by the server,
 * but the client Firestore session is not what authorises these writes), so every
 * admin load logged "permission-denied" and the entry was silently dropped. These
 * helpers write with the service account instead: one code path, one place that
 * decides whose name goes on the entry.
 */
import crypto from 'crypto';
import { getAdminDb } from './firestoreAdmin.js';

export interface ActivityLogInput {
  username: string;
  action: string;
  details: string;
}

export interface ActivityLogEntry {
  id: string;
  username: string;
  action: string;
  details: string;
  timestamp: string;
}

const MAX_USERNAME = 100;
const MAX_ACTION = 100;
const MAX_DETAILS = 1000;

function cut(value: unknown, max: number): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function cleanActivityLog(input: ActivityLogInput): Omit<ActivityLogEntry, 'id' | 'timestamp'> {
  return {
    username: cut(input?.username, MAX_USERNAME) || 'Unknown User',
    action: cut(input?.action, MAX_ACTION) || 'event',
    details: cut(input?.details, MAX_DETAILS),
  };
}

/**
 * Where the trail is stored. Firestore in production; the fixtures point it at memory so
 * a save's audit lines can be asserted without a database.
 */
/**
 * Every row, both stores.
 *
 * The security screen reads the activity trail and its Supabase mirror merged, so
 * "clear the security logs" is clearing that trail: a partial delete would leave the
 * screen repopulating itself from the other store, which is the bug this whole screen
 * already had once. Batched so a long trail does not become one huge delete.
 */
export async function clearActivityLogs(): Promise<{ firestore: number; supabase: number }> {
  let firestore = 0;
  try {
    const db = await getAdminDb();
    if (db) {
      for (let pass = 0; pass < 40; pass += 1) {
        const snap = await db.collection('activityLogs').limit(400).get();
        if (snap.empty) break;
        const batch = db.batch();
        snap.docs.forEach((doc: any) => batch.delete(doc.ref));
        await batch.commit();
        firestore += snap.size;
        if (snap.size < 400) break;
      }
    }
  } catch {
    // A failed clear leaves the rows where they are; the caller reports what went.
  }

  let supabase = 0;
  try {
    const { getServerSupabaseClient } = await import('./supabaseProxy.js');
    const { client, configured } = getServerSupabaseClient();
    if (configured && client) {
      const { count } = await client.from('activity_logs').select('id', { count: 'exact', head: true });
      const { error } = await client.from('activity_logs').delete().not('id', 'is', null);
      if (!error) supabase = Number(count || 0);
    }
  } catch {
    // Same: nothing is claimed that did not happen.
  }
  return { firestore, supabase };
}

/**
 * The same purge, on the Supabase mirror.
 *
 * The trail is written twice: the server writes Firestore, and the sync mirrors it into
 * Supabase, which the security screen also reads. Purging only Firestore made the rows
 * vanish from the list and come back on the next load, because the mirror still held
 * them: exactly the bug an admin reported after pressing Clean up test rows.
 */
export async function purgeSupabaseActivityLogs(): Promise<number> {
  const { getServerSupabaseClient } = await import('./supabaseProxy.js');
  const { client, configured } = getServerSupabaseClient();
  if (!configured || !client) return 0;
  let removed = 0;
  // The predicate is the same function Firestore uses, so "what the cleanup removes" is
  // one definition and cannot drift between the two stores.
  for (let pass = 0; pass < 10; pass += 1) {
    const { data, error } = await client
      .from('activity_logs')
      .select('id, action, details')
      .range(0, 999);
    if (error || !Array.isArray(data) || data.length === 0) break;
    const doomed = data
      .filter((row: any) => isSeededOrMalformed({ action: row?.action, details: row?.details }))
      .map((row: any) => row.id)
      .filter(Boolean);
    if (doomed.length === 0) break;
    const { error: deleteError } = await client.from('activity_logs').delete().in('id', doomed);
    if (deleteError) break;
    removed += doomed.length;
    if (data.length < 1000) break;
  }
  return removed;
}

export interface ActivityLogStore {
  write(entry: ActivityLogEntry): Promise<ActivityLogEntry>;
  /**
   * Newest first. `actions` narrows the read at the source, so a screen that needs three
   * kinds of line does not pull the whole trail and filter it in the browser.
   */
  list(limit: number, actions?: string[]): Promise<ActivityLogEntry[]>;
  /** Removes the rows that were never a real event. Returns how many went. */
  purge(): Promise<number>;
  /** Removes one row by id. Returns true when a row went. */
  remove(id: string): Promise<boolean>;
}

/**
 * A row that must not survive as history: what the simulate control wrote, and any row
 * whose "IP" field holds something that is not an address (the site hostname was being
 * written there). A row with no address at all is a different thing and stays.
 */
export function isSeededOrMalformed(entry: { action?: string; details?: string }): boolean {
  const action = String(entry.action || '').toLowerCase();
  const details = String(entry.details || '');
  if (action.includes('simulated') || /simulated test event/i.test(details)) return true;
  const match = details.match(/IP:\s*([^\s|,;]+)/i);
  if (!match) return false;
  const value = match[1].trim();
  const isV4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(value);
  const isV6 = /^[0-9a-f]{0,4}(:[0-9a-f]{0,4}){2,7}$/i.test(value);
  return !isV4 && !isV6;
}

export function firestoreActivityLogStore(): ActivityLogStore {
  return {
    async write(entry) {
      const db = await getAdminDb();
      if (!db) throw new Error('Database unavailable');
      await db.collection('activityLogs').doc(entry.id).set(entry);
      return entry;
    },
    async remove(id) {
      const db = await getAdminDb();
      if (!db) return false;
      const ref = db.collection('activityLogs').doc(String(id));
      const snap = await ref.get();
      if (!snap.exists) return false;
      await ref.delete();
      return true;
    },
    async purge() {
      const db = await getAdminDb();
      if (!db) return 0;
      const snap = await db.collection('activityLogs').limit(1000).get();
      let deleted = 0;
      for (const doc of snap.docs) {
        const data = doc.data() || {};
        if (!isSeededOrMalformed({ action: data.action, details: data.details })) continue;
        await doc.ref.delete();
        deleted += 1;
      }
      return deleted;
    },
    async list(limit, actions) {
      const db = await getAdminDb();
      if (!db) return [];
      const wanted = Math.min(Math.max(Number(limit) || 200, 1), 500);
      const filter = Array.isArray(actions) ? actions.filter(Boolean).slice(0, 30) : [];
      // One filter field only. `where('action','in',…)` plus `orderBy('timestamp')` would
      // need a composite index that this project does not have, and a missing index is a
      // failed read, not a slow one. Firestore indexes `action` on its own, so the filter
      // goes to the server and the sort happens here.
      let query: any = db.collection('activityLogs');
      query = filter.length
        ? query.where('action', 'in', filter)
        : query.orderBy('timestamp', 'desc');
      const snap = await query.limit(filter.length ? Math.min(wanted, 300) : wanted).get();
      const rows: ActivityLogEntry[] = [];
      snap.forEach((doc: any) => {
        const data = doc.data() || {};
        rows.push({
          id: String(data.id || doc.id),
          username: String(data.username || 'Unknown User'),
          action: String(data.action || 'event'),
          details: String(data.details || ''),
          timestamp: String(data.timestamp || ''),
        });
      });
      if (filter.length) {
        rows.sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));
      }
      return rows;
    },
  };
}

/** In-memory store for the fixtures. Nothing in production calls this. */
export function memoryActivityLogStore(seed: ActivityLogEntry[] = []): ActivityLogStore {
  let rows: ActivityLogEntry[] = [...seed];
  return {
    async purge() {
      const before = rows.length;
      rows = rows.filter((row) => !isSeededOrMalformed({ action: row.action, details: row.details }));
      return before - rows.length;
    },
    async remove(id) {
      const before = rows.length;
      rows = rows.filter((row) => row.id !== id);
      return rows.length !== before;
    },
    async write(entry) {
      rows.push(entry);
      return entry;
    },
    async list(limit, actions) {
      const filter = Array.isArray(actions) ? actions.filter(Boolean) : [];
      return [...rows]
        .filter((row) => (filter.length ? filter.includes(row.action) : true))
        .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
        .slice(0, Math.min(Math.max(limit, 1), 500));
    },
  };
}

let activeActivityStore: ActivityLogStore | null = null;

/** Point the trail at another store. The fixtures call this; nothing else does. */
export function setActivityLogStore(store: ActivityLogStore | null): void {
  activeActivityStore = store;
}

function activityStore(): ActivityLogStore {
  if (!activeActivityStore) activeActivityStore = firestoreActivityLogStore();
  return activeActivityStore;
}

/** Returns the stored entry, or null when the server has no database configured. */
export async function writeActivityLog(input: ActivityLogInput): Promise<ActivityLogEntry | null> {
  const clean = cleanActivityLog(input);
  const id = `log_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const entry: ActivityLogEntry = { id, ...clean, timestamp: new Date().toISOString() };
  try {
    return await activityStore().write(entry);
  } catch {
    // No database configured (local run) is not an error worth failing a save over.
    return null;
  }
}

/** Newest first. Returns [] when the database is unavailable or the read fails. */
export async function listActivityLogs(
  limit = 200,
  actions?: string[]
): Promise<ActivityLogEntry[]> {
  const wanted = Math.min(Math.max(Number(limit) || 200, 1), 500);
  try {
    return await activityStore().list(wanted, actions);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[activity-log] list failed', err);
    return [];
  }
}

/**
 * Remove one row from the trail.
 *
 * Only the caller that has already checked the row is one it may remove should use this:
 * the id is the whole input, so the decision about what may go is not made here.
 */
export async function removeActivityLog(id: string): Promise<boolean> {
  const key = String(id || '').trim();
  if (!key) return false;
  try {
    return await activityStore().remove(key);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[activity-log] remove failed', err);
    return false;
  }
}

/** Deletes the seeded and malformed rows. Returns how many were removed. */
export async function purgeSeededActivityLogs(): Promise<number> {
  try {
    return await activityStore().purge();
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[activity-log] purge failed', err);
    return 0;
  }
}
