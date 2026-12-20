import { 
  collection, 
  doc, 
  setDoc, 
  updateDoc,
  deleteDoc, 
  onSnapshot, 
  query,
  orderBy,
  limit,
  getDoc,
  getDocs,
  getDocFromServer
} from 'firebase/firestore';
import { db, isFirestoreOnline } from './firebase.js';
import { authFetch } from './authClient.js';
import { 
  UserActivityLog, 
  AdminSetting, 
  UserAccount,
  WorkoutPlan
} from '../types.js';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errMessage = error instanceof Error ? error.message : String(error);
  const errCode = (error && typeof error === 'object' && 'code' in error) ? (error as any).code : '';
  
  const isPermissionError = 
    errCode === 'permission-denied' || 
    errMessage.toLowerCase().includes('permission-denied') || 
    errMessage.toLowerCase().includes('insufficient permissions');

  const errInfo: FirestoreErrorInfo = {
    error: errMessage,
    authInfo: {
      userId: null,
      email: null,
    },
    operationType,
    path
  };

  console.error('Firestore Realtime Error: ', JSON.stringify(errInfo));

  if (isPermissionError) {
    throw new Error(JSON.stringify(errInfo));
  }
}

// Recursively strips any undefined properties from an object so Firestore setDoc does not throw errors
export function cleanUndefined<T>(obj: T): T {
  if (obj === null || obj === undefined) return obj;
  if (Array.isArray(obj)) {
    return obj.map(item => cleanUndefined(item)) as unknown as T;
  }
  if (typeof obj === 'object') {
    const cleaned = {} as any;
    Object.keys(obj as any).forEach(key => {
      const val = (obj as any)[key];
      if (val !== undefined) {
        cleaned[key] = cleanUndefined(val);
      }
    });
    return cleaned;
  }
  return obj;
}

// Recursively strips both undefined AND null object properties (essential when writing PostgreSQL/Supabase rows into Firestore where rules expect absent optional fields or string types)
export function sanitizeForFirestore<T>(obj: T): T {
  if (obj === null || obj === undefined) return undefined as unknown as T;
  if (Array.isArray(obj)) {
    return obj
      .filter(item => item !== undefined && item !== null)
      .map(item => sanitizeForFirestore(item)) as unknown as T;
  }
  if (typeof obj === 'object') {
    const cleaned = {} as any;
    Object.keys(obj as any).forEach(key => {
      const val = (obj as any)[key];
      if (val !== undefined && val !== null) {
        cleaned[key] = sanitizeForFirestore(val);
      }
    });
    return cleaned;
  }
  return obj;
}

// ==========================================
// REAL-TIME FIRESTORE ACTIVITY LOGS
// ==========================================

export function subscribeToFirestoreActivityLogs(callback: (data: UserActivityLog[]) => void) {
  let cancelled = false;
  getFirestoreActivityLogs()
    .then((logs) => {
      if (!cancelled) callback(logs);
    })
    .catch(() => {});
  return () => {
    cancelled = true;
  };
}

/**
 * The audit trail is written by the server. The browser used to call setDoc on
 * `activityLogs` with no Firestore session, so every write failed with
 * permission-denied and the entry was lost. One server call now decides the author:
 * a member always writes under their own username, an admin may name one.
 */
export async function saveActivityLogDoc(log: UserActivityLog): Promise<boolean> {
  try {
    const res = await authFetch('/api/seo?action=activity-log-create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: log.username,
        action: log.action,
        details: log.details,
      }),
    });
    return res.ok;
  } catch {
    // An audit entry that cannot be written must not break the action it describes.
    return false;
  }
}

export async function saveFirestoreActivityLogDocStrict(log: UserActivityLog): Promise<'created' | 'skipped'> {
  const saved = await saveActivityLogDoc(log);
  return saved ? 'created' : 'skipped';
}

/** Admin-only. Members get an empty list, because the trail holds everyone's activity. */
export async function getFirestoreActivityLogs(): Promise<UserActivityLog[]> {
  try {
    const res = await authFetch('/api/seo?action=activity-log-list&limit=200');
    if (!res.ok) return [];
    const body = await res.json().catch(() => null);
    const rows = Array.isArray(body?.logs) ? body.logs : [];
    return rows as UserActivityLog[];
  } catch {
    return [];
  }
}

/**
 * Removes the rows that were never a real event: what the simulate control wrote, and
 * rows whose "IP" field holds something that is not an address. Admin only; the server
 * decides what matches.
 */
