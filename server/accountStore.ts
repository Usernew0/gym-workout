/**
 * Reads and writes the account documents the server needs for login.
 * Uses firebase-admin when FIREBASE_SERVICE_ACCOUNT_JSON is set, otherwise falls
 * back to the old public Firestore REST read (read-only, so password re-hash and
 * backup code burning are skipped in that mode).
 */
import { getAdminDb } from './firestoreAdmin.js';
import { previewDataLocked } from './previewGuard.js';

export interface AuthData {
  adminAccounts: any[];
  legacy: Record<string, any> | null;
  users: any[];
  telegramConfig: Record<string, any> | null;
  mode: 'admin' | 'rest';
}

function projectId(): string {
  return (
    (process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || '').trim() ||
    'gym-workout-d621e'
  );
}

function decodeValue(val: any): any {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('nullValue' in val) return null;
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) {
    const v = val.arrayValue?.values;
    return Array.isArray(v) ? v.map(decodeValue) : [];
  }
  if ('mapValue' in val) {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val.mapValue?.fields || {})) out[k] = decodeValue(v);
    return out;
  }
  return undefined;
}

function decodeDoc(doc: any): Record<string, any> | null {
  if (!doc?.fields) return null;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(doc.fields)) out[k] = decodeValue(v);
  if (!out.id && typeof doc.name === 'string') out.id = doc.name.split('/').pop();
  return out;
}

