import { authFetch } from './authClient.js';
import {
  supabase,
  isSupabaseConfigured,
  isServerSupabaseConfigured,
  setServerSupabaseConfigured,
  callSupabaseProxy,
} from './supabase.js';
import {
  UserAccount,
  AdminSetting,
  AdminAccount,
  UserActivityLog
} from '../types.js';
import {
  saveActivityLogDoc,
  getFirestoreActivityLogs,
  subscribeToFirestoreUserAccounts,
  saveFirestoreUserAccountDoc,
  deleteFirestoreUserAccountDoc,
  getFirestoreUserAccounts,
  subscribeToFirestoreAdminSettings,
  saveFirestoreAdminSettingDoc,
  getFirestoreAdminSettings,
  getFirestoreWorkoutPlans,
  verifyFirestoreConnection,
  sanitizeForFirestore
} from './firebaseService.js';

// Helper to convert snake_case Supabase DB record to camelCase TS object
export function mapFromDb<T>(record: any): T {
  if (!record) return record;
  const result: any = {};
  Object.keys(record).forEach(key => {
    const camelKey = key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
    result[camelKey] = record[key];
  });
  return result as T;
}

// Helper to convert camelCase TS object to snake_case Supabase DB record
export function mapToDb(obj: any): any {
  if (!obj) return obj;
  const result: any = {};
  const transientKeys = [
    'isFromDatabase',
    'is_from_database',
    'isLocal',
    'is_local',
    // A member's website background is Firestore-only: a compressed data URL would
    // bloat the mirror rows and there is no user_accounts column for it.
    'websiteBackground',
    'website_background',
    // Same for the member's own theme pick: it lives on the Firestore account document.
    'theme',
  ];
  Object.keys(obj).forEach(key => {
    if (transientKeys.includes(key)) return;
    const snakeKey = key.replace(/([A-Z])/g, '_$1').toLowerCase();
    const val = obj[key];
    if (
      (snakeKey.endsWith('_at') || snakeKey === 'subscription_end_date') &&
      typeof val === 'string' &&
      val.trim() === ''
    ) {
      if (snakeKey === 'created_at' || snakeKey === 'updated_at') {
        return; // omit empty created_at/updated_at so DB defaults apply
      }
      result[snakeKey] = null;
      return;
    }
    result[snakeKey] = val;
  });
  return result;
}

// Graceful handler for Supabase table/schema errors to prevent dev overlay popups & repeated log noise
const warnedContexts = new Set<string>();

function handleSupabaseError(context: string, error: any) {
  if (!error) return;
  const msg = typeof error === 'string' ? error : (error.message || String(error));
  if (msg.includes('schema cache') || msg.includes('Could not find the table') || msg.includes('PGRST301')) {
    if (!warnedContexts.has(context)) {
      warnedContexts.add(context);
      console.debug(`[Supabase] Table not initialized for ${context}, fallback active.`);
    }
  } else {
    console.debug(`[Supabase] ${context}:`, msg);
  }
}

let pendingServerCheck: Promise<boolean> | null = null;

export async function ensureSupabaseConfigured(forceRecheck = false): Promise<boolean> {
  if (isSupabaseConfigured && supabase) return true;
  if (!forceRecheck && isServerSupabaseConfigured()) return true;
  if (!forceRecheck && pendingServerCheck) return pendingServerCheck;

  pendingServerCheck = (async () => {
    try {
      const res = await authFetch('/api/supabase', { method: 'GET' });
      if (res.ok) {
        const json = await res.json();
        const configured = Boolean(json?.configured);
        setServerSupabaseConfigured(configured);
        return configured;
      }
    } catch {
      // ignore
    } finally {
      pendingServerCheck = null;
    }
    return false;
  })();

  return pendingServerCheck;
}

export async function supabaseSelect(
  table: string,
  options?: { select?: string; orderBy?: string; ascending?: boolean; limit?: number }
): Promise<{ data: any[] | null; error?: string }> {
  if (isSupabaseConfigured && supabase) {
    let query = supabase.from(table).select(options?.select || '*');
    if (options?.orderBy) {
      query = query.order(options.orderBy, { ascending: Boolean(options.ascending) });
    }
    if (options?.limit && options.limit > 0) {
      query = query.limit(options.limit);
    }
    const { data, error } = await query;
    return { data: data || null, error: error?.message };
  }

  if (await ensureSupabaseConfigured()) {
    try {
      const res = await callSupabaseProxy({ action: 'select', table, ...(options || {}) });
      if (res?.success) return { data: res.data || [] };
      return { data: null, error: res?.error || 'Supabase proxy select failed' };
    } catch (err: any) {
      return { data: null, error: err?.message || String(err) };
    }
  }

  return { data: null, error: 'Supabase not configured' };
}