export async function purgeSeededActivityLogs(): Promise<number> {
  try {
    const res = await authFetch('/api/seo?action=activity-log-purge', { method: 'POST' });
    if (!res.ok) return 0;
    const body = await res.json().catch(() => null);
    return Number(body?.deleted) || 0;
  } catch {
    return 0;
  }
}

/**
 * Empties the whole trail, both stores. The screen shows the Firestore trail and its
 * Supabase mirror merged, so a clear that touches one store leaves rows behind that
 * come back on the next load. Admin only; the server does the deleting.
 */
export async function clearAllActivityLogs(): Promise<{ deleted: number; firestore: number; supabase: number }> {
  try {
    const res = await authFetch('/api/seo?action=activity-log-clear', { method: 'POST' });
    if (!res.ok) return { deleted: 0, firestore: 0, supabase: 0 };
    const body = await res.json().catch(() => null);
    return {
      deleted: Number(body?.deleted) || 0,
      firestore: Number(body?.firestore) || 0,
      supabase: Number(body?.supabase) || 0,
    };
  } catch {
    return { deleted: 0, firestore: 0, supabase: 0 };
  }
}

export async function deleteFirestoreActivityLogDoc(id: string): Promise<boolean> {
  try {
    await deleteDoc(doc(db, 'activityLogs', id));
    return true;
  } catch (err) {
    console.warn(`Failed to purge Firestore activityLog ${id}:`, err);
    return false;
  }
}

export async function getFirestoreAdminSettings(): Promise<AdminSetting[]> {
  try {
    const snapshot = await getDocs(collection(db, 'adminSettings'));
    const list: AdminSetting[] = [];
    snapshot.forEach((d) => {
      const data = d.data() as AdminSetting;
      // The document id is the id. Some settings documents are written by server paths that
      // only set fields (credentials, catalogueSeq, entitlements), so they carry no id of
      // their own and the Supabase mirror rejected the row with
      // 'null value in column "id" of relation "admin_settings"'.
      list.push({ ...data, id: (data as any)?.id || d.id });
    });
    return list;
  } catch (err) {
    console.warn("Failed to fetch Firestore adminSettings:", err);
    return [];
  }
}

