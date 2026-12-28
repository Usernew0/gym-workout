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
import { getServerSupabaseClient } from './supabaseProxy.js';

const TARGET_COLLECTION = 'dbCopyTargets';
const ALGO = 'aes-256-gcm';
const KEY_SALT = 'gym-dbcopy-v1';

export const COPY_TABLES = [
  'user_accounts',
  'profiles',
  'admin_settings',
  'workout_plans',
  'activity_logs',
  // Password hashes and 2FA material live here since the secrets consolidation, so a copy
  // without it produces accounts nobody can sign in to on the target. Supabase only.
  'user_secrets',
] as const;

/** Tables that exist only in Supabase. They are read and written through the service role. */
const SUPABASE_ONLY_TABLES: readonly CopyTable[] = ['user_secrets'];
/** Primary key per table, for the tables whose key is not `id`. */
const TABLE_PK: Partial<Record<CopyTable, string>> = { user_secrets: 'user_id' };
const isSupabaseOnly = (table: CopyTable): boolean => SUPABASE_ONLY_TABLES.includes(table);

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

/**
 * A second Firebase project, reached through the modular admin SDK the same way
 * server/firestoreAdmin.ts does it. The legacy namespaced import does not expose FieldPath here.
 */
async function firebaseTargetProject(credentials: FirebaseCredentials, appName: string) {
  const appMod: any = await import('firebase-admin/app');
  const fsMod: any = await import('firebase-admin/firestore');
  const existing = appMod.getApps().find((a: any) => a.name === appName);
  const app =
    existing ||
    appMod.initializeApp(
      { credential: appMod.cert({ projectId: credentials.projectId, clientEmail: credentials.clientEmail, privateKey: credentials.privateKey }) },
      appName
    );
  return { app, db: fsMod.getFirestore(app), FieldPath: fsMod.FieldPath, deleteApp: appMod.deleteApp };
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
      const project = await firebaseTargetProject(creds, `dbcopy-test-${id}-${Date.now()}`);
      try {
        await project.db.collection('userAccounts').limit(1).get();
        ok = true;
        message = 'Connected';
      } finally {
        await project.deleteApp(project.app).catch(() => {});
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
  // No Firestore collection: the secrets table has no mirror, by design.
  user_secrets: { firestore: '', supabase: 'user_secrets' },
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

async function readSupabaseIds(creds: SupabaseCredentials, table: string, pk = 'id'): Promise<{ ids: string[]; error?: string }> {
  try {
    const res = await fetch(`${creds.projectUrl}/rest/v1/${table}?select=${pk}`, {
      headers: { apikey: creds.serviceRoleKey, Authorization: `Bearer ${creds.serviceRoleKey}` },
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      return { ids: [], error: `Supabase answered ${res.status}${body ? `: ${body.slice(0, 120)}` : ''}` };
    }
    const rows = await res.json().catch(() => []);
    return { ids: Array.isArray(rows) ? rows.map((r: any) => String(r?.[pk] ?? '')).filter(Boolean) : [] };
  } catch (err: any) {
    return { ids: [], error: String(err?.message || err).slice(0, 160) };
  }
}

/** Ids for a Supabase-only table in THIS project, read with the service role. */
async function readOwnSupabaseIds(table: string, pk: string): Promise<{ ids: string[]; error?: string }> {
  const { client, configured } = getServerSupabaseClient();
  if (!configured || !client) return { ids: [], error: 'This project has no Supabase credentials' };
  try {
    const { data, error } = await client.from(table).select(pk).order(pk, { ascending: true }).limit(5000);
    if (error) return { ids: [], error: String(error.message || error).slice(0, 160) };
    return { ids: (data || []).map((r: any) => String(r?.[pk] ?? '')).filter(Boolean) };
  } catch (err: any) {
    return { ids: [], error: String(err?.message || err).slice(0, 160) };
  }
}

/** Writes one Supabase-only row into THIS project's Supabase, upserting on its key. */
async function writeOwnSupabaseRow(table: string, pk: string, row: Record<string, any>): Promise<void> {
  const { client, configured } = getServerSupabaseClient();
  if (!configured || !client) throw new Error('This project has no Supabase credentials');
  const { error } = await client.from(table).upsert(row, { onConflict: pk });
  if (error) throw new Error(String(error.message || error));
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
      ? await firebaseTargetProject(target.credentials as FirebaseCredentials, `dbcopy-dry-${id}-${Date.now()}`)
      : null;

  const plans: TablePlan[] = [];
  try {
    for (const table of COPY_TABLES) {
      const map = TABLE_MAP[table];

      if (isSupabaseOnly(table)) {
        // No Firestore side: the inventory comes from Supabase through the service role.
        const pk = TABLE_PK[table] || 'id';
        let ids: string[] = [];
        let note: string | undefined;
        let targetIds: string[] | null = null;
        let targetReadFailed = false;
        if (direction === 'to_target') {
          const own = await readOwnSupabaseIds(map.supabase, pk);
          ids = own.ids;
          if (own.error) note = `Supabase read failed: ${own.error}`;
        }
        if (target && targetKind === 'firebase') {
          note = 'Supabase-only table: a Firebase target has no secrets table, so these rows are skipped';
          targetIds = null;
        } else if (target && targetKind === 'supabase') {
          const t = await readSupabaseIds(target.credentials as SupabaseCredentials, map.supabase, pk);
          targetIds = t.ids;
          if (t.error) { targetReadFailed = true; note = t.error; }
          if (direction === 'from_target') {
            const own = await readOwnSupabaseIds(map.supabase, pk);
            if (own.error) note = `Supabase read failed: ${own.error}`;
          }
        }
        const sourceIds = direction === 'to_target' ? ids : targetIds || [];
        const targetSet = new Set(direction === 'to_target' ? targetIds || [] : ids);
        const existing = sourceIds.filter((k) => targetSet.has(k));
        plans.push({
          table,
          source: direction === 'to_target' ? 'supabase' : String(targetKind || 'none'),
          sourceCount: sourceIds.length,
          targetCount: targetReadFailed ? null : target ? (targetIds ? targetIds.length : null) : null,
          wouldCreate: targetReadFailed || !target ? null : sourceIds.filter((k) => !targetSet.has(k)).length,
          wouldOverwrite: targetReadFailed || !target ? null : mode === 'overwrite' ? existing.length : 0,
          wouldSkip: targetReadFailed || !target ? null : mode === 'skip' ? existing.length : 0,
          targetReadFailed,
          sourceIds,
          sampleIds: sourceIds.slice(0, 5),
          note: note || 'Supabase-only table (password hashes and 2FA material), copied with the service role',
        });
        continue;
      }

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
          const t = await readFirestoreIds(firebaseApp!.db, map.firestore);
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
          const t = await readFirestoreIds(firebaseApp!.db, map.firestore);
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
    if (firebaseApp) await firebaseApp.deleteApp(firebaseApp.app).catch(() => {});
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

// ---------- chunked copy ----------

const RUN_COLLECTION = 'dbCopyRuns';
const SNAPSHOT_COLLECTION = 'dbCopySnapshots';
/**
 * Snapshot and restore also cover these, so a restore is a real safety net for what the admin
 * console edits. The copy itself keeps COPY_TABLES and nothing else. `user_secrets` has no
 * Firestore side, so it is copied straight between the two Supabase projects and is not part of a
 * Firestore snapshot: a restore never overwrites the live secrets.
 */
const SNAPSHOT_EXTRA_COLLECTIONS = ['seo_settings', 'publicSettings'] as const;
const DEFAULT_BATCH = 20;
const MAX_BATCH = 100;
const SNAPSHOT_TTL_DAYS = 30;

/** Mirrors the client's mapToDb: camelCase keys become snake_case, transient keys are dropped. */
function toSnakeRow(obj: any): any {
  const out: any = {};
  const transient = new Set(['isFromDatabase', 'is_from_database', 'isLocal', 'is_local']);
  Object.keys(obj || {}).forEach((key) => {
    if (transient.has(key)) return;
    const snake = key.replace(/([A-Z])/g, '_$1').toLowerCase();
    const value = obj[key];
    if ((snake.endsWith('_at') || snake === 'subscription_end_date') && typeof value === 'string' && value.trim() === '') {
      if (snake === 'created_at' || snake === 'updated_at') return;
      out[snake] = null;
      return;
    }
    out[snake] = value;
  });
  return out;
}

/** snake_case back to camelCase, for writes into Firestore. */
function toCamelRow(obj: any): any {
  const out: any = {};
  Object.keys(obj || {}).forEach((key) => {
    out[key.replace(/_([a-z0-9])/g, (_m, c) => c.toUpperCase())] = obj[key];
  });
  return out;
}

interface RunTableState {
  table: CopyTable;
  cursor: string | null;
  written: number;
  skipped: number;
  failed: number;
  done: boolean;
}

/**
 * Copies one bounded batch and saves the cursor.
 *
 * Idempotence: every write is an upsert keyed by the document id, which is the primary key of
 * every table, so a row written twice is the same row and never a second one.
 * The cursor advances only after a document's write came back successful, and the run document
 * is saved at the end of each call. A run that dies mid-batch therefore resumes from the last
 * confirmed document and re-sends at most one batch of rows that are already there: a no-op in
 * skip mode, an identical overwrite in overwrite mode. No resume can duplicate a half-written row.
 */
export async function runCopyStep(body: any): Promise<Result> {
  const db = await getAdminDb();
  if (!db) return { status: 503, json: { success: false, error: 'Database unavailable' } };
  const targetId = cleanId(body?.targetId);
  if (!targetId) return { status: 400, json: { success: false, error: 'targetId is required' } };
  const direction: CopyDirection = body?.direction === 'from_target' ? 'from_target' : 'to_target';
  const mode: 'skip' | 'overwrite' = body?.mode === 'overwrite' ? 'overwrite' : 'skip';
  const batchSize = Math.min(MAX_BATCH, Math.max(1, Number(body?.batchSize) || DEFAULT_BATCH));
  const runId = cleanId(body?.runId);

  if (direction === 'from_target' && !runId && String(body?.confirm || '') !== 'copy-into-current') {
    return {
      status: 400,
      json: {
        success: false,
        error: 'Copying from the target into this database needs explicit confirmation for this run: send confirm="copy-into-current". A snapshot of the app tables is written first; user_secrets is written directly and never snapshotted.',
      },
    };
  }

  const loaded = await loadTarget(targetId);
  if ('error' in loaded) return { status: loaded.status, json: { success: false, error: loaded.error } };
  const targetKind = loaded.doc.kind as TargetKind;
  const creds = loaded.credentials;

  let run: any = null;
  if (runId) {
    const snap = await db.collection(RUN_COLLECTION).doc(runId).get();
    if (!snap.exists) return { status: 404, json: { success: false, error: 'Run not found' } };
    run = { id: runId, ...(snap.data() as any) };
    if (run.targetId !== targetId) return { status: 400, json: { success: false, error: 'Run belongs to a different target' } };
    if (run.direction !== direction) return { status: 400, json: { success: false, error: 'Run belongs to a different direction' } };
    if (run.status === 'done') return { status: 200, json: { success: true, finished: true, run } };
  } else {
    const now = new Date().toISOString();
    run = {
      id: `run_${Date.now()}`,
      targetId,
      direction,
      mode,
      status: 'running',
      tableIndex: 0,
      tables: COPY_TABLES.map((table) => ({ table, cursor: null, written: 0, skipped: 0, failed: 0, done: false })),
      createdAt: now,
      updatedAt: now,
      errors: [],
      snapshot: null,
    };
    if (direction === 'from_target') {
      const snapshotId = `snap_${Date.now()}`;
      const expiresAt = new Date(Date.now() + SNAPSHOT_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
      let documents = 0;
      for (const table of COPY_TABLES) {
        if (isSupabaseOnly(table)) continue; // no Firestore document to snapshot
        const map = TABLE_MAP[table];
        const all = await db.collection(map.firestore).get();
        for (const doc of all.docs) {
          await db
            .collection(SNAPSHOT_COLLECTION)
            .doc(`${snapshotId}__${map.firestore}__${doc.id}`)
            .set({ snapshotId, collection: map.firestore, docId: doc.id, data: doc.data() || {}, createdAt: now, expiresAt });
          documents++;
        }
      }
      run.snapshot = { id: snapshotId, collection: SNAPSHOT_COLLECTION, documents, createdAt: now, expiresAt, ttlDays: SNAPSHOT_TTL_DAYS };
    }
  }

  const fsMod: any = await import('firebase-admin/firestore');
  const fieldPath = fsMod.FieldPath;
  let runProject: any = null;
  const getRunProject = async () => {
    if (!runProject) runProject = await firebaseTargetProject(creds as FirebaseCredentials, `dbcopy-run-${run.id}`);
    return runProject;
  };

  let processed = 0;
  const errors: string[] = Array.isArray(run.errors) ? run.errors : [];
  const tables: RunTableState[] = run.tables;

  const writeOne = async (table: CopyTable, docId: string, payload: any): Promise<'written' | 'skipped' | 'failed'> => {
    const map = TABLE_MAP[table];

    if (isSupabaseOnly(table)) {
      const pk = TABLE_PK[table] || 'id';
      try {
        if (direction === 'to_target') {
          if (targetKind !== 'supabase') return 'skipped'; // a Firebase target has nowhere to put them
          const c = creds as SupabaseCredentials;
          const res = await fetch(`${c.projectUrl}/rest/v1/${map.supabase}?on_conflict=${pk}`, {
            method: 'POST',
            headers: {
              apikey: c.serviceRoleKey,
              Authorization: `Bearer ${c.serviceRoleKey}`,
              'Content-Type': 'application/json',
              Prefer: `resolution=${mode === 'overwrite' ? 'merge-duplicates' : 'ignore-duplicates'},return=minimal`,
            },
            body: JSON.stringify([payload]),
          });
          if (!res.ok) {
            errors.push(`${table}/${docId}: ${res.status} ${(await res.text().catch(() => '')).slice(0, 140)}`);
            return 'failed';
          }
          return 'written';
        }
        // from_target: the target's secrets row becomes this project's row
        await writeOwnSupabaseRow(map.supabase, pk, payload);
        return 'written';
      } catch (err: any) {
        errors.push(`${table}/${docId}: ${String(err?.message || err).slice(0, 140)}`);
        return 'failed';
      }
    }

    try {
      if (direction === 'to_target') {
        if (targetKind === 'supabase') {
          const c = creds as SupabaseCredentials;
          const row = { ...toSnakeRow(payload), id: docId };
          const res = await fetch(`${c.projectUrl}/rest/v1/${map.supabase}?on_conflict=id`, {
            method: 'POST',
            headers: {
              apikey: c.serviceRoleKey,
              Authorization: `Bearer ${c.serviceRoleKey}`,
              'Content-Type': 'application/json',
              Prefer: `resolution=${mode === 'overwrite' ? 'merge-duplicates' : 'ignore-duplicates'},return=minimal`,
            },
            body: JSON.stringify([row]),
          });
          if (!res.ok) {
            errors.push(`${table}/${docId}: ${res.status} ${(await res.text().catch(() => '')).slice(0, 140)}`);
            return 'failed';
          }
          return 'written';
        }
        const project = await getRunProject();
        const ref = project.db.collection(map.firestore).doc(docId);
        if (mode === 'skip') {
          const existing = await ref.get();
          if (existing.exists) return 'skipped';
        }
        await ref.set(payload, { merge: false });
        return 'written';
      }

      // from_target: the source row becomes a Firestore document in this project
      const ref = db.collection(map.firestore).doc(docId);
      if (mode === 'skip') {
        const existing = await ref.get();
        if (existing.exists) return 'skipped';
      }
      await ref.set(toCamelRow(payload), { merge: false });
      return 'written';
    } catch (err: any) {
      errors.push(`${table}/${docId}: ${String(err?.message || err).slice(0, 140)}`);
      return 'failed';
    }
  };

  const readBatch = async (table: CopyTable, cursor: string | null, take: number): Promise<Array<{ id: string; payload: any }>> => {
    const map = TABLE_MAP[table];

    if (isSupabaseOnly(table)) {
      const pk = TABLE_PK[table] || 'id';
      if (direction === 'to_target') {
        if (targetKind === 'firebase') return []; // nothing to write it into
        const { client, configured } = getServerSupabaseClient();
        if (!configured || !client) throw new Error('This project has no Supabase credentials');
        let query = client.from(map.supabase).select('*').order(pk, { ascending: true }).limit(take);
        if (cursor) query = query.gt(pk, cursor);
        const { data, error } = await query;
        if (error) throw new Error(String(error.message || error));
        return (data || [])
          .map((r: any) => ({ id: String(r?.[pk] ?? ''), payload: r }))
          .filter((r: { id: string }) => Boolean(r.id));
      }
      if (targetKind !== 'supabase') return [];
      const c = creds as SupabaseCredentials;
      const suffix = cursor ? `&${pk}=gt.${encodeURIComponent(cursor)}` : '';
      const res = await fetch(`${c.projectUrl}/rest/v1/${map.supabase}?select=*&order=${pk}.asc&limit=${take}${suffix}`, {
        headers: { apikey: c.serviceRoleKey, Authorization: `Bearer ${c.serviceRoleKey}` },
      });
      if (!res.ok) throw new Error(`Supabase answered ${res.status}`);
      const rows = await res.json();
      return (Array.isArray(rows) ? rows : [])
        .map((r: any) => ({ id: String(r?.[pk] ?? ''), payload: r }))
        .filter((r: { id: string }) => Boolean(r.id));
    }

    if (direction === 'to_target') {
      // Reading from THIS project: its FieldPath, never the target's.
      const base = db.collection(map.firestore).orderBy(fieldPath.documentId());
      const query = cursor ? base.startAfter(cursor).limit(take) : base.limit(take);
      const snap = await query.get();
      return snap.docs.map((d: any) => ({ id: d.id, payload: d.data() || {} }));
    }
    if (targetKind === 'supabase') {
      const c = creds as SupabaseCredentials;
      const suffix = cursor ? `&id=gt.${encodeURIComponent(cursor)}` : '';
      const res = await fetch(`${c.projectUrl}/rest/v1/${map.supabase}?select=*&order=id.asc&limit=${take}${suffix}`, {
        headers: { apikey: c.serviceRoleKey, Authorization: `Bearer ${c.serviceRoleKey}` },
      });
      if (!res.ok) throw new Error(`Supabase answered ${res.status}`);
      const rows = await res.json();
      return (Array.isArray(rows) ? rows : [])
        .map((r: any) => ({ id: String(r.id ?? ''), payload: r }))
        .filter((r: { id: string }) => Boolean(r.id));
    }
    const project = await getRunProject();
    const base = project.db.collection(map.firestore).orderBy(project.FieldPath.documentId());
    const query = cursor ? base.startAfter(cursor).limit(take) : base.limit(take);
    const snap = await query.get();
    return snap.docs.map((d: any) => ({ id: d.id, payload: d.data() || {} }));
  };

  try {
    while (processed < batchSize && run.tableIndex < tables.length) {
      const state = tables[run.tableIndex];
      if (state.done) {
        run.tableIndex++;
        continue;
      }
      const take = Math.max(1, batchSize - processed);
      const batch = await readBatch(state.table, state.cursor, take);
      if (batch.length === 0) {
        state.done = true;
        run.tableIndex++;
        continue;
      }
      let batchFailures = 0;
      for (const item of batch) {
        const outcome = await writeOne(state.table, item.id, item.payload);
        processed++;
        if (outcome === 'written') state.written++;
        else if (outcome === 'skipped') state.skipped++;
        else {
          state.failed++;
          batchFailures++;
        }
        if (outcome !== 'failed') state.cursor = item.id;
        if (processed >= batchSize) break;
      }
      // Nothing in this batch could be written: stop instead of spinning on the same rows.
      if (batchFailures === batch.length) {
        run.status = 'failed';
        errors.push(`stopped: every document in the ${state.table} batch failed, cursor left at ${state.cursor || 'start'}`);
        break;
      }
    }
  } catch (err: any) {
    errors.push(`batch: ${String(err?.message || err).slice(0, 160)}`);
  }

  const finished = run.tableIndex >= tables.length || run.status === 'failed';
  run.status = run.status === 'failed' ? 'failed' : finished ? 'done' : 'running';
  run.errors = errors.slice(-40);
  run.updatedAt = new Date().toISOString();
  await db.collection(RUN_COLLECTION).doc(run.id).set(run, { merge: true });
  if (finished && runProject) {
    try {
      await runProject.deleteApp(runProject.app);
    } catch {
      // nothing to clean up
    }
  }

  const totals = tables.reduce(
    (acc, t) => {
      acc.written += t.written;
      acc.skipped += t.skipped;
      acc.failed += t.failed;
      return acc;
    },
    { written: 0, skipped: 0, failed: 0 }
  );

  return { status: 200, json: { success: run.status !== 'failed', finished, failed: run.status === 'failed', run, totals, batchSize } };
}

// ---------- snapshot restore, cleanup ----------

const RUN_RETENTION_DAYS = 7;

/** Deletes one snapshot's stored documents. No live table is touched. */
export async function deleteSnapshot(body: any): Promise<Result> {
  const db = await getAdminDb();
  if (!db) return { status: 503, json: { success: false, error: 'Database unavailable' } };
  const snapshotId = String(body?.snapshotId || '').trim();
  if (!/^snap_[0-9]+$/.test(snapshotId)) return { status: 400, json: { success: false, error: 'A valid snapshotId is required' } };
  if (String(body?.confirm || '') !== 'delete-snapshot') {
    return { status: 400, json: { success: false, error: 'Deleting a snapshot needs explicit confirmation: send confirm="delete-snapshot".' } };
  }
  const snap = await db.collection(SNAPSHOT_COLLECTION).where('snapshotId', '==', snapshotId).get();
  if (snap.empty) return { status: 404, json: { success: false, error: 'Snapshot not found' } };
  let deleted = 0;
  for (const doc of snap.docs) {
    await doc.ref.delete();
    deleted++;
  }
  return { status: 200, json: { success: true, snapshotId, deleted } };
}

export async function listSnapshots(): Promise<Result> {
  const db = await getAdminDb();
  if (!db) return { status: 503, json: { success: false, error: 'Database unavailable' } };
  const snap = await db.collection(SNAPSHOT_COLLECTION).get();
  const byId = new Map<string, { snapshotId: string; documents: number; expiresAt: string; collections: Record<string, number> }>();
  snap.docs.forEach((doc: any) => {
    const data = doc.data() || {};
    const id = String(data.snapshotId || '');
    if (!id) return;
    const entry = byId.get(id) || { snapshotId: id, documents: 0, expiresAt: String(data.expiresAt || ''), collections: {} };
    entry.documents++;
    const collection = String(data.collection || '');
    entry.collections[collection] = (entry.collections[collection] || 0) + 1;
    byId.set(id, entry);
  });
  const snapshots = Array.from(byId.values()).sort((a, b) => (a.snapshotId < b.snapshotId ? 1 : -1));
  return { status: 200, json: { success: true, snapshots } };
}

/**
 * Writes a snapshot back into this database, one bounded batch per call.
 *
 * Same idempotence rule as a copy: every write is a set on the document id, so restoring the
 * same batch twice leaves the same documents. The cursor is the last document id written, and it
 * is returned to the caller rather than stored, so a restore that dies simply resumes from the
 * caller's last confirmed cursor.
 */
export async function restoreSnapshotStep(body: any): Promise<Result> {
  const db = await getAdminDb();
  if (!db) return { status: 503, json: { success: false, error: 'Database unavailable' } };
  const snapshotId = String(body?.snapshotId || '').trim();
  if (!/^snap_[0-9]+$/.test(snapshotId)) return { status: 400, json: { success: false, error: 'A valid snapshotId is required' } };
  if (String(body?.confirm || '') !== 'restore-snapshot') {
    return { status: 400, json: { success: false, error: 'Restoring needs explicit confirmation: send confirm="restore-snapshot".' } };
  }
  const batchSize = Math.min(MAX_BATCH, Math.max(1, Number(body?.batchSize) || DEFAULT_BATCH));
  const cursor = String(body?.cursor || '');

  const snap = await db.collection(SNAPSHOT_COLLECTION).where('snapshotId', '==', snapshotId).get();
  const docs = snap.docs
    .map((d: any) => ({ id: d.id, data: d.data() || {} }))
    .filter((d: any) => d.data && d.data.docId && d.data.collection)
    .sort((a: any, b: any) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  if (docs.length === 0) return { status: 404, json: { success: false, error: 'Snapshot not found or empty' } };

  const expired = docs.find((d: any) => d.data.expiresAt && new Date(String(d.data.expiresAt)).getTime() < Date.now());
  if (expired) return { status: 410, json: { success: false, error: `Snapshot expired on ${expired.data.expiresAt}` } };

  const remaining = cursor ? docs.filter((d: any) => d.id > cursor) : docs;
  const batch = remaining.slice(0, batchSize);
  const errors: string[] = [];
  let written = 0;
  let lastCursor = cursor;

  for (const doc of batch) {
    try {
      await db.collection(String(doc.data.collection)).doc(String(doc.data.docId)).set(doc.data.data || {}, { merge: false });
      written++;
      lastCursor = doc.id;
    } catch (err: any) {
      errors.push(`${doc.data.collection}/${doc.data.docId}: ${String(err?.message || err).slice(0, 140)}`);
    }
  }

  // Nothing is deleted. When the restore finishes, report the documents that exist now but were
  // never in the snapshot, listed by id, so the difference is visible instead of hidden.
  let notInSnapshot: Record<string, string[]> | null = null;
  if (remaining.length <= batch.length) {
    notInSnapshot = {};
    const byCollection = new Map<string, Set<string>>();
    docs.forEach((d: any) => {
      const collection = String(d.data.collection);
      if (!byCollection.has(collection)) byCollection.set(collection, new Set());
      byCollection.get(collection)!.add(String(d.data.docId));
    });
    for (const [collection, ids] of byCollection) {
      const live = await db.collection(collection).get();
      const extras = live.docs.map((x: any) => x.id).filter((id: string) => !ids.has(id));
      if (extras.length) notInSnapshot[collection] = extras;
    }
  }

  return {
    status: 200,
    json: {
      success: errors.length === 0,
      snapshotId,
      written,
      notInSnapshot,
      note: 'Restore never deletes. Documents created after the snapshot are left in place and listed in notInSnapshot.',
      failed: errors.length,
      errors: errors.slice(0, 20),
      cursor: lastCursor,
      finished: remaining.length <= batch.length,
      remaining: Math.max(0, remaining.length - batch.length),
    },
  };
}

/** Deletes finished runs past the retention window, expired snapshot documents, and runs on request. */
export async function cleanupCopyData(body: any): Promise<Result> {
  const db = await getAdminDb();
  if (!db) return { status: 503, json: { success: false, error: 'Database unavailable' } };
  const now = Date.now();
  const runCutoff = new Date(now - RUN_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();

  const runs = await db.collection(RUN_COLLECTION).get();
  let runsDeleted = 0;
  for (const doc of runs.docs) {
    const data = doc.data() || {};
    const status = String(data.status || '');
    const updated = String(data.updatedAt || data.createdAt || '');
    const stale = !updated || updated < runCutoff;
    if ((status === 'done' || status === 'failed') && stale) {
      await doc.ref.delete();
      runsDeleted++;
    }
  }

  const snaps = await db.collection(SNAPSHOT_COLLECTION).get();
  let snapshotsDeleted = 0;
  for (const doc of snaps.docs) {
    const data = doc.data() || {};
    const expiresAt = String(data.expiresAt || '');
    if (expiresAt && new Date(expiresAt).getTime() < now) {
      await doc.ref.delete();
      snapshotsDeleted++;
    }
  }

  return { status: 200, json: { success: true, runsDeleted, snapshotsDeleted, runRetentionDays: RUN_RETENTION_DAYS } };
}

/** Explicitly deletes one run document. */
export async function deleteRun(body: any): Promise<Result> {
  const db = await getAdminDb();
  if (!db) return { status: 503, json: { success: false, error: 'Database unavailable' } };
  const runId = String(body?.runId || '').trim();
  if (!/^run_[0-9]+$/.test(runId)) return { status: 400, json: { success: false, error: 'A valid runId is required' } };
  await db.collection(RUN_COLLECTION).doc(runId).delete();
  return { status: 200, json: { success: true, deleted: runId } };
}

export async function listRuns(): Promise<Result> {
  const db = await getAdminDb();
  if (!db) return { status: 503, json: { success: false, error: 'Database unavailable' } };
  const snap = await db.collection(RUN_COLLECTION).get();
  const runs = snap.docs
    .map((d: any) => {
      const data = d.data() || {};
      return {
        id: d.id,
        direction: String(data.direction || ''),
        mode: String(data.mode || ''),
        status: String(data.status || ''),
        createdAt: String(data.createdAt || ''),
        updatedAt: String(data.updatedAt || ''),
        targetId: String(data.targetId || ''),
        written: (data.tables || []).reduce((a: number, t: any) => a + (t.written || 0), 0),
        failed: (data.tables || []).reduce((a: number, t: any) => a + (t.failed || 0), 0),
        snapshotId: data.snapshot?.id || null,
      };
    })
    .sort((a: any, b: any) => (a.createdAt < b.createdAt ? 1 : -1));
  return { status: 200, json: { success: true, runs } };
}

/**
 * Snapshots the app tables without copying anything, so the restore path can be proven on its
 * own and the reverse direction unlocked on evidence rather than in principle.
 */
export async function createSnapshot(body: any): Promise<Result> {
  const db = await getAdminDb();
  if (!db) return { status: 503, json: { success: false, error: 'Database unavailable' } };
  if (String(body?.confirm || '') !== 'take-snapshot') {
    return { status: 400, json: { success: false, error: 'Taking a snapshot needs explicit confirmation: send confirm="take-snapshot".' } };
  }
  const snapshotId = `snap_${Date.now()}`;
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + SNAPSHOT_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  let documents = 0;
  const perTable: Record<string, number> = {};
  for (const table of COPY_TABLES) {
    if (isSupabaseOnly(table)) continue; // Supabase only: a Firestore snapshot cannot hold it
    const map = TABLE_MAP[table];
    const all = await db.collection(map.firestore).get();
    for (const doc of all.docs) {
      await db
        .collection(SNAPSHOT_COLLECTION)
        .doc(`${snapshotId}__${map.firestore}__${doc.id}`)
        .set({ snapshotId, collection: map.firestore, docId: doc.id, data: doc.data() || {}, createdAt: now, expiresAt });
      documents++;
      perTable[table] = (perTable[table] || 0) + 1;
    }
  }
  for (const collection of SNAPSHOT_EXTRA_COLLECTIONS) {
    const all = await db.collection(collection).get();
    for (const doc of all.docs) {
      await db
        .collection(SNAPSHOT_COLLECTION)
        .doc(`${snapshotId}__${collection}__${doc.id}`)
        .set({ snapshotId, collection, docId: doc.id, data: doc.data() || {}, createdAt: now, expiresAt });
      documents++;
      perTable[collection] = (perTable[collection] || 0) + 1;
    }
  }
  return {
    status: 200,
    json: { success: true, snapshotId, documents, perTable, createdAt: now, expiresAt, collection: SNAPSHOT_COLLECTION, ttlDays: SNAPSHOT_TTL_DAYS, extraCollections: SNAPSHOT_EXTRA_COLLECTIONS },
  };
}


/**
 * QA fixes (preprodtest, 2026-12-26): negative set/warm-up values rejected and
 * sanitised on save; empty manual plans cannot be saved or started; weeks
 * inputs clamp to 1-52; BodyMap base plate renders as an <img> under the SVG
 * tint so the body is visible even if SVG mask/filter painting fails; search
 * jump keeps the target day, opens the exercise and scrolls after render;
 * body-weight delete needs a confirming second tap and clears the form;
 * KG/LBS toggle converts the typed value and history shows the chosen unit;
 * water goal litres derive from glasses (10 x 250ml = 2.5L) and the quick
 * weight save is labelled as saving today's weight; tab state syncs with the
 * URL hash (refresh/Back); completion percentages keep one decimal; All Days
 * hero/chips are labelled with aria-pressed and preview counts; sheet upload
 * defaults to create-new, empty rows are not counted, remove-row label fixed;
 * background-dim slider step matches its label; theme names no longer clip;
 * body-weight edit shows Update/Cancel; finishing a session warns about
 * exercises not marked done; spacing/heading/helper-text polish.
 */

/**
 * Member themes (preprodtest, 2026-12-26): Poster theme removed everywhere
 * (theme ids, entitlements allowlists, admin labels, themed blocks, CSS);
 * a stored 'poster' choice now falls back to the gym default. Five themes
 * remain: Volt (training arena: olive-black + lime, big start action, arena
 * tiles), Calm (recovery: pale sage + deep-green ink, soft white cards,
 * floating pill nav), Scoreboard (match sheet: warm paper, ink rules,
 * orange live number, black header bar), Classic (current, unchanged) and
 * Cards (unchanged). Volt/Calm/Scoreboard styling is scoped to their
 * data-theme selectors across hero, cards, tiles, chips, fields, header,
 * nav and charts, responsive on mobile and desktop; Classic and Cards rules
 * were not touched.
 */

/**
 * Structural theme components (preprodtest, 2026-12-26): Volt, Calm and
 * Scoreboard now compose different components, not only colours. The
 * dashboard is built from shared live blocks (hero head/meta/actions, stat
 * tiles, water, today's list) arranged per theme in renderDashboard:
 * Volt = arena start band with segmented charge + giant percent, numbered
 * lineup, stat ticker, fuel-segment water; Calm = progress ring header,
 * hydration droplets first, gentle checklist, stats last; Scoreboard =
 * black score strip (done/total), ruled stat table rows, numbered fixture
 * rows with status, week card. Workouts get a per-theme plan band (charge /
 * ring / score figure), numbered exercise cards (Volt/Scoreboard), a
 * two-column exercise grid on desktop (Volt), a centred single column
 * (Calm) and ruled sheet rows (Scoreboard). Profile layout differs per
 * theme (Volt two-column grid on desktop, Calm centred column, Scoreboard
 * squared sheet cards). Classic (current) and Cards keep the original
 * composition and are pixel-identical before/after. Styles live in the
 * "themes v3 structure" section of src/styles/themes.css (tv-* classes).
 */

/**
 * UI fix pass v4 (2026-12-26, local branch ui-fix-v4, not pushed): user-style
 * review of all five themes on dashboard/workouts/weight/upload/progress/
 * profile, measured with a computed-contrast audit. Fixes: the global
 * .text-neutral-500 override now reads the per-theme token (was fixed #a3a3a3
 * at 2.5:1 on light cards); Classic neutral-600 captions and red gradient
 * labels deepened to AA; Cards export gradient label is white (was ink at
 * 2.9:1) and its field placeholder darkened; Calm accent fills/hero gradient
 * deepened so white labels clear AA, neutral-600 and nav labels darkened;
 * Scoreboard primary orange deepened #ff3d00 -> #d92e00 (white label
 * 3.55:1 -> 4.84:1), small accent text #c62a00; Volt inactive nav lifted.
 * All themes: 44px touch-target floor, one-line bottom-nav labels (Arabic
 * profile tab shortened to «حسابي»), visible focus outline in theme accent,
 * progress period-switch colours defined per theme. Re-audit: zero contrast
 * failures across all themes/tabs. Screenshots: themes-v4 set.
 */

/**
 * Layout fix pass v5 (2026-12-26, local branch ui-fix-v4, not pushed): user
 * screencast review showed structural layout defects (tall empty exercise
 * cards, chevron dropped below the title, an opened card squeezing its
 * neighbour, profile forms crammed into narrow columns with half the screen
 * empty). One shared grid now serves every theme: exercise list is a
 * two-column minmax(0,1fr) grid on desktop, an open exercise spans the full
 * row, the number sits in the title row and the chevron is pinned beside the
 * title; set rows use fluid columns. Content width unified at max-w-6xl on
 * every page; profile forms grid spans full width in Volt and Calm drops its
 * narrow column, password placeholders clear the eye toggle (RTL-safe), and
 * profile actions stay on one line. Contrast re-audited per theme with a
 * real reload per theme. Screenshots: themes-v5 set.
 */

/**
 * BodyMap muscle masks (2026-12-26): each muscle is
 * segmented out of the plate artwork itself by scripts/segment-muscles.py
 * (seeded gradient-cost flood; borders settle on the drawn boundary lines),
 * producing one mask per muscle per view, embedded as PNG data URIs in
 * src/components/gym/anatomy/muscleMasks.ts (text-only for connector pushes), at
 * exact plate pixel coordinates, plus traced outlines in muscleShapes.ts for
 * the selection ring and hit testing. BodyMap places each mask at the plate's
 * exact x/y/width/height and the panel box keeps the viewBox aspect ratio at
 * every screen size (the height cap shrinks width with it), so colour cannot
 * drift off a muscle on mobile or desktop. Proof harness:
 * scripts/body-map-preview/ renders each muscle coloured+selected alone plus
 * a clickable combined map; shoot.mjs screenshots mobile/desktop and clicks
 * every region. Screenshots: body-map-v2 set.
 */

/**
 * BodyMap primary vs synergist (2026-12-26, local, not pushed): a muscle with
 * direct sets is a primary target (strong blue, solid boundary edge); a muscle
 * credited only as assisting is a synergist that works automatically with the
 * angles and needs no dedicated exercise (pale desaturated wash, dashed edge,
 * legend + role chip + note in MuscleFocusCard and ProgressOverview, ar/en).
 * Role is read from the summary's direct/assisted counts, never guessed.
 * Screenshots: body-map-v3 set.
 */

/**
 * BodyMap delineation completion (2026-12-26, local, not pushed): re-seeded
 * scripts/segment-muscles.py so the lower chest (incl. serratus digitations),
 * both front calf heads, symmetric adductors, outer glutes/hamstrings and
 * lower back are fully delineated on the artwork boundaries; primary vs
 * synergist display unchanged. Screenshots: body-map-v4 set.
 */

/**
 * Card details dialog, no tonnage (2026-12-28, preprodtest then main): the exercise card head
 * no longer carries the plan's paperwork. Target sets x reps, RPE, RIR, superset
 * group and day left the chip row beside the exercise name and now open from an info
 * icon in the same row, in a dialog with the plan name, the week, the target, RPE,
 * RIR, the superset group, the day and the last time that exercise was logged. The
 * card face keeps what the member uses mid-set (set number, weight, reps, rest) and
 * the sets card keeps its count. The tonnage figure (weight x reps) is gone from every
 * member screen: the scoreboard week card, the progress stats row (now two cards:
 * workouts and sets), the imported-history line and the streak month card. The weekly
 * bars plot sets instead of volume, with whole-number ticks, and "best week" is the
 * week with the most sets. Volume is still summed in planLoggedTotals and
 * buildWeeklyRows for the counter proofs; nothing prints it.
 */

/**
 * Card face keeps the rows (2026-12-28, main): the panels under the sets — plates and
 * warm-up, the warm-up ramp, your records and the last five sessions with their
 * footnote lines — were not meant to be deleted. They moved into the same info dialog
 * as the header details, rendered from the card's own values and portalled to the body
 * so a card animation cannot trap the fixed overlay. On phones the dialog is a
 * full-width sheet, which gives those panels the same width they had on the card; on
 * desktop it stays centred. The card face now shows the exercise name, the set rows
 * with the save action, the week note and the weekly-history line.
 */
