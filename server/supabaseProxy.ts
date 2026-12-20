import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type { AuthClaims } from './security.js';

export const ALLOWED_SUPABASE_TABLES = new Set([
  'user_accounts',
  'profiles',
  'activity_logs',
  'admin_settings',
  'workout_plans',
]);

let cachedClient: SupabaseClient | null = null;
let cachedSignature = '';

function resolveServerSupabaseEnv(): {
  url: string;
  key: string;
  keySource: string;
  configured: boolean;
} {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    ''
  ).trim();

  let key = '';
  let keySource = 'none';
  if (process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    key = process.env.SUPABASE_SERVICE_ROLE_KEY.trim();
    keySource = 'SUPABASE_SERVICE_ROLE_KEY';
  } else if (process.env.SUPABASE_SECRET_KEY?.trim()) {
    key = process.env.SUPABASE_SECRET_KEY.trim();
    keySource = 'SUPABASE_SECRET_KEY';
  } else if (process.env.SUPABASE_ANON_KEY?.trim()) {
    key = process.env.SUPABASE_ANON_KEY.trim();
    keySource = 'SUPABASE_ANON_KEY';
  } else if (process.env.SUPABASE_PUBLISHABLE_KEY?.trim()) {
    key = process.env.SUPABASE_PUBLISHABLE_KEY.trim();
    keySource = 'SUPABASE_PUBLISHABLE_KEY';
  } else if (process.env.SUPABASE_KEY?.trim()) {
    key = process.env.SUPABASE_KEY.trim();
    keySource = 'SUPABASE_KEY';
  } else if (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()) {
    key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY.trim();
    keySource = 'NEXT_PUBLIC_SUPABASE_ANON_KEY';
  } else if (process.env.VITE_SUPABASE_ANON_KEY?.trim()) {
    key = process.env.VITE_SUPABASE_ANON_KEY.trim();
    keySource = 'VITE_SUPABASE_ANON_KEY';
  }

  const configured = Boolean(
    url &&
      key &&
      (url.startsWith('https://') || url.startsWith('http://')) &&
      !url.includes('YOUR_SUPABASE_URL')
  );

  return { url, key, keySource, configured };
}

export function getServerSupabaseClient(): {
  client: SupabaseClient | null;
  configured: boolean;
  keySource: string;
  hasUrl: boolean;
  hasKey: boolean;
} {
  const { url, key, keySource, configured } = resolveServerSupabaseEnv();
  if (!configured) {
    return {
      client: null,
      configured: false,
      keySource,
      hasUrl: Boolean(url),
      hasKey: Boolean(key),
    };
  }

  const sig = `${url}|${key.slice(0, 12)}|${key.length}`;
  if (!cachedClient || cachedSignature !== sig) {
    cachedClient = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    cachedSignature = sig;
  }

  return {
    client: cachedClient,
    configured: true,
    keySource,
    hasUrl: true,
    hasKey: true,
  };
}

function assertAllowedTable(table: unknown): string {
  const t = String(table || '').trim();
  if (!ALLOWED_SUPABASE_TABLES.has(t)) {
    throw new Error(`Unauthorized or unknown Supabase table: "${t}"`);
  }
  return t;
}

async function serverSafeUpsert(
  client: SupabaseClient,
  table: string,
  payload: Record<string, any>,
  onConflict = 'id'
): Promise<{ success: boolean; error?: string }> {
  const currentPayload: Record<string, any> = {};
  Object.keys(payload || {}).forEach((k) => {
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
    const { error } = await client.from(table).upsert(currentPayload, { onConflict });
    if (!error) return { success: true };

    const msg = error.message || String(error);

    const colMatch =
      msg.match(/Could not find the '([^']+)' column/i) ||
      msg.match(/column "([^"]+)" of relation/i);
    if (colMatch && colMatch[1] && colMatch[1] in currentPayload) {
      delete currentPayload[colMatch[1]];
      continue;
    }

    if (
      (msg.includes('foreign key constraint') ||
        msg.includes('fkey') ||
        (error as any).code === '23503') &&
      'created_by' in currentPayload &&
      currentPayload.created_by !== null
    ) {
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
          error: `Username "${currentPayload.username || ''}" already exists! Please choose a different username.`,
        };
      }
      const { error: retryErr } = await client
        .from(table)
        .upsert(currentPayload, { onConflict: 'username' });
      if (!retryErr) return { success: true };
    }

    if (
      msg.includes('schema cache') &&
      (msg.includes('Could not find the table') ||
        msg.includes('relation') ||
        msg.includes('PGRST301'))
    ) {
      return {
        success: false,
        error: `Table 'public.${table}' does not exist in Supabase yet. Execute Admin Panel → "Fix DB / SQL Script" in Supabase SQL Editor.`,
      };
    }

    return { success: false, error: msg };
  }

  return { success: false, error: 'Max upsert retries exceeded' };
}