export async function deleteFirestoreAdminSettingDoc(id: string): Promise<boolean> {
  try {
    // Same reason as the save above: adminSettings is closed to client writes.
    const res = await authFetch('/api/admin/settings/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    return res.ok;
  } catch (err) {
    console.warn(`Failed to purge Firestore adminSetting ${id}:`, err);
    return false;
  }
}

export async function verifyFirestoreConnection(): Promise<{
  online: boolean;
  latencyMs: number;
  details: string;
  error?: string;
}> {
  const start = performance.now();
  try {
    await getDocFromServer(doc(db, '_connection_test_metadata_', 'ping'));
    const latencyMs = Math.round(performance.now() - start);
    return {
      online: true,
      latencyMs,
      details: `Connected (${latencyMs}ms)`
    };
  } catch (err: any) {
    const latencyMs = Math.round(performance.now() - start);
    const msg = err?.message || String(err);
    const code = err?.code || '';
    if (
      code === 'unavailable' ||
      code === 'failed-precondition' ||
      msg.includes('offline') ||
      msg.includes('unavailable') ||
      msg.includes('reach') ||
      msg.includes('respond')
    ) {
      return {
        online: false,
        latencyMs,
        details: 'Server unreachable / Offline',
        error: msg
      };
    }
    // If it's a "doc does not exist" or permission/not found error, Firestore server actually responded
    return {
      online: isFirestoreOnline,
      latencyMs,
      details: isFirestoreOnline ? `Connected (${latencyMs}ms)` : 'Offline mode'
    };
  }
}

// ==========================================
// REAL-TIME FIRESTORE USER ACCOUNTS
// ==========================================

/**
 * Account documents come from the server now: an admin receives every account, a
 * member receives only their own. The browser cannot read the collection any more
 * (the published rules refuse it), so a direct Firestore listener only produced a
 * permission-denied warning and an empty list.
 */
export function subscribeToFirestoreUserAccounts(callback: (data: UserAccount[]) => void) {
  let cancelled = false;
  getFirestoreUserAccounts()
    .then((accounts) => {
      if (!cancelled) callback(accounts);
    })
    .catch(() => {});
  return () => {
    cancelled = true;
  };
}

const ALLOWED_FIRESTORE_USER_ACCOUNT_KEYS = new Set([
  'id',
  'username',
  'displayName',
  'role',
  'gender',
  'weightUnitPreference',
  'telegramUsername',
  'telegramChatId',
  'telegramNotificationsEnabled',
  'waterIntake',
  'bodyWeightHistory',
  'restTimerPrefs',
  'websiteBackground',
  // The three answers the focus panel reads. Without this key the write was accepted and
  // then silently dropped here, so the card came back on the next reload.
  'trainingProfile',
  'twoFactorEnabled',
  'twoFactorSecret',
  'twoFactorBackupCodes',
  'twoFactorBackupCodesRemaining',
  'twoFactorCreatedAt',
  'visibleTabs',
  'createdAt',
  'updatedAt',
  // Setting a password resolves the member's reset request. Without this key the cleared
  // flag was dropped here, so the panel kept showing "Password reset requested" after the
  // admin had already set one.
  'passwordResetRequestedAt',
]);

/** One server-side write for an account document; the server checks who may write what. */
async function writeUserAccountViaServer(account: Record<string, any>, password?: string): Promise<void> {
  const res = await authFetch('/api/admin/account-save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // The password travels to the server only, which writes the hash into
    // user_secrets. It is never part of the account document any more.
    body: JSON.stringify({ account: password ? { ...account, password } : account }),
  });
  if (!res.ok) {
    let message = `Saving the account failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.error) message = String(body.error);
    } catch {
      // keep the status message
    }
    throw new Error(message);
  }
}

export async function saveFirestoreUserAccountDoc(user: UserAccount): Promise<UserAccount> {
  try {
    const cleanUsername = (user?.username || '').trim();
    if (cleanUsername.length < 2) {
      throw new Error('Username must be at least 2 characters.');
    }
    // Admin credentials belong in adminSettings; firestore.rules intentionally blocks 'admin' inside userAccounts.
    if (cleanUsername.toLowerCase() === 'admin') {
      return user;
    }

    const sanitized = sanitizeForFirestore({
      ...user,
      username: cleanUsername,
    }) as UserAccount;

    let targetId = (sanitized.id || '').trim();
    // Whether the caller named the document. Without one there is nothing to save into yet.
    const hasSuppliedId = Boolean(targetId);
    const cleanLower = cleanUsername.toLowerCase();
    let existingData: Record<string, any> | null = null;

    try {
      const allSnap = await getDocs(collection(db, 'userAccounts'));
      const exactDoc = targetId ? allSnap.docs.find(d => d.id === targetId) : undefined;
      if (exactDoc) {
        existingData = exactDoc.data() as Record<string, any>;
      }

      const conflictingDoc = allSnap.docs.find(d => {
        if (exactDoc && d.id === exactDoc.id) return false;
        if (!exactDoc && targetId && d.id === targetId) return false;
        const data = d.data() as Record<string, any>;
        const docUser = typeof data?.username === 'string' ? data.username.trim().toLowerCase() : '';
        return Boolean(docUser && docUser === cleanLower);
      });

      if (conflictingDoc) {
        throw new Error(`Username "${cleanUsername}" already exists! Please choose a different username.`);
      }
    } catch (lookupErr: any) {
      if (lookupErr?.message?.includes('already exists')) {
        throw lookupErr;
      }
      if (targetId && !existingData) {
        try {
          const directSnap = await getDoc(doc(db, 'userAccounts', targetId));
          if (directSnap.exists()) {
            existingData = directSnap.data() as Record<string, any>;
          }
        } catch {
          // ignore read lookup fallback
        }
      }
    }

    if (!targetId) {
      targetId = `user_${cleanLower.replace(/[^a-z0-9_-]+/g, '_')}`;
    }

    const resolvedPassword =
      typeof sanitized.password === 'string' && sanitized.password.length >= 4
        ? sanitized.password
        : typeof existingData?.password === 'string' && existingData.password.length >= 4
          ? existingData.password
          : undefined;

    // The published rules let a session read only its own account document, so the lookup
    // above cannot see another member's document, and /api/admin/account-list never sends a
    // password (hashes live in user_secrets). An existing account therefore arrives with
    // neither readable data nor a password, which is normal, not an error. The server owns
    // both checks now: /api/admin/account-save refuses to create a document that has no
    // password on record, and refuses a username another account already uses.
    if (!hasSuppliedId && !resolvedPassword) {
      throw new Error(`Account "${cleanUsername}" needs a password before it can be created.`);
    }

    const mergedRaw: Record<string, any> = sanitizeForFirestore({
      ...(existingData || {}),
      ...sanitized,
      id: targetId,
      username: cleanUsername,
    });

    const finalPayload: Record<string, any> = {};
    for (const key of Object.keys(mergedRaw)) {
      if (ALLOWED_FIRESTORE_USER_ACCOUNT_KEYS.has(key)) {
        finalPayload[key] = mergedRaw[key];
      }
    }
    if (
      finalPayload.weightUnitPreference !== undefined &&
      finalPayload.weightUnitPreference !== 'kg' &&
      finalPayload.weightUnitPreference !== 'lbs'
    ) {
      delete finalPayload.weightUnitPreference;
    }
    // sanitizeForFirestore drops nulls, so an explicit "clear this" never reached the
    // server and the panel kept showing "Password reset requested" after the admin
    // dismissed it or set a new password. Put the clear back after the allowlist pass.
    if ((user as any)?.passwordResetRequestedAt === null) {
      finalPayload.passwordResetRequestedAt = null;
    }

    try {
      // The panel and the profile screen both write through the server now: the
      // published rules keep userAccounts closed to client writes.
      await writeUserAccountViaServer(finalPayload, resolvedPassword);
      return finalPayload as UserAccount;
    } catch (writeErr: any) {
      const code = String(writeErr?.code || '');
      const msg = String(writeErr?.message || '');
      const isPermError =
        code.includes('permission-denied') ||
        msg.toLowerCase().includes('missing or insufficient permissions') ||
        msg.toLowerCase().includes('permission');

      const existingUsernameLower =
        typeof existingData?.username === 'string' ? existingData.username.trim().toLowerCase() : '';
      const isUsernameRename = Boolean(existingData && existingUsernameLower && existingUsernameLower !== cleanLower);

      // Legacy deployed firestore.rules block in-place username mutation on update (`incoming().username.lower() == existing().username.lower()`).
      // Migrate atomically by creating the renamed document under a fresh ID and deleting the old document.
      if (isPermError && isUsernameRename && resolvedPassword && resolvedPassword.length >= 4) {
        const slug = cleanLower.replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80) || 'user';
        const migratedId = `user_${slug}_${Date.now().toString(36)}`;
        const migratedPayload: Record<string, any> = {
          ...finalPayload,
          id: migratedId,
          username: cleanUsername,
        };
        await setDoc(doc(db, 'userAccounts', migratedId), migratedPayload);
        // The hash still goes through the server, into user_secrets, never the document.
        if (resolvedPassword) {
          await writeUserAccountViaServer(
            { id: migratedId, username: cleanUsername },
            resolvedPassword
          ).catch(() => undefined);
        }
        await deleteDoc(doc(db, 'userAccounts', targetId)).catch((delErr) => {
          console.warn('Firestore legacy username doc cleanup warning:', delErr);
        });
        return migratedPayload as UserAccount;
      }

      throw writeErr;
    }
  } catch (err) {
    console.warn("Firestore saveUserAccountDoc error:", err);
    throw err;
  }
}

export async function deleteFirestoreUserAccountDoc(id: string) {
  try {
    const res = await authFetch('/api/admin/account-delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    if (!res.ok) {
      let message = `Deleting the account failed (${res.status})`;
      try {
        const body = await res.json();
        if (body?.error) message = String(body.error);
      } catch {
        // keep the status message
      }
      throw new Error(message);
    }
    return;
  } catch (err) {
    console.warn("Firestore deleteUserAccountDoc error:", err);
    throw err;
  }
}

// ==========================================
// REAL-TIME FIRESTORE ADMIN SETTINGS
// ==========================================

export function subscribeToFirestoreAdminSettings(callback: (data: AdminSetting[]) => void) {
  return onSnapshot(collection(db, 'adminSettings'), (snapshot) => {
    const list: AdminSetting[] = [];
    snapshot.forEach((doc) => {
      list.push(doc.data() as AdminSetting);
    });
    callback(list);
  }, (error) => {
    console.warn("Firestore adminSettings subscription info:", error.message);
  });
}

/**
 * Admin settings are written by the server, not by the browser.
 *
 * The published rules keep adminSettings closed to clients (it holds the admin
 * list, the Telegram bot token and other secrets), so a direct Firestore write
 * fails with "Missing or insufficient permissions". The server checks the admin
 * claim, writes the document with the Admin SDK and refreshes the public mirror.
 */
export async function saveFirestoreAdminSettingDoc(setting: AdminSetting) {
  const res = await authFetch('/api/admin/settings/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ setting }),
  });
  if (!res.ok) {
    let message = `Saving ${setting.id} failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.error) message = String(body.error);
    } catch {
      // keep the status message
    }
    console.warn("saveAdminSettingDoc error:", message);
    throw new Error(message);
  }
}

