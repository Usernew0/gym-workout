import type { AdminAccount, AdminSetting } from '../types';

/**
 * Saving the admin portal credentials.
 *
 * The list lives in the `adminAccounts` document, and its first account is also written to the
 * legacy `credentials` document that older code still reads. A save that did not happen must not
 * be reported as a save, so this returns a result instead of throwing: the panel shows success
 * only when `ok` is true, and says so when the Supabase mirror did not take the row.
 */
export interface AdminCredentialSaveDeps {
  /** Writes one adminSettings document. Throws when Firestore did not take it. */
  saveSetting: (setting: AdminSetting) => Promise<AdminSettingSaveOutcome | void>;
  /** Writes the activity log line. Never throws in practice; a failure here is not a save failure. */
  logActivity: (username: string, action: string, details: string) => Promise<void>;
  /** The signed-in admin, for the activity log. */
  currentAdmin: string;
}

/** What a settings write reports back about the Supabase mirror. */
export interface AdminSettingSaveOutcome {
  supabaseMirrorError?: string | null;
}

export interface AdminCredentialSaveResult {
  /** True when the credential list itself was written, so the panel may show it as saved. */
  ok: boolean;
  /** Set when ok is false: the list was not written, so nothing changed. */
  error?: string;
  /** Set when ok is true: the list was written but the legacy `credentials` document was not. */
  legacyError?: string;
  /** Set when ok is true: Firestore took a document but the Supabase mirror did not. */
  mirrorError?: string | null;
}

function mirrorOf(result: AdminSettingSaveOutcome | void): string | null {
  if (!result || typeof result !== 'object') return null;
  return result.supabaseMirrorError ? String(result.supabaseMirrorError) : null;
}

export async function saveAdminAccountsList(
  updatedList: AdminAccount[],
  logMsg: string,
  deps: AdminCredentialSaveDeps
): Promise<AdminCredentialSaveResult> {
  let mirrorError: string | null = null;
  let legacyError: string | undefined;

  // The list is the credential set. If it did not land, nothing changed and the caller says so.
  try {
    const listSave = await deps.saveSetting({
      id: 'adminAccounts',
      adminAccounts: updatedList
    });
    mirrorError = mirrorOf(listSave);
  } catch (err: any) {
    return { ok: false, error: String(err?.message || err) };
  }

  // The legacy document follows the list. A failure here is reported as a partial save: the
  // admin must be told that the accounts saved and the older document did not, not that the
  // whole save failed.
  if (updatedList.length > 0) {
    try {
      const legacySave = await deps.saveSetting({
        id: 'credentials',
        username: updatedList[0].username,
        password: updatedList[0].password
      });
      mirrorError = mirrorOf(legacySave) || mirrorError;
    } catch (err: any) {
      legacyError = String(err?.message || err);
    }
  }

  // The documents are written at this point, so a failed audit line must not be reported as a
  // failed save.
  try {
    await deps.logActivity(deps.currentAdmin, 'admin_credentials_updated', logMsg);
  } catch (err) {
    console.warn('admin credentials saved, activity log failed:', err);
  }

  return { ok: true, legacyError, mirrorError };
}
