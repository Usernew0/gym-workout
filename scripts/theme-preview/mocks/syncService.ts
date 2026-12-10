// @ts-nocheck
import { previewAccounts, previewSettings } from './data';
// syncService re-exports the two service surfaces in the real module; mirror that.
export * from './firebaseService';
export * from './supabaseService';
export * from '../../../src/lib/storageService';
export function subscribeToUserAccounts(cb: any) { cb(previewAccounts); return () => {}; }
export function subscribeToAdminSettings(cb: any) { cb(previewSettings); return () => {}; }
// The preview renders member screens, and production answers a member's write to
// adminSettings with "Forbidden": that collection is admin-only on the server. Mirror
// that here so the preview cannot pass a save the real app would fail.
export async function saveUserAccountDoc(u: any) {
  const w = globalThis as any;
  w.__accountSaves = w.__accountSaves || [];
  if (w.__failAccountSave) throw new Error('account save failed (proof scenario)');
  w.__accountSaves.push(u);
  return u;
}
export async function saveAdminSettingDoc(_s: any) { throw new Error('Forbidden'); }
export async function logActivity() { return undefined; }
export async function getFirestoreUserAccounts() { return previewAccounts; }
export async function getFirestoreActivityLogs() { return []; }
export async function cascadeUsernameRename() { return undefined; }
export async function syncAllDataToSupabase() { return { errors: [] }; }
export async function migrateLegacyData() { return { errors: [] }; }

/* Auto-added stubs so the preview bundle resolves every import. */
export const checkDatabaseStatuses = (..._a: any[]) => undefined;
export const useDatabaseStatus = (..._a: any[]) => undefined;
export const useSupabaseTableDiagnostics = (..._a: any[]) => undefined;
export const migrateAndDeduplicateFirestoreToSupabase = (..._a: any[]) => undefined;
export const syncSingleTableFirestoreToSupabase = (..._a: any[]) => undefined;
export const syncSingleTableSupabaseToFirestore = (..._a: any[]) => undefined;
export const syncAllTablesFirestoreToSupabase = (..._a: any[]) => undefined;
export const syncAllTablesSupabaseToFirestore = (..._a: any[]) => undefined;
export const SYNC_TABLES_LIST = (..._a: any[]) => undefined;
