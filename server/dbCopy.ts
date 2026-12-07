/**
 * Cross-database copy: target credentials, connection tests and (later) the copy itself.
 *
 * Credentials live only here, on the server. They are encrypted with AES-256-GCM using a key
 * derived from DB_COPY_KEY (falling back to SESSION_SECRET) and stored in a collection the
 * Firestore rules keep shut to browsers. No endpoint returns a secret: the panel sees the label,
 * the project/host identifier, the last four characters of the key, and when it was last tested.
 */

import crypto from 'node:crypto';
import { getAdminDb } from './firestoreAdmin.js';

const TARGET_COLLECTION = 'dbCopyTargets';
const ALGO = 'aes-256-gcm';
const KEY_SALT = 'gym-dbcopy-v1';

export const COPY_TABLES = [
  'user_accounts',
  'profiles',
  'admin_settings',
  'workout_plans',
  'activity_logs',
] as const;

export type CopyTable = (typeof COPY_TABLES)[number];
export type TargetKind = 'supabase' | 'firebase';

export interface SupabaseCredentials {
  projectUrl: string;
  serviceRoleKey: string;
}

export interface FirebaseCredentials {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

export interface TargetView {
  id: string;
  label: string;
  kind: TargetKind;
  identifier: string;
  keyHint: string;
  createdAt: string;
  updatedAt: string;
  lastTestedAt?: string;
  lastTestOk?: boolean;
  lastTestMessage?: string;
}

export interface Result {
  status: number;
  json: any;
}

function copyKey(): Buffer | null {
  const secret = String(process.env.DB_COPY_KEY || process.env.SESSION_SECRET || '').trim();
  if (!secret) return null;
  return crypto.scryptSync(secret, KEY_SALT, 32);
}

export function isCopyConfigured(): boolean {
  return copyKey() !== null;
}

/** `v1.<iv>.<tag>.<ciphertext>`, all base64url. */
export function encryptCredentials(payload: unknown): string {
  const key = copyKey();
  if (!key) throw new Error('DB_COPY_KEY or SESSION_SECRET is not configured');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const plain = Buffer.from(JSON.stringify(payload), 'utf8');
  const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64url'), tag.toString('base64url'), enc.toString('base64url')].join('.');
}

export function decryptCredentials<T>(blob: string): T {
  const key = copyKey();
  if (!key) throw new Error('DB_COPY_KEY or SESSION_SECRET is not configured');
  const [version, ivB64, tagB64, dataB64] = String(blob || '').split('.');
  if (version !== 'v1' || !ivB64 || !tagB64 || !dataB64) throw new Error('Unreadable credential blob');
  const decipher = crypto.createDecipheriv(ALGO, key, Buffer.from(ivB64, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  const plain = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64url')), decipher.final()]);
  return JSON.parse(plain.toString('utf8')) as T;
}

function cleanId(value: unknown): string {
  const id = String(value || '').trim();
  return /^[A-Za-z0-9_-]{1,128}$/.test(id) ? id : '';
}

function normaliseUrl(value: unknown): string {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (!/^https?:$/.test(url.protocol)) return '';
    return `${url.protocol}//${url.host}`;
  } catch {
    return '';
  }
}

function keyHint(secret: string): string {
  const clean = String(secret || '').trim();
  return clean ? `…${clean.slice(-4)}` : '';
}

function toView(id: string, data: any): TargetView {
  return {
    id,
    label: String(data?.label || ''),
    kind: data?.kind === 'firebase' ? 'firebase' : 'supabase',
    identifier: String(data?.identifier || ''),
    keyHint: String(data?.keyHint || ''),
    createdAt: String(data?.createdAt || ''),
    updatedAt: String(data?.updatedAt || ''),
    lastTestedAt: data?.lastTestedAt ? String(data.lastTestedAt) : undefined,
    lastTestOk: typeof data?.lastTestOk === 'boolean' ? data.lastTestOk : undefined,
    lastTestMessage: data?.lastTestMessage ? String(data.lastTestMessage) : undefined,
  };
}

/** Validates and normalises the credentials the panel submits. Returns an error string on failure. */
export function parseCredentials(kind: TargetKind, raw: any): { credentials?: SupabaseCredentials | FirebaseCredentials; identifier?: string; error?: string } {
  if (kind === 'supabase') {
    const projectUrl = normaliseUrl(raw?.projectUrl);
    const serviceRoleKey = String(raw?.serviceRoleKey || '').trim();
    if (!projectUrl) return { error: 'A valid Supabase project URL is required' };
    if (serviceRoleKey.length < 20) return { error: 'A Supabase service_role key is required' };
    return { credentials: { projectUrl, serviceRoleKey }, identifier: projectUrl };
  }
  if (kind === 'firebase') {
    const projectId = String(raw?.projectId || '').trim();
    const clientEmail = String(raw?.clientEmail || '').trim();
    const privateKey = String(raw?.privateKey || '').trim();
    if (!/^[a-z0-9-]{4,64}$/i.test(projectId)) return { error: 'A valid Firebase project id is required' };
    if (!/^[^@\s]+@[^@\s]+$/.test(clientEmail)) return { error: 'A valid service account client email is required' };
    if (!privateKey.includes('PRIVATE KEY')) return { error: 'The service account private key is required' };
    return { credentials: { projectId, clientEmail, privateKey }, identifier: projectId };
  }
  return { error: 'Unknown target kind' };
}

export async function listTargets(): Promise<Result> {
  const db = await getAdminDb();
  if (!db) return { status: 503, json: { success: false, error: 'Database unavailable' } };
  const snap = await db.collection(TARGET_COLLECTION).get();
  const targets: TargetView[] = [];
  snap.forEach((doc: any) => targets.push(toView(doc.id, doc.data())));
  targets.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return { status: 200, json: { success: true, targets } };
}

export async function saveTarget(body: any): Promise<Result> {
  if (!isCopyConfigured()) return { status: 503, json: { success: false, error: 'Copy targets are not configured (DB_COPY_KEY or SESSION_SECRET missing)' } };
  const db = await getAdminDb();
  if (!db) return { status: 503, json: { success: false, error: 'Database unavailable' } };
  const label = String(body?.label || '').trim().slice(0, 80);
  const kind: TargetKind = body?.kind === 'firebase' ? 'firebase' : 'supabase';
  if (!label) return { status: 400, json: { success: false, error: 'A label is required' } };
  const parsed = parseCredentials(kind, body?.credentials || {});
  if (parsed.error) return { status: 400, json: { success: false, error: parsed.error } };
  const now = new Date().toISOString();
  const id = cleanId(body?.id) || `target_${Date.now()}`;
  const ref = db.collection(TARGET_COLLECTION).doc(id);
  const existing = await ref.get();
  const hint = keyHint(kind === 'supabase' ? (parsed.credentials as SupabaseCredentials).serviceRoleKey : (parsed.credentials as FirebaseCredentials).privateKey);
  await ref.set(
    {
      id,
      label,
      kind,
      identifier: parsed.identifier || '',
      keyHint: hint,
      credentials: encryptCredentials(parsed.credentials),
      createdAt: existing.exists ? existing.data()?.createdAt || now : now,
      updatedAt: now,
      // A new credential invalidates the last test result.
      lastTestedAt: null,
      lastTestOk: null,
      lastTestMessage: null,
    },
    { merge: true }
  );
  const view = toView(id, { ...(existing.exists ? existing.data() : {}), label, kind, identifier: parsed.identifier, keyHint: hint, createdAt: now, updatedAt: now });
  return { status: 200, json: { success: true, target: view } };
}

export async function deleteTarget(body: any): Promise<Result> {
  const db = await getAdminDb();
  if (!db) return { status: 503, json: { success: false, error: 'Database unavailable' } };
  const id = cleanId(body?.id);
  if (!id) return { status: 400, json: { success: false, error: 'id is required' } };
  await db.collection(TARGET_COLLECTION).doc(id).delete();
  return { status: 200, json: { success: true, deleted: id } };
}

async function loadTarget(id: string): Promise<{ doc: any; credentials: any } | { error: string; status: number }> {
  const db = await getAdminDb();
  if (!db) return { error: 'Database unavailable', status: 503 };
  const snap = await db.collection(TARGET_COLLECTION).doc(id).get();
  if (!snap.exists) return { error: 'Target not found', status: 404 };
  const data = snap.data() || {};
  try {
    return { doc: data, credentials: decryptCredentials(data.credentials) };
  } catch {
    return { error: 'Stored credentials could not be decrypted with the current key', status: 500 };
  }
}

/** Reachability check. Never writes anything. */
export async function testTarget(body: any): Promise<Result> {
  const id = cleanId(body?.id);
  if (!id) return { status: 400, json: { success: false, error: 'id is required' } };
  const loaded = await loadTarget(id);
  if ('error' in loaded) return { status: loaded.status, json: { success: false, error: loaded.error } };
  const db = await getAdminDb();
  const now = new Date().toISOString();
  let ok = false;
  let message = '';

  if (loaded.doc.kind === 'supabase') {
    const creds = loaded.credentials as SupabaseCredentials;
    try {
      const res = await fetch(`${creds.projectUrl}/rest/v1/user_accounts?select=id&limit=1`, {
        headers: { apikey: creds.serviceRoleKey, Authorization: `Bearer ${creds.serviceRoleKey}` },
      });
      ok = res.ok;
      message = ok ? 'Connected' : `Supabase answered ${res.status}`;
    } catch (err: any) {
      message = `Could not reach the project: ${String(err?.message || err).slice(0, 120)}`;
    }
  } else {
    const creds = loaded.credentials as FirebaseCredentials;
    try {
      const admin = await import('firebase-admin');
      const appName = `dbcopy-test-${id}-${Date.now()}`;
      const app = admin.initializeApp(
        { credential: admin.credential.cert({ projectId: creds.projectId, clientEmail: creds.clientEmail, privateKey: creds.privateKey }) },
        appName
      );
      try {
        await app.firestore().collection('userAccounts').limit(1).get();
        ok = true;
        message = 'Connected';
      } finally {
        await app.delete().catch(() => {});
      }
    } catch (err: any) {
      message = `Could not reach the project: ${String(err?.message || err).slice(0, 120)}`;
    }
  }

  if (db) {
    await db.collection(TARGET_COLLECTION).doc(id).set({ lastTestedAt: now, lastTestOk: ok, lastTestMessage: message }, { merge: true });
  }
  return { status: 200, json: { success: ok, connected: ok, identifier: loaded.doc.identifier, message, error: ok ? undefined : message } };
}

// ---------- dry run ----------

const TABLE_MAP: Record<CopyTable, { firestore: string; supabase: string }> = {
  user_accounts: { firestore: 'userAccounts', supabase: 'user_accounts' },
  profiles: { firestore: 'profiles', supabase: 'profiles' },
  admin_settings: { firestore: 'adminSettings', supabase: 'admin_settings' },
  workout_plans: { firestore: 'workoutPlans', supabase: 'workout_plans' },
  activity_logs: { firestore: 'activityLogs', supabase: 'activity_logs' },
};

export type CopyDirection = 'to_target' | 'from_target';

interface TablePlan {
  table: CopyTable;
  source: string;
  sourceCount: number;
  targetCount: number | null;
  wouldCreate: number | null;
  wouldOverwrite: number | null;
  wouldSkip: number | null;
  targetReadFailed?: boolean;
  derived?: boolean;
  fieldMap?: Record<string, string>;
  sourceIds: string[];
  sampleIds: string[];
  note?: string;
}

/**
 * Firestore has no profiles collection: the Supabase mirror writes one profiles row per account
 * (`id`, `username`, `display_name`) in saveUserAccountDoc and in the sync pass. Copying from
 * Firestore therefore derives those rows from userAccounts the same way, rather than inventing a
 * value for columns that have no source (`avatar_url`, and the timestamps that come from the
 * table's own defaults).
 */
const PROFILE_FIELD_MAP: Record<string, string> = {
  id: 'userAccounts doc id',
  username: 'userAccounts.username',
  display_name: 'userAccounts.displayName, trimmed, falling back to username',
};
const PROFILE_UNSOURCED = ['avatar_url', 'created_at', 'updated_at'];

async function deriveProfilesFromAccounts(db: any): Promise<Array<{ id: string; username: string; display_name: string }>> {
  const snap = await db.collection('userAccounts').get();
  return snap.docs.map((d: any) => {
    const a = d.data() || {};
    const username = String(a.username || '');
    return { id: d.id, username, display_name: String(a.displayName || '').trim() || username };
  });
}

async function readFirestoreIds(db: any, collectionName: string): Promise<{ ids: string[]; error?: string }> {
  try {
    const snap = await db.collection(collectionName).get();
    return { ids: snap.docs.map((d: any) => d.id) };
  } catch (err: any) {
    return { ids: [], error: String(err?.message || err).slice(0, 160) };
  }
}

async function readSupabaseIds(creds: SupabaseCredentials, table: string): Promise<{ ids: string[]; error?: string }> {
  try {
    const res = await fetch(`${creds.projectUrl}/rest/v1/${table}?select=id`, {
      headers: { apikey: creds.serviceRoleKey, Authorization: `Bearer ${creds.serviceRoleKey}` },
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      return { ids: [], error: `Supabase answered ${res.status}${body ? `: ${body.slice(0, 120)}` : ''}` };
    }
    const rows = await res.json().catch(() => []);
    return { ids: Array.isArray(rows) ? rows.map((r: any) => String(r.id ?? '')).filter(Boolean) : [] };
  } catch (err: any) {
    return { ids: [], error: String(err?.message || err).slice(0, 160) };
  }
}

/**
 * Lists what a copy would write, and writes nothing. Without a target it reports the source
 * inventory only, which is the honest answer while no throwaway target exists.
 */
export async function runDryRun(body: any): Promise<Result> {
  const db = await getAdminDb();
  if (!db) return { status: 503, json: { success: false, error: 'Database unavailable' } };
  const direction: CopyDirection = body?.direction === 'from_target' ? 'from_target' : 'to_target';
  const mode: 'skip' | 'overwrite' = body?.mode === 'overwrite' ? 'overwrite' : 'skip';
  const id = cleanId(body?.targetId);

  let target: { doc: any; credentials: any } | null = null;
  if (id) {
    const loaded = await loadTarget(id);
    if ('error' in loaded) return { status: loaded.status, json: { success: false, error: loaded.error } };
    target = loaded;
  }

  const targetKind: TargetKind | null = target ? (target.doc.kind as TargetKind) : null;
  const firebaseApp =
    target && targetKind === 'firebase'
      ? await (async () => {
          const admin = await import('firebase-admin');
          const creds = target.credentials as FirebaseCredentials;
          return admin.initializeApp(
            { credential: admin.credential.cert({ projectId: creds.projectId, clientEmail: creds.clientEmail, privateKey: creds.privateKey }) },
            `dbcopy-dry-${id}-${Date.now()}`
          );
        })()
      : null;

  const plans: TablePlan[] = [];
  try {
    for (const table of COPY_TABLES) {
      const map = TABLE_MAP[table];
      const firestoreRead = await readFirestoreIds(db, map.firestore);
      let supabaseRead: { ids: string[]; error?: string } | null = null;
      if (target && targetKind === 'supabase') supabaseRead = await readSupabaseIds(target.credentials as SupabaseCredentials, map.supabase);

      let sourceIds: string[] = [];
      let targetIds: string[] | null = null;
      let note: string | undefined;
      let targetReadFailed = false;
      let derived = false;
      let derivedNote: string | undefined;

      // Firestore has no profiles collection: when copying out of Firestore, derive the rows from
      // userAccounts whether or not a target is selected, so the inventory shows what would be written.
      let firestoreIds = firestoreRead.ids;
      if (table === 'profiles' && direction === 'to_target' && firestoreIds.length === 0) {
        const rows = await deriveProfilesFromAccounts(db);
        firestoreIds = rows.map((r) => r.id);
        derived = true;
        derivedNote = 'Derived from userAccounts (id, username, display_name) because Firestore has no profiles collection';
      }

      if (!target) {
        sourceIds = firestoreIds;
        note = firestoreRead.error ? `Firestore read failed: ${firestoreRead.error}` : 'No target selected: source inventory only';
      } else if (direction === 'to_target') {
        sourceIds = firestoreIds;
        if (targetKind === 'supabase') {
          targetIds = supabaseRead?.ids || [];
          if (supabaseRead?.error) { targetReadFailed = true; note = supabaseRead.error; }
        } else {
          const t = await readFirestoreIds(firebaseApp!.firestore(), map.firestore);
          targetIds = t.ids;
          if (t.error) { targetReadFailed = true; note = t.error; }
        }
        if (firestoreRead.error) note = `Firestore read failed: ${firestoreRead.error}`;
      } else {
        // from_target: the target is the source
        if (targetKind === 'supabase') {
          sourceIds = supabaseRead?.ids || [];
          if (supabaseRead?.error) { targetReadFailed = true; note = supabaseRead.error; }
        } else {
          const t = await readFirestoreIds(firebaseApp!.firestore(), map.firestore);
          sourceIds = t.ids;
          if (t.error) { targetReadFailed = true; note = t.error; }
        }
        targetIds = firestoreRead.ids;
        if (firestoreRead.error) note = `Firestore read failed: ${firestoreRead.error}`;
      }

      const targetSet = new Set(targetIds || []);
      const existing = sourceIds.filter((docId) => targetSet.has(docId));
      const missing = sourceIds.filter((docId) => !targetSet.has(docId));
      plans.push({
        table,
        source: direction === 'to_target' ? 'firestore' : String(targetKind || 'none'),
        sourceCount: sourceIds.length,
        // A failed target read is not an empty target: report unknown, never zero.
        targetCount: targetReadFailed ? null : targetIds ? targetIds.length : null,
        wouldCreate: targetReadFailed ? null : missing.length,
        wouldOverwrite: targetReadFailed ? null : mode === 'overwrite' ? existing.length : 0,
        wouldSkip: targetReadFailed ? null : mode === 'skip' ? existing.length : 0,
        targetReadFailed,
        derived,
        fieldMap: derived ? PROFILE_FIELD_MAP : undefined,
        sourceIds,
        sampleIds: sourceIds.slice(0, 5),
        note: derivedNote ? `${derivedNote}${note ? ` · ${note}` : ''}` : note,
      });
    }
  } finally {
    if (firebaseApp) await firebaseApp.delete().catch(() => {});
  }

  const totals = plans.reduce(
    (acc, p) => {
      acc.sourceCount += p.sourceCount;
      acc.wouldCreate += p.wouldCreate ?? 0;
      acc.wouldOverwrite += p.wouldOverwrite ?? 0;
      acc.wouldSkip += p.wouldSkip ?? 0;
      if (p.targetReadFailed) acc.incomplete = true;
      return acc;
    },
    { sourceCount: 0, wouldCreate: 0, wouldOverwrite: 0, wouldSkip: 0, incomplete: false }
  );

  return {
    status: 200,
    json: {
      success: true,
      dryRun: true,
      wrote: 0,
      direction,
      mode,
      targetId: id || null,
      targetIdentifier: target ? String(target.doc.identifier || '') : null,
      profilesDerivation: {
        applied: plans.some((p) => p.table === 'profiles' && p.derived),
        fields: PROFILE_FIELD_MAP,
        noSourceInFirestore: PROFILE_UNSOURCED,
      },
      tables: plans,
      totals,
    },
  };
}