export async function supabaseInsert(
  table: string,
  payload: Record<string, any>
): Promise<{ success: boolean; error?: string }> {
  if (isSupabaseConfigured && supabase) {
    const { error } = await supabase.from(table).insert(payload);
    return error ? { success: false, error: error.message } : { success: true };
  }

  if (await ensureSupabaseConfigured()) {
    try {
      const res = await callSupabaseProxy({ action: 'insert', table, payload });
      return res?.success ? { success: true } : { success: false, error: res?.error || 'Insert failed' };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  }

  return { success: false, error: 'Supabase not configured' };
}

export async function supabaseDelete(
  table: string,
  column: string,
  value: string
): Promise<{ success: boolean; error?: string }> {
  if (isSupabaseConfigured && supabase) {
    const { error } = await supabase.from(table).delete().eq(column, value);
    return error ? { success: false, error: error.message } : { success: true };
  }

  if (await ensureSupabaseConfigured()) {
    try {
      const res = await callSupabaseProxy({ action: 'delete', table, column, value });
      return res?.success ? { success: true } : { success: false, error: res?.error || 'Delete failed' };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  }

  return { success: false, error: 'Supabase not configured' };
}

export async function verifySupabaseConnection(): Promise<{
  online: boolean;
  configured: boolean;
  latencyMs: number;
  details: string;
  error?: string;
}> {
  // 1. Check server-side private environment variables via /api/supabase proxy first
  try {
    const res = await authFetch('/api/supabase', { method: 'GET' });
    if (res.ok) {
      const json = await res.json();
      setServerSupabaseConfigured(Boolean(json?.configured));
      if (json?.configured) {
        return {
          online: Boolean(json.online),
          configured: true,
          latencyMs: Number(json.latencyMs) || 0,
          details: json.details || 'Connected via Private Server Env',
          error: json.error,
        };
      }
    }
  } catch {
    // ignore proxy fetch error and fall through to client check if VITE_ vars exist
  }

  // 2. Fallback: direct browser Supabase client (if VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY are set)
  if (!isSupabaseConfigured || !supabase) {
    return {
      online: false,
      configured: false,
      latencyMs: 0,
      details: 'Not Configured (Set SUPABASE_URL & SUPABASE_ANON_KEY on server)'
    };
  }

  const start = performance.now();
  try {
    const { error } = await supabase.from('admin_settings').select('id').limit(1);
    const latencyMs = Math.round(performance.now() - start);

    if (error && (error.message?.includes('FetchError') || error.message?.includes('Failed to fetch') || error.message?.includes('network'))) {
      return {
        online: false,
        configured: true,
        latencyMs,
        details: 'Network Unreachable',
        error: error.message
      };
    }

    return {
      online: true,
      configured: true,
      latencyMs,
      details: `Connected (${latencyMs}ms)`
    };
  } catch (err: any) {
    const latencyMs = Math.round(performance.now() - start);
    return {
      online: false,
      configured: true,
      latencyMs,
      details: 'Connection Failed',
      error: err?.message || String(err)
    };
  }
}

export interface TableDiagnosticStatus {
  tableName: string;
  displayName: string;
  status: 'active' | 'missing' | 'error' | 'unconfigured';
  message: string;
}

export async function checkSupabaseTablesStatus(): Promise<{
  configured: boolean;
  tables: TableDiagnosticStatus[];
  allCriticalTablesExist: boolean;
  checkedAt: string;
}> {
  const criticalTables = [
    { tableName: 'user_accounts', displayName: 'User Accounts' },
    { tableName: 'profiles', displayName: 'User Profiles' },
    { tableName: 'activity_logs', displayName: 'Activity Logs' },
    { tableName: 'admin_settings', displayName: 'Admin Settings' },
    { tableName: 'workout_plans', displayName: 'Workout Plans' }
  ];

  // 1. Prefer server-side proxy check (works with private SUPABASE_URL & SUPABASE_ANON_KEY without VITE_)
  if (!isSupabaseConfigured || !supabase || isServerSupabaseConfigured()) {
    try {
      const proxyRes = await callSupabaseProxy({ action: 'check_tables' });
      if (proxyRes && Array.isArray(proxyRes.tables)) {
        if (proxyRes.configured || !isSupabaseConfigured || !supabase) {
          return {
            configured: Boolean(proxyRes.configured),
            tables: proxyRes.tables,
            allCriticalTablesExist: Boolean(proxyRes.allCriticalTablesExist),
            checkedAt: proxyRes.checkedAt || new Date().toLocaleTimeString(),
          };
        }
      }
    } catch {
      // fall through
    }
  }

  if (!isSupabaseConfigured || !supabase) {
    return {
      configured: false,
      tables: criticalTables.map(t => ({
        tableName: t.tableName,
        displayName: t.displayName,
        status: 'unconfigured' as const,
        message: 'Supabase URL/Key not configured on server (using Firestore)'
      })),
      allCriticalTablesExist: false,
      checkedAt: new Date().toLocaleTimeString()
    };
  }

  const results: TableDiagnosticStatus[] = await Promise.all(
    criticalTables.map(async ({ tableName, displayName }) => {
      try {
        const { error } = await supabase.from(tableName).select('id').limit(1);
        if (!error) {
          return {
            tableName,
            displayName,
            status: 'active' as const,
            message: 'Table active & synchronized'
          };
        }

        const msg = error.message || String(error);
        if (
          msg.includes('schema cache') ||
          msg.includes('Could not find the table') ||
          msg.includes('relation') ||
          msg.includes('PGRST301') ||
          (error as any).code === '42P01'
        ) {
          return {
            tableName,
            displayName,
            status: 'missing' as const,
            message: `Table missing in schema (public.${tableName})`
          };
        }

        return {
          tableName,
          displayName,
          status: 'error' as const,
          message: msg
        };
      } catch (err: any) {
        return {
          tableName,
          displayName,
          status: 'error' as const,
          message: err?.message || String(err)
        };
      }
    })
  );

  const allExist = results.every(r => r.status === 'active');

  return {
    configured: true,
    tables: results,
    allCriticalTablesExist: allExist,
    checkedAt: new Date().toLocaleTimeString()
  };
}

// ==========================================
// USER ACCOUNTS & PROFILES
// ==========================================

const userAccountListeners: Array<(data: UserAccount[]) => void> = [];

let cachedUserAccounts: UserAccount[] = [];

function notifyUserAccountListeners(accounts: UserAccount[]) {
  cachedUserAccounts = accounts;
  userAccountListeners.forEach(cb => {
    try { cb(accounts); } catch (e) { console.warn("Listener error:", e); }
  });
}

export function subscribeToUserAccounts(callback: (data: UserAccount[]) => void) {
  callback(cachedUserAccounts);
  userAccountListeners.push(callback);

  const unsubFirestore = subscribeToFirestoreUserAccounts((fsAccounts) => {
    if (fsAccounts) {
      notifyUserAccountListeners(fsAccounts);
    }
  });

  if (isSupabaseConfigured && supabase) {
    const fetchAccounts = async () => {
      const { data, error } = await supabase
        .from('user_accounts')
        .select('*');

      if (!error && data) {
        const mapped = data.map(item => mapFromDb<UserAccount>(item));
        notifyUserAccountListeners(mapped);
      } else if (error) {
        handleSupabaseError("subscribeToUserAccounts", error);
      }
    };

    fetchAccounts();

    const channelName = `accounts_${Math.random().toString(36).substring(2, 9)}`;
    const channel = supabase
      .channel(channelName)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_accounts' }, () => {
        fetchAccounts();
      })
      .subscribe();

    return () => {
      const idx = userAccountListeners.indexOf(callback);
      if (idx !== -1) userAccountListeners.splice(idx, 1);
      if (unsubFirestore) unsubFirestore();
      supabase.removeChannel(channel);
    };
  } else {
    // Check server-side Supabase proxy on mount and hydrate if Firestore had no data
    ensureSupabaseConfigured().then(async (ok) => {
      if (!ok) return;
      const { data, error } = await supabaseSelect('user_accounts');
      if (!error && data && data.length > 0 && cachedUserAccounts.length === 0) {
        notifyUserAccountListeners(data.map(item => mapFromDb<UserAccount>(item)));
      }
    }).catch(() => {});
  }

  return () => {
    const idx = userAccountListeners.indexOf(callback);
    if (idx !== -1) userAccountListeners.splice(idx, 1);
    if (unsubFirestore) unsubFirestore();
  };
}