// ==========================================
// PUBLIC SETTINGS (member-safe subset)
// ==========================================

/**
 * The only adminSettings fields a member's screen needs, and none of them are secret.
 * Everything else in that document (bot token, admin accounts, 2FA secrets, password)
 * must stay admin-only once the rules are tightened.
 */
export const PUBLIC_SETTING_KEYS = [
  'favicon',
  'imageUrl',
  'dimPercent',
  'autoLogoutEnabled',
  'autoLogoutMinutes',
  'loginLockoutSeconds',
  'loginMaxAttempts',
  // The gym's default member theme. A member cannot read the adminSettings document
  // that holds it, so the mirror is how the admin's pick reaches a member's shell.
  'defaultTheme',
] as const;

export function buildPublicSettings(setting: AdminSetting): Record<string, any> {
  const out: Record<string, any> = { updatedAt: new Date().toISOString() };
  for (const key of PUBLIC_SETTING_KEYS) {
    const value = (setting as any)[key];
    if (value !== undefined) out[key] = value;
  }
  // Only the document that carries the bot config may speak for it: a theme or SEO save
  // must not reset these flags in the mirror.
  if ((setting as any).telegramConfig && typeof (setting as any).telegramConfig === 'object') {
    const tg: any = (setting as any).telegramConfig;
    out.telegramBotConfigured = Boolean(String(tg.botToken || '').trim());
    out.telegramEnabled = Boolean(tg.enabled);
    out.telegramNotifyWater = tg.notifyWater !== false;
  }
  return out;
}