const SECRET_COLUMNS = ['password', 'two_factor_secret', 'two_factor_backup_codes'];

/**
 * PostgREST's `ilike` treats % and _ as wildcards. Usernames are user-controlled, so a
 * member named `%` would match every row. This turns a pattern into a literal, which
 * makes the filter a case-insensitive equality test (the lower(username) indexes the
 * schema already has).
 */
export function escapeLikePattern(value: unknown): string {
  return String(value ?? '').replace(/[\\%_]/g, (match) => `\\${match}`);
}

/** Removes the secret columns from a row on its way into user_accounts. */
function withoutSecrets(payload: Record<string, any>): Record<string, any> {
  const copy: Record<string, any> = { ...payload };
  for (const column of SECRET_COLUMNS) delete copy[column];
  return copy;
}
const SAFE_IDENT = /^[A-Za-z0-9_]+$/;
const SAFE_SELECT = /^[A-Za-z0-9_,\s*]+$/;
const MAX_ROWS = 5000;

/**
 * Column that says who a row belongs to. A signed-in member may only write and
 * delete rows that carry their own username here; admins are exempt.
 * `user_accounts` is handled separately because it also carries `role`.
 */
const OWNER_COLUMN: Record<string, string> = {
  profiles: 'username',
  workout_plans: 'owner_username',
  activity_logs: 'username',
};

function stripSecrets(rows: any[]): any[] {
  return rows.map((r) => {
    const copy = { ...r };
    for (const c of SECRET_COLUMNS) delete copy[c];
    return copy;
  });
}

/**
 * `claims` comes from the shared auth guard (Express and Vercel both pass it).
 *  - no claims: only the minimal `status` answer
 *  - any signed-in user: normal tables, but never other people's accounts or admin settings
 *  - admin: everything
 */
