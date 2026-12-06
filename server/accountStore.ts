/**
 * Reads and writes the account documents the server needs for login.
 * Uses firebase-admin when FIREBASE_SERVICE_ACCOUNT_JSON is set, otherwise falls
 * back to the old public Firestore REST read (read-only, so password re-hash and
 * backup code burning are skipped in that mode).
 */
import { getAdminDb } from './firestoreAdmin.js';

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