export async function saveUserAccountDoc(user: UserAccount): Promise<UserAccount> {
  const savedUser: UserAccount = sanitizeForFirestore({ ...user });
  // sanitizeForFirestore drops nulls, and this is the first pass the account takes, so an
  // explicit "clear the reset request" died here before saveFirestoreUserAccountDoc could
  // put it back. Keep the clear on the object we pass on.
  if ((user as any)?.passwordResetRequestedAt === null) {
    (savedUser as any).passwordResetRequestedAt = null;
  }
  const originalId = (savedUser.id || '').trim();

  // Persist to Firestore first so failed writes never poison in-memory cache
  const persistedUser = await saveFirestoreUserAccountDoc(savedUser);

  const byOrigIdIdx = originalId ? cachedUserAccounts.findIndex(u => u.id === originalId) : -1;
  const byPersistedIdIdx = persistedUser.id ? cachedUserAccounts.findIndex(u => u.id === persistedUser.id) : -1;
  const existingIdx = byOrigIdIdx >= 0
    ? byOrigIdIdx
    : byPersistedIdIdx >= 0
      ? byPersistedIdIdx
      : cachedUserAccounts.findIndex(u => u.username.toLowerCase() === persistedUser.username.toLowerCase());
  const updatedList = existingIdx >= 0
    ? cachedUserAccounts.map((u, i) => (i === existingIdx ? persistedUser : u))
    : [...cachedUserAccounts, persistedUser];

  notifyUserAccountListeners(updatedList);

  if (await ensureSupabaseConfigured()) {
    if (originalId && persistedUser.id && originalId !== persistedUser.id) {
      await supabaseDelete('user_accounts', 'id', originalId).catch(() => {});
      await supabaseDelete('profiles', 'id', originalId).catch(() => {});
    }
    const dbPayload = mapToDb(persistedUser);
    const res = await safeUpsert('user_accounts', dbPayload, 'id');
    if (!res.success) {
      if (res.error?.toLowerCase().includes('already exists')) {
        throw new Error(res.error);
      }
      handleSupabaseError("saveUserAccountDoc", res.error);
    }

    const profilePayload = {
      id: persistedUser.id,
      username: persistedUser.username,
      display_name: persistedUser.displayName?.trim() || persistedUser.username
    };
    await safeUpsert('profiles', profilePayload, 'id');
  }

  return persistedUser;
}

