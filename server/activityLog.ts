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
export interface ActivityLogStore {
  write(entry: ActivityLogEntry): Promise<ActivityLogEntry>;
  list(limit: number): Promise<ActivityLogEntry[]>;
}

export function firestoreActivityLogStore(): ActivityLogStore {
  return {
    async write(entry) {
      const db = await getAdminDb();
      if (!db) throw new Error('Database unavailable');
      await db.collection('activityLogs').doc(entry.id).set(entry);
      return entry;
    },
    async list(limit) {
      const db = await getAdminDb();
      if (!db) return [];
      const snap = await db.collection('activityLogs').orderBy('timestamp', 'desc').limit(limit).get();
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
      return rows;
    },
  };
}

/** In-memory store for the fixtures. Nothing in production calls this. */
export function memoryActivityLogStore(seed: ActivityLogEntry[] = []): ActivityLogStore {
  const rows: ActivityLogEntry[] = [...seed];
  return {
    async write(entry) {
      rows.push(entry);
      return entry;
    },
    async list(limit) {
      return [...rows]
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
export async function listActivityLogs(limit = 200): Promise<ActivityLogEntry[]> {
  const wanted = Math.min(Math.max(Number(limit) || 200, 1), 500);
  try {
    return await activityStore().list(wanted);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[activity-log] list failed', err);
    return [];
  }
}
