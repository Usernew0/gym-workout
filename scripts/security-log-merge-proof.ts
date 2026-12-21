/**
 * One row must never stand in for the whole trail.
 *
 * `logActivity` broadcast the row it had just written as if it were the list, so a simulated
 * test row replaced the security panel's trail and every count read zero until a manual
 * refresh. The merge is now a pure function and the subscription owns the list it hands out.
 */
import fs from 'node:fs';
import path from 'node:path';
import { mergeActivityLogs } from '../src/lib/activityLogMerge';
import { isTestRow } from '../src/lib/activityText';
import type { UserActivityLog } from '../src/types';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};

const read = (relative: string) => fs.readFileSync(path.join(process.cwd(), relative), 'utf8');
const service = read('src/lib/supabaseService.ts');

const row = (id: string, at: string, action = 'login_success', details = ''): UserActivityLog => ({
  id,
  username: 'ebrahim',
  action,
  details,
  timestamp: at,
});

const serverRows = [
  row('log_1', '2026-12-20T10:00:00.000Z', 'login_success'),
  row('log_2', '2026-12-20T09:00:00.000Z', 'login_failed', 'Failed login (2/5). IP: 197.38.45.12'),
  row('log_3', '2026-12-19T09:00:00.000Z', 'logout'),
];

// ---------- a new row is added, never substituted ----------
const fresh = new Map([[ 'log_4', row('log_4', '2026-12-21T12:00:00.000Z', 'security_simulated_event', 'SIMULATED test event (not a real sign-in). Failed login password attempt (4/5). IP: 197.38.45.12') ]]);
const merged = mergeActivityLogs(serverRows, [], fresh);
check('the new row is in the list', merged.some((r) => r.id === 'log_4'));
check('the rows already there are still there', serverRows.every((r) => merged.some((m) => m.id === r.id)), merged.map((r) => r.id));
check('the trail did not shrink to one row', merged.length === serverRows.length + 1, merged.length);
check('the list is newest first', merged[0].id === 'log_4');

// ---------- the same row from two stores is one row ----------
const doubled = mergeActivityLogs(serverRows, [serverRows[0], serverRows[1]]);
check('a row both stores carry appears once', doubled.length === serverRows.length, doubled.length);
check('ids are unique in the result', new Set(doubled.map((r) => r.id)).size === doubled.length);
check('a row with no id is dropped rather than breaking the list', mergeActivityLogs([{ ...row('', '2026-12-20T10:00:00.000Z') } as any, ...serverRows], []).length === serverRows.length);

// ---------- a device-only row survives a server read that has not caught up ----------
const notYetPersisted = mergeActivityLogs(serverRows, [], new Map([['log_9', row('log_9', '2026-12-21T13:00:00.000Z')]]));
check('a row written on this device survives an older server read', notYetPersisted.some((r) => r.id === 'log_9'));

// ---------- a simulated row cannot corrupt the counts ----------
const simulated = merged.find((r) => r.id === 'log_4')!;
check('a simulated row is still shown as a row', Boolean(simulated));
check('but it is recognised as a test row, so it counts for nothing', isTestRow(simulated.action, simulated.details));
check('a real failed login is not mistaken for a test row', !isTestRow('login_failed', 'Failed login (2/5). IP: 197.38.45.12'));

// ---------- the subscription owns the list ----------
check('logActivity pushes a row, not a list', service.includes('activityLogRowSinks.forEach') && !service.includes('notifyActivityLogListeners([newLog])'));
// The empty emit is gone as a call; the comment above it still names it, so this looks for
// the statement rather than the string.
check('subscribing no longer emits an empty list', !/^\s*callback\(\[\]\);/m.test(service));
check('the subscription registers a sink for new rows', service.includes('activityLogRowSinks.push(sink)'));
check('the sink is removed when the subscription ends', service.includes('activityLogRowSinks.splice(sinkIdx, 1)'));
check('the merge is one function, used by the subscription', service.includes('mergeActivityLogs(firestoreLogs, supabaseLogs, freshRows)'));

if (failures.length) {
  console.error(`security-log-merge-proof: ${passed} passed, ${failures.length} failed`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log(`security-log-merge-proof: ${passed} checks passed`);
