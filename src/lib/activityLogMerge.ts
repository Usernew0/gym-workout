/**
 * One activity trail out of the sources a security panel reads.
 *
 * The panel subscribes to Firestore rows, Supabase rows and the rows written on this device
 * since the last read. Those three used to be merged inside the subscription, which meant a
 * single new row had to be broadcast as if it were the whole list - and one simulated test
 * row then replaced the trail and the counts read zero. The merge is a pure function here so
 * the rule can be proven on its own, and the subscription owns the list it hands out.
 */
import type { UserActivityLog } from '../types';

export function mergeActivityLogs(
  firestoreLogs: UserActivityLog[],
  supabaseLogs: UserActivityLog[],
  freshRows: Map<string, UserActivityLog> = new Map(),
): UserActivityLog[] {
  const map = new Map<string, UserActivityLog>();
  firestoreLogs.forEach((row) => { if (row && row.id) map.set(row.id, row); });
  supabaseLogs.forEach((row) => { if (row && row.id) map.set(row.id, row); });
  // A row that exists only on this device survives a server read that has not caught up.
  freshRows.forEach((row) => { if (row && row.id) map.set(row.id, row); });
  return Array.from(map.values()).sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
  );
}
