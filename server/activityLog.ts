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

/** Returns the stored entry, or null when the server has no database configured. */
export async function writeActivityLog(input: ActivityLogInput): Promise<ActivityLogEntry | null> {
  const db = await getAdminDb();
  if (!db) return null;
  const clean = cleanActivityLog(input);
  const id = `log_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const entry: ActivityLogEntry = { id, ...clean, timestamp: new Date().toISOString() };
  await db.collection('activityLogs').doc(id).set(entry);
  return entry;
}

/** Newest first. Returns [] when the database is unavailable or the read fails. */
export async function listActivityLogs(limit = 200): Promise<ActivityLogEntry[]> {
  const db = await getAdminDb();
  if (!db) return [];
  const wanted = Math.min(Math.max(Number(limit) || 200, 1), 500);
  try {
    const snap = await db.collection('activityLogs').orderBy('timestamp', 'desc').limit(wanted).get();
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
  } catch (err) {
    // A missing index or an empty collection is not worth failing the panel over.
    // eslint-disable-next-line no-console
    console.error('[activity-log] list failed', err);
    return [];
  }
}