export async function deleteUserAccountDoc(id: string) {
  await deleteFirestoreUserAccountDoc(id);

  const updatedList = cachedUserAccounts.filter(u => u.id !== id && u.username.toLowerCase() !== id.toLowerCase());
  notifyUserAccountListeners(updatedList);

  if (await ensureSupabaseConfigured()) {
    const res = await supabaseDelete('user_accounts', 'id', id);
    await supabaseDelete('profiles', 'id', id);
    if (!res.success && res.error) {
      handleSupabaseError("deleteUserAccountDoc", res.error);
    }
  }
}

// ==========================================
// ADMIN SETTINGS
// ==========================================

const adminSettingListeners: Array<(data: AdminSetting[]) => void> = [];

function notifyAdminSettingListeners(settings: AdminSetting[]) {
  adminSettingListeners.forEach(cb => {
    try { cb(settings); } catch (e) { console.warn("Listener error:", e); }
  });
}

export function mergeAdminSettings(sources: (AdminSetting[] | null | undefined)[]): AdminSetting[] {
  const map = new Map<string, AdminSetting>();

  for (const list of sources) {
    if (!list) continue;
    for (const doc of list) {
      if (!doc || !doc.id) continue;
      const existing = map.get(doc.id);
      if (!existing) {
        map.set(doc.id, JSON.parse(JSON.stringify(doc)));
      } else {
        if (doc.id === 'adminAccounts') {
          const accs1 = existing.adminAccounts || [];
          const accs2 = doc.adminAccounts || [];
          const accsMap = new Map<string, AdminAccount>();

          [...accs1, ...accs2].forEach(acc => {
            if (acc && acc.username) {
              const key = acc.username.toLowerCase().trim();
              const prev = accsMap.get(key);
              if (!prev) {
                accsMap.set(key, { ...acc });
              } else {
                accsMap.set(key, {
                  ...prev,
                  ...acc,
                  password: acc.password || prev.password,
                  role: acc.role || prev.role
                });
              }
            }
          });

          map.set(doc.id, {
            ...existing,
            ...doc,
            adminAccounts: Array.from(accsMap.values())
          });
        } else if (doc.id === 'credentials') {
          map.set(doc.id, {
            ...existing,
            ...doc,
            username: doc.username || existing.username,
            password: doc.password || existing.password
          });
        } else {
          map.set(doc.id, {
            ...existing,
            ...doc
          });
        }
      }
    }
  }

  return Array.from(map.values());
}

let cachedFirestoreAdminSettings: AdminSetting[] = [];
let cachedSupabaseAdminSettings: AdminSetting[] = [];

export function subscribeToAdminSettings(callback: (data: AdminSetting[]) => void) {
  callback(mergeAdminSettings([cachedSupabaseAdminSettings, cachedFirestoreAdminSettings]));
  adminSettingListeners.push(callback);

  const updateAndSync = () => {
    const merged = mergeAdminSettings([cachedSupabaseAdminSettings, cachedFirestoreAdminSettings]);
    notifyAdminSettingListeners(merged);
  };

  const unsubFirestore = subscribeToFirestoreAdminSettings((fsSettings) => {
    if (fsSettings) {
      cachedFirestoreAdminSettings = fsSettings;
      updateAndSync();
    }
  });

  if (isSupabaseConfigured && supabase) {
    const fetchSettings = async () => {
      const { data, error } = await supabase
        .from('admin_settings')
        .select('*');

      if (!error && data) {
        const mapped = data.map(item => {
          const parsed = mapFromDb<AdminSetting>(item);
          if (parsed.id === 'adminAccounts' && (!parsed.adminAccounts || parsed.adminAccounts.length === 0)) {
            if (parsed.password) {
              try {
                parsed.adminAccounts = JSON.parse(parsed.password);
              } catch {
                // Ignore json parse error
              }
            }
          }
          return parsed;
        });
        cachedSupabaseAdminSettings = mapped;
        updateAndSync();
      }
    };

    fetchSettings();

    const channelName = `settings_${Math.random().toString(36).substring(2, 9)}`;
    const channel = supabase
      .channel(channelName)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'admin_settings' }, () => {
        fetchSettings();
      })
      .subscribe();

    return () => {
      const idx = adminSettingListeners.indexOf(callback);
      if (idx !== -1) adminSettingListeners.splice(idx, 1);
      if (unsubFirestore) unsubFirestore();
      supabase.removeChannel(channel);
    };
  } else {
    ensureSupabaseConfigured().then(async (ok) => {
      if (!ok) return;
      const { data, error } = await supabaseSelect('admin_settings');
      if (!error && data && data.length > 0) {
        cachedSupabaseAdminSettings = data.map(item => {
          const parsed = mapFromDb<AdminSetting>(item);
          if (parsed.id === 'adminAccounts' && (!parsed.adminAccounts || parsed.adminAccounts.length === 0) && parsed.password) {
            try { parsed.adminAccounts = JSON.parse(parsed.password); } catch { /* ignore */ }
          }
          return parsed;
        });
        updateAndSync();
      }
    }).catch(() => {});
  }

  return () => {
    const idx = adminSettingListeners.indexOf(callback);
    if (idx !== -1) adminSettingListeners.splice(idx, 1);
    if (unsubFirestore) unsubFirestore();
  };
}