export async function handleSupabaseProxyAction(
  body: any,
  claims: AuthClaims | null = null
): Promise<{ status: number; json: any }> {
  const action = String(body?.action || 'status').trim();
  const isAdmin = claims?.role === 'admin';
  const { client, configured, keySource, hasUrl, hasKey } = getServerSupabaseClient();
  // Internal error text (table/column names, constraints) only goes to admins.
  const errText = (msg: string) => (isAdmin || /already exists/i.test(msg) ? msg : 'Request failed');

  if (action !== 'status' && !claims) {
    return { status: 401, json: { success: false, error: 'Unauthorized' } };
  }

  if (action === 'status') {
    if (!configured || !client) {
      return {
        status: 200,
        json: {
          online: false,
          configured: false,
          latencyMs: 0,
          hasUrl,
          hasKey,
          details: !hasUrl && !hasKey
            ? 'Server env SUPABASE_URL & key not set (Firestore active)'
            : !hasUrl
            ? 'Missing SUPABASE_URL on server'
            : 'Missing SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY on server',
        },
      };
    }

    const start = Date.now();
    try {
      const { error } = await client.from('admin_settings').select('id').limit(1);
      const latencyMs = Date.now() - start;

      if (
        error &&
        (error.message?.includes('FetchError') ||
          error.message?.includes('Failed to fetch') ||
          error.message?.includes('network'))
      ) {
        return {
          status: 200,
          json: {
            online: false,
            configured: true,
            latencyMs,
            ...(isAdmin ? { keySource, error: error.message } : {}),
            details: 'Network Unreachable',
          },
        };
      }

      return {
        status: 200,
        json: {
          online: true,
          configured: true,
          latencyMs,
          ...(isAdmin ? { keySource } : {}),
          details: `Connected (${latencyMs}ms via private server env)`,
        },
      };
    } catch (err: any) {
      const latencyMs = Date.now() - start;
      return {
        status: 200,
        json: {
          online: false,
          configured: true,
          latencyMs,
          ...(isAdmin ? { keySource, error: err?.message || String(err) } : {}),
          details: 'Connection Failed',
        },
      };
    }
  }

  if (action === 'check_tables') {
    if (!isAdmin) return { status: 403, json: { success: false, error: 'Forbidden' } };
    const criticalTables = [
      { tableName: 'user_accounts', displayName: 'User Accounts' },
      { tableName: 'profiles', displayName: 'User Profiles' },
      { tableName: 'activity_logs', displayName: 'Activity Logs' },
      { tableName: 'admin_settings', displayName: 'Admin Settings' },
      { tableName: 'workout_plans', displayName: 'Workout Plans' },
    ];

    if (!configured || !client) {
      return {
        status: 200,
        json: {
          configured: false,
          tables: criticalTables.map((t) => ({
            tableName: t.tableName,
            displayName: t.displayName,
            status: 'unconfigured',
            message: 'Server env SUPABASE_URL / key not configured (using Firestore)',
          })),
          allCriticalTablesExist: false,
          checkedAt: new Date().toLocaleTimeString(),
        },
      };
    }

    const tables = await Promise.all(
      criticalTables.map(async ({ tableName, displayName }) => {
        try {
          const { error } = await client.from(tableName).select('id').limit(1);
          if (!error) {
            return {
              tableName,
              displayName,
              status: 'active',
              message: 'Table active & synchronized',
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
              status: 'missing',
              message: `Table missing in schema (public.${tableName})`,
            };
          }
          return { tableName, displayName, status: 'error', message: msg };
        } catch (err: any) {
          return {
            tableName,
            displayName,
            status: 'error',
            message: err?.message || String(err),
          };
        }
      })
    );

    return {
      status: 200,
      json: {
        configured: true,
        tables,
        allCriticalTablesExist: tables.every((t) => t.status === 'active'),
        checkedAt: new Date().toLocaleTimeString(),
      },
    };
  }

  if (!configured || !client) {
    return {
      status: 200,
      json: {
        success: false,
        configured: false,
        error: 'Supabase server environment variables are not configured.',
      },
    };
  }

  try {
    const table = assertAllowedTable(body?.table);
    const ownName = String(claims?.u || '').trim().toLowerCase();

    if (action === 'select') {
      if (!isAdmin && table === 'admin_settings') {
        return { status: 200, json: { success: true, configured: true, data: [] } };
      }
      // The audit trail is admin-only: it holds every member's activity.
      if (!isAdmin && table === 'activity_logs') {
        return { status: 200, json: { success: true, configured: true, data: [] } };
      }
      const requested = typeof body?.select === 'string' && SAFE_SELECT.test(body.select) ? body.select : '*';
      let query: any = client.from(table).select(requested);
      if (!isAdmin && table === 'user_accounts') {
        query = query.ilike('username', escapeLikePattern(claims?.u));
      }
      // Every other member-readable table is scoped to the caller's own rows.
      // Without this a signed-in member could read the whole table with one call.
      const ownerColumnForRead = OWNER_COLUMN[table];
      if (!isAdmin && ownerColumnForRead) {
        query = query.ilike(ownerColumnForRead, escapeLikePattern(claims?.u));
      }
      if (body?.orderBy && SAFE_IDENT.test(String(body.orderBy))) {
        query = query.order(String(body.orderBy), { ascending: Boolean(body?.ascending) });
      }
      const wanted = typeof body?.limit === 'number' && body.limit > 0 ? body.limit : MAX_ROWS;
      query = query.limit(Math.min(wanted, MAX_ROWS));
      const { data, error } = await query;
      if (error) {
        return { status: 200, json: { success: false, configured: true, error: errText(error.message) } };
      }
      const rows: any[] = (data as any[]) || [];
      // Password hashes and 2FA material never travel to a browser, admin or not: the
      // panel reads accounts through /api/seo?action=account-list, which strips the same
      // columns, so nothing in the UI needs them here.
      return { status: 200, json: { success: true, configured: true, data: stripSecrets(rows) } };
    }

    if (action === 'upsert' || action === 'insert' || action === 'upsert_many') {
      const payload: Record<string, any> = { ...(body?.payload || {}) };
      if (!isAdmin) {
        if (table === 'admin_settings') return { status: 403, json: { success: false, error: 'Forbidden' } };
        // The audit trail is written by the server now (api/seo activity-log-create),
        // so a member cannot forge an entry through the proxy either.
        if (table === 'activity_logs') {
          return { status: 403, json: { success: false, error: 'Forbidden' } };
        }
        if (table === 'user_accounts') {
          if (String(payload.username || '').trim().toLowerCase() !== ownName) {
            return { status: 403, json: { success: false, error: 'Forbidden' } };
          }
          delete payload.role; // users cannot promote themselves
          for (const column of SECRET_COLUMNS) delete payload[column];
        } else {
          // Members may only write rows they own. Without this a signed-in user
          // could overwrite another member's plan or profile by id.
          const ownerColumn = OWNER_COLUMN[table];
          if (ownerColumn) {
            const declared = String(payload[ownerColumn] ?? '').trim();
            if (declared && declared.toLowerCase() !== ownName) {
              return { status: 403, json: { success: false, error: 'Forbidden' } };
            }
            payload[ownerColumn] = declared || String(claims?.u || '');
          } else {
            // No ownership column means the server cannot tell whose row this is.
            return { status: 403, json: { success: false, error: 'Forbidden' } };
          }
        }
      }
      if (table === 'user_accounts') {
        // Password and 2FA material live in public.user_secrets now. Writing them into
        // the mirrored row would only spread copies around.
        for (const column of SECRET_COLUMNS) delete payload[column];
      }

      // Before an upsert can overwrite a row, the row has to belong to the caller.
      // Checking the payload alone let a member overwrite another member's plan by id.
      if (!isAdmin && (action === 'upsert' || action === 'insert')) {
        const ownerColumn = OWNER_COLUMN[table];
        const rowId = String(payload.id ?? '').trim();
        if (ownerColumn && rowId) {
          const { data: existing, error: existingError } = await client
            .from(table)
            .select(ownerColumn)
            .eq('id', rowId)
            .limit(1);
          if (existingError) {
            return { status: 200, json: { success: false, configured: true, error: errText(existingError.message) } };
          }
          const currentOwner = String((existing as any[])?.[0]?.[ownerColumn] ?? '').trim();
          if (currentOwner && currentOwner.toLowerCase() !== ownName) {
            return { status: 403, json: { success: false, error: 'Forbidden' } };
          }
        }
      }

      /**
       * Many rows in one request.
       *
       * The log mirror used to be one request per row: 200 rows meant 200 sequential
       * round trips, ~105 seconds, and a rate limit that fired part-way through. The rows
       * are written in chunks; a chunk that fails is retried row by row through the same
       * path as a single upsert, so a column problem costs speed, not data, and the ids
       * that failed are named in the answer.
       */
      if (action === 'upsert_many') {
        // A batch is an admin operation: the sync mirror is the only caller, and a member
        // must not be able to write rows this way that the single-row guard would refuse.
        if (!isAdmin) return { status: 403, json: { success: false, error: 'Forbidden' } };
        const rows: any[] = Array.isArray(body?.payloads) ? body.payloads : [];
        if (!rows.length) return { status: 200, json: { success: true, configured: true, synced: 0, failed: [] } };
        const conflict =
          typeof body?.onConflict === 'string' && SAFE_IDENT.test(body.onConflict) ? body.onConflict : 'id';
        let synced = 0;
        const failed: { id: string; error: string }[] = [];
        for (let start = 0; start < rows.length; start += 50) {
          const chunk = rows.slice(start, start + 50);
          const { error } = await client.from(table).upsert(chunk, { onConflict: conflict });
          if (!error) {
            synced += chunk.length;
            continue;
          }
          for (const row of chunk) {
            const one = await serverSafeUpsert(client, table, row, conflict);
            if (one?.success === false) {
              failed.push({ id: String(row?.id ?? ''), error: errText(one.error || error.message) });
            } else {
              synced += 1;
            }
          }
        }
        return {
          status: 200,
          json: { success: failed.length === 0, configured: true, synced, failed },
        };
      }

      if (action === 'upsert') {
        const res = await serverSafeUpsert(
          client,
          table,
          payload,
          typeof body?.onConflict === 'string' && SAFE_IDENT.test(body.onConflict) ? body.onConflict : 'id'
        );
        return {
          status: 200,
          json: { ...res, ...(res.error ? { error: errText(res.error) } : {}), configured: true },
        };
      }
      const { error } = await client.from(table).insert(payload);
      if (error) {
        return { status: 200, json: { success: false, configured: true, error: errText(error.message) } };
      }
      return { status: 200, json: { success: true, configured: true } };
    }

    if (action === 'delete') {
      if (!isAdmin && (table === 'admin_settings' || table === 'user_accounts')) {
        return { status: 403, json: { success: false, error: 'Forbidden' } };
      }
      const col = typeof body?.column === 'string' && body.column.trim() ? body.column.trim() : 'id';
      if (!SAFE_IDENT.test(col)) {
        return { status: 400, json: { success: false, configured: true, error: 'Invalid column' } };
      }
      const val = body?.value;
      if (val === undefined || val === null || val === '') {
        return { status: 400, json: { success: false, configured: true, error: 'Delete value is required' } };
      }
      let deleteQuery: any = (client.from(table) as any).delete().eq(col, String(val));
      const ownerColumn = OWNER_COLUMN[table];
      if (!isAdmin && ownerColumn) {
        // A member can only delete their own rows, never another member's.
        deleteQuery = deleteQuery.ilike(ownerColumn, escapeLikePattern(claims?.u));
      }
      const { error } = await deleteQuery;
      if (error) {
        return { status: 200, json: { success: false, configured: true, error: errText(error.message) } };
      }
      return { status: 200, json: { success: true, configured: true } };
    }

    return { status: 400, json: { success: false, error: 'Unsupported action' } };
  } catch (err: any) {
    return { status: 400, json: { success: false, error: errText(err?.message || String(err)) } };
  }
}