/** Mirrors the member-safe subset into publicSettings/app. Never throws: the admin save must succeed regardless. */
export async function saveFirestorePublicSettings(setting: AdminSetting): Promise<void> {
  try {
    await setDoc(
      doc(db, 'publicSettings', 'app'),
      sanitizeForFirestore(buildPublicSettings(setting) as any),
      { merge: true }
    );
  } catch (err) {
    console.warn('Firestore savePublicSettings error:', err);
  }
}

export function subscribeToFirestorePublicSettings(callback: (data: Record<string, any> | null) => void) {
  return onSnapshot(
    doc(db, 'publicSettings', 'app'),
    (snapshot) => callback(snapshot.exists() ? (snapshot.data() as Record<string, any>) : null),
    (error) => {
      console.warn('Firestore publicSettings subscription info:', error.message);
    }
  );
}

/** One member's own account document, instead of the whole collection. */
export function subscribeToFirestoreOwnUserAccount(
  accountId: string,
  callback: (data: UserAccount | null) => void
) {
  if (!accountId) {
    callback(null);
    return () => {};
  }
  return onSnapshot(
    doc(db, 'userAccounts', accountId),
    (snapshot) => callback(snapshot.exists() ? (snapshot.data() as UserAccount) : null),
    (error) => {
      console.warn('Firestore own account subscription info:', error.message);
    }
  );
}

export async function getFirestoreUserAccounts(): Promise<UserAccount[]> {
  try {
    const res = await authFetch('/api/admin/account-list');
    if (!res.ok) return [];
    const body = await res.json().catch(() => null);
    return Array.isArray(body?.accounts) ? (body.accounts as UserAccount[]) : [];
  } catch {
    return [];
  }
}

// ==========================================
// FIRESTORE WORKOUT PLANS
// ==========================================

export async function getFirestoreWorkoutPlans(): Promise<WorkoutPlan[]> {
  try {
    const snapshot = await getDocs(collection(db, 'workoutPlans'));
    const list: WorkoutPlan[] = [];
    snapshot.forEach(d => list.push(d.data() as WorkoutPlan));
    return list;
  } catch (err) {
    console.warn("Failed to fetch Firestore workoutPlans:", err);
    return [];
  }
}

export async function saveFirestoreWorkoutPlanDoc(plan: WorkoutPlan) {
  try {
    await setDoc(doc(db, 'workoutPlans', plan.id), sanitizeForFirestore(plan));
  } catch (err) {
    console.warn("Firestore saveWorkoutPlanDoc error:", err);
    throw err;
  }
}

/**
 * Writes only the named fields on a workout plan.
 *
 * Metadata changes such as a username rename must use this, never saveFirestoreWorkoutPlanDoc:
 * setDoc rewrites the whole document from a snapshot, so a rename would also write back the
 * exercises as they were when the plan was read and could overwrite a member's edits.
 */
export async function updateFirestoreWorkoutPlanFields(
  planId: string,
  fields: Partial<Pick<WorkoutPlan, 'ownerUsername' | 'createdBy' | 'updatedAt'>>
) {
  const payload = sanitizeForFirestore({ ...fields } as any);
  if (!Object.keys(payload).length) return;
  try {
    await updateDoc(doc(db, 'workoutPlans', planId), payload);
  } catch (err) {
    console.warn("Firestore updateWorkoutPlanFields error:", err);
    throw err;
  }
}
