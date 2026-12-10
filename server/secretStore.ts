/**
 * Member secrets (password hash and 2FA material) live in `public.user_secrets`,
 * which only the service role can touch. The member's own `userAccounts` document
 * used to carry them, and the member could read that document, so anyone holding a
 * member session also held their TOTP secret.
 *
 * Rollout is staged: `supabase_rls_migration.sql` creates the table, and until the
 * owner runs it every helper here reports "not available" so the server keeps using
 * the legacy Firestore fields. Nothing breaks in between, and the moment the table
 * exists the new path takes over with no deploy.
 */
import { getServerSupabaseClient } from './supabaseProxy.js';

export interface UserSecret {
  passwordHash: string;
  twoFactorEnabled: boolean;
  twoFactorSecret: string;
  backupCodes: string[];
}

export interface UserSecretPatch {
  passwordHash?: string;
  twoFactorEnabled?: boolean;
  twoFactorSecret?: string;
  backupCodes?: string[] | null;
}

const TABLE = 'user_secrets';
let tableState: 'unknown' | 'ready' | 'missing' = 'unknown';

function isMissingTable(error: any): boolean {
  const code = String(error?.code || '');
  const message = String(error?.message || '');
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    message.includes('Could not find the table') ||
    message.includes('schema cache') ||
    message.includes('does not exist')
  );
}

function client() {
  const { client: supabase, configured } = getServerSupabaseClient();
  return configured ? supabase : null;
}

/** Escapes the PostgREST LIKE wildcards so a username is compared as a literal. */
function escapeLike(value: string): string {
  return String(value || '').replace(/[\\%_]/g, (match) => `\\${match}`);
}

/**
 * True once `user_secrets` has answered a query. Probed once per instance so a
 * deployment that has not run the migration pays one failed query, not one per login.
 */
export async function secretsTableReady(): Promise<boolean> {
  if (tableState !== 'unknown') return tableState === 'ready';
  const supabase = client();
  if (!supabase) {
    tableState = 'missing';
    return false;
  }
  const { error } = await supabase.from(TABLE).select('user_id').limit(1);
  if (!error) {
    tableState = 'ready';
    return true;
  }
  if (isMissingTable(error)) {
    tableState = 'missing';
    return false;
  }
  // A transient error must not be cached as "missing", or secrets would stay on the
  // legacy path for the life of the instance.
  return false;
}

function toSecret(row: any): UserSecret {
  const codes = row?.two_factor_backup_codes;
  return {
    passwordHash: String(row?.password_hash || ''),
    twoFactorEnabled: row?.two_factor_enabled === true,
    twoFactorSecret: String(row?.two_factor_secret || ''),
    backupCodes: Array.isArray(codes) ? codes.map((c: any) => String(c)) : [],
  };
}

/** The stored secret for one account, or null when the table is not in use / has no row. */
export async function loadUserSecret(
  accountId: string,
  username?: string
): Promise<UserSecret | null> {
  if (!(await secretsTableReady())) return null;
  const supabase = client();
  if (!supabase) return null;

  const id = String(accountId || '').trim();
  if (id) {
    const { data, error } = await supabase.from(TABLE).select('*').eq('user_id', id).limit(1);
    if (error && !isMissingTable(error)) return null;
    if (Array.isArray(data) && data.length) return toSecret(data[0]);
  }

  const name = String(username || '').trim();
  if (name) {
    const { data, error } = await supabase
      .from(TABLE)
      .select('*')
      .ilike('username', escapeLike(name))
      .limit(1);
    if (error && !isMissingTable(error)) return null;
    if (Array.isArray(data) && data.length) return toSecret(data[0]);
  }
  return null;
}

/** Writes (or creates) one account's secret row. False when the table is not in use. */
export async function saveUserSecret(
  accountId: string,
  username: string,
  patch: UserSecretPatch
): Promise<boolean> {
  if (!(await secretsTableReady())) return false;
  const supabase = client();
  if (!supabase || !accountId) return false;

  const row: Record<string, any> = {
    user_id: String(accountId),
    username: String(username || '').trim() || null,
    updated_at: new Date().toISOString(),
  };
  if (patch.passwordHash !== undefined) row.password_hash = patch.passwordHash;
  if (patch.twoFactorEnabled !== undefined) row.two_factor_enabled = patch.twoFactorEnabled;
  if (patch.twoFactorSecret !== undefined) row.two_factor_secret = patch.twoFactorSecret;
  if (patch.backupCodes !== undefined) row.two_factor_backup_codes = patch.backupCodes;

  const { error } = await supabase.from(TABLE).upsert(row, { onConflict: 'user_id' });
  if (error) {
    if (isMissingTable(error)) tableState = 'missing';
    // eslint-disable-next-line no-console
    console.error('[user-secrets] write failed', error.message);
    return false;
  }
  return true;
}