export async function saveAdminSettingDoc(setting: AdminSetting) {
  const cleanSetting = sanitizeForFirestore(setting);

  await saveFirestoreAdminSettingDoc(cleanSetting);

  const existingIdx = cachedFirestoreAdminSettings.findIndex(s => s.id === cleanSetting.id);
  cachedFirestoreAdminSettings = existingIdx >= 0
    ? cachedFirestoreAdminSettings.map((s, i) => (i === existingIdx ? cleanSetting : s))
    : [...cachedFirestoreAdminSettings, cleanSetting];

  notifyAdminSettingListeners(mergeAdminSettings([cachedSupabaseAdminSettings, cachedFirestoreAdminSettings]));

  if (await ensureSupabaseConfigured()) {
    try {
      const dbPayload = mapToDb(cleanSetting);
      const res = await safeUpsert('admin_settings', dbPayload);

      if (!res.success) {
        if (cleanSetting.id === 'adminAccounts' && cleanSetting.adminAccounts) {
          const fallbackPayload: any = {
            id: 'adminAccounts',
            password: JSON.stringify(cleanSetting.adminAccounts),
            visible_tabs: { adminAccounts: cleanSetting.adminAccounts }
          };
          const fallbackRes = await safeUpsert('admin_settings', fallbackPayload);
          if (!fallbackRes.success) {
            handleSupabaseError("saveAdminSettingDoc (fallback)", fallbackRes.error);
          }
        } else {
          handleSupabaseError("saveAdminSettingDoc", res.error);
        }
      }
    } catch (err) {
      handleSupabaseError("saveAdminSettingDoc", err);
    }
  }
}

// ==========================================
// ACTIVITY LOGS
// ==========================================

const activityLogListeners: Array<(data: UserActivityLog[]) => void> = [];

function notifyActivityLogListeners(logs: UserActivityLog[]) {
  activityLogListeners.forEach(cb => {
    try { cb(logs); } catch (e) { console.warn("Listener error:", e); }
  });
}

/**
 * A row that has just been written, handed to each open subscription so it can merge it in.
 *
 * `logActivity` used to broadcast the new row as if it were the whole trail, and every
 * subscriber replaced its list with it: one simulated test row blanked the security panel
 * to zero events until someone pressed refresh. A subscription owns its own list, so a
 * single row is merged into that list instead of standing in for it.
 */
const activityLogRowSinks: Array<(row: UserActivityLog) => void> = [];

/**
 * One list out of the three sources a subscription holds.
 *
 * Exported and pure so a proof can hold the rule still: rows are keyed by id, the newest
 * row wins, and a row that is only on this device is never dropped because a server read
 * came back without it.
 */
export function mergeActivityLogs(
  firestoreLogs: UserActivityLog[],
  supabaseLogs: UserActivityLog[],
  freshRows: Map<string, UserActivityLog> = new Map(),
): UserActivityLog[] {
  const map = new Map<string, UserActivityLog>();
  firestoreLogs.forEach(l => { if (l && l.id) map.set(l.id, l); });
  supabaseLogs.forEach(l => { if (l && l.id) map.set(l.id, l); });
  freshRows.forEach(l => { if (l && l.id) map.set(l.id, l); });
  return Array.from(map.values()).sort((a, b) =>
    new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );
}