async function restGet(path: string): Promise<any | null> {
  if (previewDataLocked()) return null;
  try {
    const res = await fetch(
      `https://firestore.googleapis.com/v1/projects/${projectId()}/databases/(default)/documents/${path}`
    );
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function readAuthData(): Promise<AuthData> {
  const db = await getAdminDb();
  if (db) {
    const [adminDoc, legacyDoc, tgDoc, usersSnap] = await Promise.all([
      db.collection('adminSettings').doc('adminAccounts').get(),
      db.collection('adminSettings').doc('credentials').get(),
      db.collection('adminSettings').doc('telegramConfig').get(),
      db.collection('userAccounts').get(),
    ]);
    return {
      adminAccounts: (adminDoc.exists && adminDoc.data()?.adminAccounts) || [],
      legacy: legacyDoc.exists ? { id: 'credentials', ...legacyDoc.data() } : null,
      users: usersSnap.docs.map((d: any) => ({ ...d.data(), id: d.data()?.id || d.id, __docId: d.id })),
      telegramConfig: (tgDoc.exists && tgDoc.data()?.telegramConfig) || null,
      mode: 'admin',
    };
  }

  const [adminJson, legacyJson, tgJson, usersJson] = await Promise.all([
    restGet('adminSettings/adminAccounts'),
    restGet('adminSettings/credentials'),
    restGet('adminSettings/telegramConfig'),
    restGet('userAccounts?pageSize=300'),
  ]);
  const docs = Array.isArray(usersJson?.documents) ? usersJson.documents : [];
  return {
    adminAccounts: decodeDoc(adminJson)?.adminAccounts || [],
    legacy: decodeDoc(legacyJson),
    users: docs
      .map((d: any) => {
        const dec = decodeDoc(d);
        if (dec) dec.__docId = String(d.name || '').split('/').pop();
        return dec;
      })
      .filter(Boolean),
    telegramConfig: decodeDoc(tgJson)?.telegramConfig || null,
    mode: 'rest',
  };
}

/** Best-effort writes. They return false when the admin SDK is not configured. */
export async function writeUserAccountFields(docId: string, fields: Record<string, any>): Promise<boolean> {
  const db = await getAdminDb();
  if (!db) return false;
  await db.collection('userAccounts').doc(docId).set({ ...fields, updatedAt: new Date().toISOString() }, { merge: true });
  return true;
}

export async function writeLegacyAdminFields(fields: Record<string, any>): Promise<boolean> {
  const db = await getAdminDb();
  if (!db) return false;
  await db.collection('adminSettings').doc('credentials').set(fields, { merge: true });
  return true;
}

export async function writeAdminAccountFields(accountId: string, fields: Record<string, any>): Promise<boolean> {
  const db = await getAdminDb();
  if (!db) return false;
  const ref = db.collection('adminSettings').doc('adminAccounts');
  await db.runTransaction(async (tx: any) => {
    const snap = await tx.get(ref);
    const list: any[] = (snap.exists && snap.data()?.adminAccounts) || [];
    const next = list.map((a) => (a.id === accountId ? { ...a, ...fields } : a));
    tx.set(ref, { id: 'adminAccounts', adminAccounts: next }, { merge: true });
  });
  return true;
}

export async function createBootstrapAdmin(account: Record<string, any>): Promise<boolean> {
  const db = await getAdminDb();
  if (!db) return false;
  const ref = db.collection('adminSettings').doc('adminAccounts');
  await db.runTransaction(async (tx: any) => {
    const snap = await tx.get(ref);
    const list: any[] = (snap.exists && snap.data()?.adminAccounts) || [];
    if (list.length > 0) return; // never overwrite existing admins
    tx.set(ref, { id: 'adminAccounts', adminAccounts: [account] }, { merge: true });
  });
  return true;
}

// ---------- session version (revocation) ----------
/**
 * Sessions are stateless HMAC tokens with a 7-day life that the app renews on every
 * load, so before this a stolen token stayed valid even after a password change.
 * Each account now carries a token version: the token embeds the version it was
 * issued with, and a token whose version is older than the stored one is dead.
 * Changing a password (self or by an admin) and "log out everywhere" bump it.
 *
 * The lookup is cached for a few seconds per instance so the check costs a Firestore
 * read per burst of requests rather than one per request.
 */
export type AccountSource = 'adminAccount' | 'legacyAdmin' | 'userAccount';

export interface AccountSecurity {
  tokenVersion: number;
  disabled: boolean;
  /** False when the account document is gone, which kills every token for it. */
  exists: boolean;
}

const SECURITY_CACHE_TTL_MS = 20 * 1000;
const securityCache = new Map<string, { at: number; state: AccountSecurity | null }>();

function securityCacheKey(src: AccountSource, sub: string): string {
  return `${src}:${sub}`;
}

function toSecurity(data: any): AccountSecurity {
  const raw = Number(data?.tokenVersion);
  return {
    tokenVersion: Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0,
    disabled: data?.disabled === true,
    exists: true,
  };
}

/**
 * Reads the current token version for an account. Null means the account no longer
 * exists (deleted, renamed away), which callers treat as "session is dead".
 */
export async function readAccountSecurity(
  src: AccountSource,
  sub: string
): Promise<AccountSecurity | null> {
  const key = securityCacheKey(src, sub);
  const cached = securityCache.get(key);
  const now = Date.now();
  if (cached && now - cached.at < SECURITY_CACHE_TTL_MS) return cached.state;

  const db = await getAdminDb();
  if (!db) {
    // Without the admin SDK there is nothing to check against; do not lock anyone out.
    return null;
  }

  let state: AccountSecurity | null = null;
  try {
    if (src === 'userAccount') {
      const snap = await db.collection('userAccounts').doc(String(sub)).get();
      state = snap.exists ? toSecurity(snap.data()) : { tokenVersion: 0, disabled: true, exists: false };
    } else if (src === 'legacyAdmin') {
      const snap = await db.collection('adminSettings').doc('credentials').get();
      state = snap.exists ? toSecurity(snap.data()) : { tokenVersion: 0, disabled: true, exists: false };
    } else {
      const snap = await db.collection('adminSettings').doc('adminAccounts').get();
      const list: any[] = (snap.exists && snap.data()?.adminAccounts) || [];
      const found = list.find((a) => String(a?.id) === String(sub));
      state = found ? toSecurity(found) : { tokenVersion: 0, disabled: true, exists: false };
    }
  } catch {
    return null; // transient read failure: fail open, the HMAC is still valid
  }

  securityCache.set(key, { at: now, state });
  return state;
}

/** Increments the account's token version. Returns the new version, or null. */
export async function bumpAccountTokenVersion(
  src: AccountSource,
  sub: string
): Promise<number | null> {
  const db = await getAdminDb();
  if (!db) return null;
  const key = securityCacheKey(src, sub);
  let next: number | null = null;
  try {
    if (src === 'userAccount') {
      const ref = db.collection('userAccounts').doc(String(sub));
      next = await db.runTransaction(async (tx: any) => {
        const snap = await tx.get(ref);
        if (!snap.exists) return null;
        const current = toSecurity(snap.data()).tokenVersion;
        const value = current + 1;
        tx.set(ref, { tokenVersion: value, updatedAt: new Date().toISOString() }, { merge: true });
        return value;
      });
    } else if (src === 'legacyAdmin') {
      const ref = db.collection('adminSettings').doc('credentials');
      next = await db.runTransaction(async (tx: any) => {
        const snap = await tx.get(ref);
        const current = toSecurity(snap.exists ? snap.data() : {}).tokenVersion;
        const value = current + 1;
        tx.set(ref, { tokenVersion: value }, { merge: true });
        return value;
      });
    } else {
      const ref = db.collection('adminSettings').doc('adminAccounts');
      next = await db.runTransaction(async (tx: any) => {
        const snap = await tx.get(ref);
        const list: any[] = (snap.exists && snap.data()?.adminAccounts) || [];
        const found = list.find((a) => String(a?.id) === String(sub));
        if (!found) return null;
        const value = toSecurity(found).tokenVersion + 1;
        const updated = list.map((a) => (String(a?.id) === String(sub) ? { ...a, tokenVersion: value } : a));
        tx.set(ref, { id: 'adminAccounts', adminAccounts: updated }, { merge: true });
        return value;
      });
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[session] could not bump the token version', err);
    return null;
  }
  if (next !== null) securityCache.set(key, { at: Date.now(), state: { tokenVersion: next, disabled: false, exists: true } });
  return next;
}

export function forgetAccountSecurityCache(src: AccountSource, sub: string): void {
  securityCache.delete(securityCacheKey(src, sub));
}

/**
 * Removes fields from a member's account document. Used when the secret material has
 * been written to `user_secrets` and the legacy copies must not stay readable by the
 * member. Best effort: false when the admin SDK is not configured.
 */
export async function deleteUserAccountFields(docId: string, keys: string[]): Promise<boolean> {
  const db = await getAdminDb();
  if (!db || !docId || !keys.length) return false;
  try {
    const { FieldValue } = await import('firebase-admin/firestore');
    const patch: Record<string, any> = {};
    for (const key of keys) patch[key] = FieldValue.delete();
    await db.collection('userAccounts').doc(docId).update(patch);
    return true;
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[account] could not clear legacy secret fields', err);
    return false;
  }
}