export function subscribeToActivityLogs(callback: (data: UserActivityLog[]) => void) {
  let firestoreLogs: UserActivityLog[] = [];
  let supabaseLogs: UserActivityLog[] = [];
  /** Rows written on this device since the last server read, so they are never lost. */
  const freshRows = new Map<string, UserActivityLog>();

  const emitCombinedLogs = () => {
    notifyActivityLogListeners(mergeActivityLogs(firestoreLogs, supabaseLogs, freshRows));
  };

  /* No empty emit here. This used to call `callback([])` on subscribe, which blanked a panel
     that already had rows on screen every time the section was re-opened, and it is the
     second half of the "0 events" bug. The first real answer comes from the server read
     below, and a trail that really is empty still arrives as an empty list from there. */
  activityLogListeners.push(callback);

  const sink = (row: UserActivityLog) => {
    if (!row || !row.id) return;
    freshRows.set(row.id, row);
    emitCombinedLogs();
  };
  activityLogRowSinks.push(sink);

  // The trail is read from the server (admin token), not from a Firestore listener:
  // the browser has no Firestore session, so the listener only errored.
  let cancelled = false;
  getFirestoreActivityLogs()
    .then((fLogs) => {
      if (cancelled) return;
      firestoreLogs = fLogs;
      emitCombinedLogs();
    })
    .catch(() => {});
  const unsubscribeFirestore = () => {
    cancelled = true;
  };

  let unsubscribeSupabase = () => {};
  if (isSupabaseConfigured && supabase) {
    const fetchSupabaseLogs = async () => {
      try {
        const { data, error } = await supabase
          .from('activity_logs')
          .select('*')
          .order('timestamp', { ascending: false });

        if (!error && data) {
          supabaseLogs = data.map(item => mapFromDb<UserActivityLog>(item));
          emitCombinedLogs();
        } else if (error) {
          handleSupabaseError("fetchSupabaseLogs", error);
        }
      } catch (err) {
        handleSupabaseError("fetchSupabaseLogs", err);
      }
    };

    fetchSupabaseLogs();

    try {
      const channelName = `logs_${Math.random().toString(36).substring(2, 9)}`;
      const channel = supabase
        .channel(channelName)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'activity_logs' }, () => {
          fetchSupabaseLogs();
        })
        .subscribe();

      unsubscribeSupabase = () => {
        supabase.removeChannel(channel);
      };
    } catch (err) {
      handleSupabaseError("subscribeToActivityLogs channel", err);
    }
  } else {
    ensureSupabaseConfigured().then(async (ok) => {
      if (!ok) return;
      const { data, error } = await supabaseSelect('activity_logs', { orderBy: 'timestamp', ascending: false });
      if (!error && data) {
        supabaseLogs = data.map(item => mapFromDb<UserActivityLog>(item));
        emitCombinedLogs();
      }
    }).catch(() => {});
  }

  return () => {
    const idx = activityLogListeners.indexOf(callback);
    if (idx !== -1) activityLogListeners.splice(idx, 1);
    const sinkIdx = activityLogRowSinks.indexOf(sink);
    if (sinkIdx !== -1) activityLogRowSinks.splice(sinkIdx, 1);
    if (typeof unsubscribeFirestore === 'function') unsubscribeFirestore();
    if (typeof unsubscribeSupabase === 'function') unsubscribeSupabase();
  };
}

export async function logActivity(username: string, action: string, details: string) {
  const newLog: UserActivityLog = {
    id: `log_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`,
    username: (username || 'Unknown User').slice(0, 100),
    action: (action || 'event').slice(0, 100),
    details: (details || '').slice(0, 1000),
    timestamp: new Date().toISOString()
  };

  // Show the row immediately, then let the server write it. The browser used to
  // insert into Supabase directly, which the row-level rules refuse (and it showed
  // up as "logActivity Supabase insert: Unauthorized" in the console); the server
  // holds the service key, so the entry actually persists.
  //
  // Each open subscription merges this one row into the list it already has. Passing
  // `[newLog]` to the subscribers as a whole list is what made one simulated test row
  // replace the entire trail on the security panel.
  activityLogRowSinks.forEach((sink) => {
    try { sink(newLog); } catch (e) { console.warn('Log sink error:', e); }
  });
  await saveActivityLogDoc(newLog).catch(() => false);
}

/**
 * Helper to upsert a record with safe foreign key fallback and schema cache handling
 */
/**
 * Many rows, a handful of requests.
 *
 * The per-row loop this replaces took ~105 seconds for a 200-row log and tripped the admin
 * rate limit part-way through, so rows were silently left behind. Rows go in chunks of 50;
 * a chunk that fails comes back with the ids that failed, which the caller adds to the same
 * summary it already reports, so a partial failure still shows as one.
 */
export async function safeUpsertMany(
  table: string,
  payloads: any[],
  onConflict: string = 'id'
): Promise<{ synced: number; failed: { id: string; error: string }[] }> {
  const rows = (payloads || []).filter(Boolean);
  if (!rows.length) return { synced: 0, failed: [] };

  if (!isSupabaseConfigured || !supabase) {
    if (await ensureSupabaseConfigured()) {
      try {
        const res = await callSupabaseProxy({ action: 'upsert_many', table, payloads: rows, onConflict });
        const failed = Array.isArray(res?.failed) ? res.failed : [];
        return { synced: Number(res?.synced || 0), failed };
      } catch (err: any) {
        return { synced: 0, failed: rows.map((r) => ({ id: String(r?.id || ''), error: err?.message || String(err) })) };
      }
    }
    return { synced: 0, failed: rows.map((r) => ({ id: String(r?.id || ''), error: 'Supabase not configured' })) };
  }

  let synced = 0;
  const failed: { id: string; error: string }[] = [];
  for (let start = 0; start < rows.length; start += 50) {
    const chunk = rows.slice(start, start + 50);
    const { error } = await supabase.from(table).upsert(chunk, { onConflict });
    if (!error) {
      synced += chunk.length;
      continue;
    }
    // The batch is one statement: a column the table does not have fails all of it. Fall
    // back to the single-row path, which prunes unknown columns, so the cost of a schema
    // drift is speed rather than lost rows.
    for (const row of chunk) {
      const one = await safeUpsert(table, row, onConflict);
      if (one.success) synced += 1;
      else failed.push({ id: String(row?.id || ''), error: one.error || error.message });
    }
  }
  return { synced, failed };
}

export async function safeUpsert(table: string, payload: any, onConflict: string = 'id'): Promise<{ success: boolean; error?: string }> {
  if (!isSupabaseConfigured || !supabase) {
    if (await ensureSupabaseConfigured()) {
      try {
        const res = await callSupabaseProxy({ action: 'upsert', table, payload, onConflict });
        return res?.success ? { success: true } : { success: false, error: res?.error || 'Supabase proxy upsert failed' };
      } catch (err: any) {
        return { success: false, error: err?.message || String(err) };
      }
    }
    return { success: false, error: 'Supabase not configured' };
  }

  try {
    const currentPayload: any = {};
    Object.keys(payload || {}).forEach(k => {
      const val = payload[k];
      if (val === undefined) return;
      if (
        (k.endsWith('_at') || k === 'subscription_end_date') &&
        typeof val === 'string' &&
        val.trim() === ''
      ) {
        if (k !== 'created_at' && k !== 'updated_at') {
          currentPayload[k] = null;
        }
        return;
      }
      currentPayload[k] = val;
    });

    for (let attempt = 0; attempt < 15; attempt++) {
      const { error } = await supabase.from(table).upsert(currentPayload, { onConflict });
      if (!error) return { success: true };

      const msg = error.message || String(error);

      const colMatch =
        msg.match(/Could not find the '([^']+)' column/i) ||
        msg.match(/column "([^"]+)" of relation/i);
      if (colMatch && colMatch[1] && colMatch[1] in currentPayload) {
        delete currentPayload[colMatch[1]];
        continue;
      }

      if ((msg.includes('foreign key constraint') || msg.includes('fkey') || (error as any).code === '23503') && 'created_by' in currentPayload && currentPayload.created_by !== null) {
        currentPayload.created_by = null;
        continue;
      }

      if (
        msg.includes('profiles_username_key') ||
        msg.includes('username_key') ||
        msg.includes('idx_user_accounts_username_lower') ||
        msg.includes('idx_profiles_username_lower') ||
        (msg.includes('duplicate key') && msg.includes('username'))
      ) {
        if (table === 'user_accounts') {
          return {
            success: false,
            error: `Username "${currentPayload.username || ''}" already exists! Please choose a different username.`
          };
        }
        const { error: retryErr } = await supabase.from(table).upsert(currentPayload, { onConflict: 'username' });
        if (!retryErr) return { success: true };
      }

      if (msg.includes('schema cache') && (msg.includes('Could not find the table') || msg.includes('relation') || msg.includes('PGRST301'))) {
        return {
          success: false,
          error: `Table 'public.${table}' does not exist in Supabase yet. Please execute the SQL setup script from Admin Panel → "Fix DB / SQL Script" in your Supabase SQL Editor.`
        };
      }

      return { success: false, error: msg };
    }

    return { success: false, error: 'Max upsert retries exceeded' };
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export interface SupabaseSyncSummary {
  mode: 'firestore_and_supabase' | 'firestore_only';
  firestoreOnline: boolean;
  supabaseConfigured: boolean;
  userAccountsSynced: number;
  pruned: string[];
  adminSettingsSynced: number;
  workoutPlansSynced: number;
  activityLogsSynced: number;
  errors: string[];
}

/**
 * Explicitly verifies & syncs all app collections across Firestore and (when configured) Supabase.
 */
export async function syncAllDataToSupabase(seedData?: {
  userAccounts?: UserAccount[];
  adminSettings?: AdminSetting[];
}): Promise<SupabaseSyncSummary> {
  const hasSupabase = await ensureSupabaseConfigured(true);

  const summary: SupabaseSyncSummary = {
    mode: hasSupabase ? 'firestore_and_supabase' : 'firestore_only',
    firestoreOnline: false,
    supabaseConfigured: hasSupabase,
    userAccountsSynced: 0,
    pruned: [],
    adminSettingsSynced: 0,
    workoutPlansSynced: 0,
    activityLogsSynced: 0,
    errors: []
  };

  try {
    const fsHealth = await verifyFirestoreConnection();
    summary.firestoreOnline = fsHealth.online;
    if (!fsHealth.online) {
      summary.errors.push(`Firestore: ${fsHealth.error || fsHealth.details}`);
    }

    if (seedData?.userAccounts && seedData.userAccounts.length > 0) {
      for (const u of seedData.userAccounts) {
        if (!u?.id || !u?.username) continue;
        try {
          await saveFirestoreUserAccountDoc(u);
        } catch (err: any) {
          summary.errors.push(`Firestore user (${u.username}): ${err?.message || String(err)}`);
        }
      }
    }

    if (seedData?.adminSettings && seedData.adminSettings.length > 0) {
      for (const s of seedData.adminSettings) {
        if (!s?.id) continue;
        try {
          await saveFirestoreAdminSettingDoc(s);
        } catch (err: any) {
          summary.errors.push(`Firestore setting (${s.id}): ${err?.message || String(err)}`);
        }
      }
    }

    const [fsUsers, fsSettings, fsWorkouts, fsLogs] = await Promise.all([
      getFirestoreUserAccounts(),
      getFirestoreAdminSettings(),
      getFirestoreWorkoutPlans(),
      getFirestoreActivityLogs()
    ]);

    // The published rules let a session read only its own account document, so an
    // admin's client read of userAccounts comes back empty. Fall back to the server
    // list, which checks the admin claim, so the count and the Supabase upsert
    // reflect the real members instead of zero.
    let users = fsUsers;
    if (!users.length) {
      try {
        const res = await authFetch('/api/admin/account-list');
        const data = await res.json().catch(() => null);
        if (res.ok && data?.success && Array.isArray(data.accounts)) {
          users = data.accounts as typeof fsUsers;
        }
      } catch {
        // keep the empty list rather than failing the whole sync
      }
    }

    if (!hasSupabase) {
      summary.userAccountsSynced = users.length;
      summary.adminSettingsSynced = fsSettings.length;
      summary.workoutPlansSynced = fsWorkouts.length;
      summary.activityLogsSynced = fsLogs.length;
      return summary;
    }

    for (const u of users) {
      const res = await safeUpsert('user_accounts', mapToDb(u), 'id');
      if (res.success) {
        summary.userAccountsSynced++;
        await safeUpsert('profiles', {
          id: u.id,
          username: u.username,
          display_name: u.displayName?.trim() || u.username
        }, 'id');
      } else {
        summary.errors.push(`user_accounts (${u.id}): ${res.error}`);
      }
    }

    for (const s of fsSettings) {
      let res = await safeUpsert('admin_settings', mapToDb(s));
      if (!res.success && (res.error?.includes('admin_accounts') || s.id === 'adminAccounts')) {
        const fallbackPayload: any = {
          id: s.id,
          password: s.adminAccounts ? JSON.stringify(s.adminAccounts) : (s.password || null),
          username: s.username || null,
          visible_tabs: s.adminAccounts ? { adminAccounts: s.adminAccounts } : null
        };
        res = await safeUpsert('admin_settings', fallbackPayload);
      }
      if (res.success) summary.adminSettingsSynced++;
      else summary.errors.push(`admin_settings (${s.id}): ${res.error}`);
    }

    for (const w of fsWorkouts) {
      const res = await safeUpsert('workout_plans', mapToDb(w), 'id');
      if (res.success) summary.workoutPlansSynced++;
      else summary.errors.push(`workout_plans (${w.id}): ${res.error}`);
    }

    // The log mirror goes in batches: one request per row meant 200 sequential requests on
    // a normal sync, ~105 seconds, and the admin rate limit cutting the run short.
    const logRows = fsLogs.map((log) => mapToDb(log));
    const logResult = await safeUpsertMany('activity_logs', logRows, 'id');
    summary.activityLogsSynced += logResult.synced;
    logResult.failed.forEach((row) => {
      summary.errors.push(`activity_logs (${row.id}): ${row.error}`);
    });

    // Deleting a member, a plan or a setting removes it from Firestore only, so the
    // Supabase mirror keeps the row forever. Prune those leftovers, but only for
    // tables that mirror a Firestore collection, and only when the Firestore read
    // for that table actually succeeded and returned rows. A denied or failed read
    // leaves the list empty, and an empty list never prunes anything.
    const pruneTable = async (table: string, keepIds: string[], label: string) => {
      const keep = new Set(keepIds.filter(Boolean));
      if (keep.size === 0) {
        summary.pruned.push(`${label}: skipped, no Firestore rows read`);
        return;
      }
      let remote: any[] | null = null;
      if (isSupabaseConfigured && supabase) {
        const { data } = await supabase.from(table).select('id');
        remote = data || null;
      } else {
        const res = await supabaseSelect(table, { select: 'id' });
        remote = res.data || null;
      }
      if (!remote) {
        summary.pruned.push(`${label}: skipped, Supabase rows unreadable`);
        return;
      }
      for (const row of remote) {
        const id = String(row?.id || '');
        if (!id || keep.has(id)) continue;
        const del = await supabaseDelete(table, 'id', id);
        if (del.success) summary.pruned.push(`${label}: deleted ${id}`);
        else summary.errors.push(`${label} prune (${id}): ${del.error}`);
      }
    };

    await pruneTable('user_accounts', users.map(u => String(u.id || '')), 'user_accounts');
    await pruneTable('profiles', users.map(u => String(u.id || '')), 'profiles');
    await pruneTable('admin_settings', fsSettings.map(x => String(x.id || '')), 'admin_settings');
    await pruneTable('workout_plans', fsWorkouts.map(w => String(w.id || '')), 'workout_plans');
  } catch (err: any) {
    summary.errors.push(`Global sync error: ${err?.message || String(err)}`);
  }

  return summary;
}
