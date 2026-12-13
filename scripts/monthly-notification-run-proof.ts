/**
 * Proof run for the scheduled monthly summary: who it picks, what it sends, and what it does when
 * the package surface says no.
 *
 *   npx tsx scripts/monthly-notification-run-proof.ts
 *
 * The send path, the member list and the package surface are injected, so both states of the switch
 * are exercised here without a server. The emulator run in scripts/monthly-notification-emulator.ts
 * covers the same function against real Firestore documents.
 */
import { combineMemberScan, permissionFromGate, runMonthlyNotifications, type MonthlyMember } from '../server/monthlyNotification';
import { scanDays } from '../src/lib/streak';
import type { ExerciseLogEntry } from '../src/types';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) { passed += 1; return; }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};
const eq = (label: string, actual: unknown, expected: unknown) =>
  check(label, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });

const CAIRO = 120;
const setAt = (local: string): ExerciseLogEntry['setEntries'] => ([{
  setNumber: 1, weight: '80', reps: '8', unit: 'kg',
  performedAt: new Date(`${local}+02:00`).toISOString(), performedOffsetMinutes: CAIRO,
}]);
const workedScan = scanDays({ w1: { e1: { setEntries: [...setAt('2026-11-03T18:00:00'), ...setAt('2026-11-05T18:00:00')] } } }, CAIRO);
const emptyScan = scanDays({}, CAIRO);

const member = (id: string, over: Partial<MonthlyMember> = {}): MonthlyMember => ({
  id, chatId: `chat-${id}`, todayISO: '2026-12-01', scan: workedScan, lang: 'en', ...over,
});

const sentTo: { chatId: string; text: string; kind: string }[] = [];
const deps = (members: MonthlyMember[], allowed: (m: MonthlyMember) => boolean, sendOk = true) => ({
  listMembers: async () => members,
  permission: async (m: MonthlyMember) => (allowed(m) ? { allowed: true } : { allowed: false, reason: 'notification_not_in_package' }),
  send: async (input: { chatId: string; text: string; kind: 'monthly' }) => {
    sentTo.push(input);
    return sendOk ? { ok: true } : { ok: false, error: 'telegram-rejected' };
  },
});

// ---- the switch off: nobody is sent anything, and each refusal is reported with its reason
sentTo.length = 0;
const allOff = await runMonthlyNotifications(deps([member('a'), member('b')], () => false));
eq('with the surface saying no, nothing is sent', sentTo.length, 0);
eq('and both members are reported refused with the surface\'s reason', allOff.refused.map((row) => row.reason), ['notification_not_in_package', 'notification_not_in_package']);
eq('nothing is counted as sent', allOff.sent, 0);

// ---- the switch on: the due member with work gets one message, through the same send path
sentTo.length = 0;
const onForA = await runMonthlyNotifications(deps([member('a'), member('b')], (m) => m.id === 'a'));
eq('only the member whose package allows it is sent', sentTo.length, 1);
eq('and it goes to that member\'s own chat', sentTo[0]?.chatId, 'chat-a');
eq('through the monthly kind on the existing send path', sentTo[0]?.kind, 'monthly');
check('the message names the month and carries its numbers',
  (sentTo[0]?.text || '').includes('2026-11') && (sentTo[0]?.text || '').includes('2 days trained'), sentTo[0]?.text);
eq('the run reports one sent and one refused', [onForA.sent, onForA.refused.map((row) => row.id)], [1, ['b']]);

// ---- a member with nothing to report is skipped, not refused
sentTo.length = 0;
const quiet = await runMonthlyNotifications(deps([member('a', { scan: emptyScan })], () => true));
eq('a member with an empty month is skipped, not refused', [sentTo.length, quiet.skipped.map((row) => row.reason), quiet.refused.length], [0, ['nothing-to-report'], 0]);

// ---- a member who is not on their due day is skipped
sentTo.length = 0;
const early = await runMonthlyNotifications(deps([member('a', { todayISO: '2026-12-02' })], () => true));
eq('a member whose due day is not today is skipped', [sentTo.length, early.skipped.map((row) => row.reason)], [0, ['not-due']]);

// ---- one member's failure does not stop the run
sentTo.length = 0;
const partial = await runMonthlyNotifications({
  listMembers: async () => [member('a'), member('b'), member('c', { chatId: undefined })],
  permission: async () => ({ allowed: true }),
  send: async (input: { chatId: string; text: string; kind: 'monthly' }) => {
    sentTo.push(input);
    if (input.chatId === 'chat-a') throw new Error('network down');
    return { ok: true };
  },
});
eq('the members after a failure are still sent', sentTo.map((row) => row.chatId), ['chat-a', 'chat-b']);
eq('the failure is reported, and a member with no chat is reported separately',
  [partial.sent, partial.failed.map((row) => [row.id, row.reason])], [1, [['a', 'network down'], ['c', 'no-chat']]]);

// ---- the caller can watch what was composed without parsing the text
const composed: string[] = [];
await runMonthlyNotifications({
  ...deps([member('a')], () => true),
  onCompose: (_m, message) => { composed.push(`${message.month}:${message.numbers.trainedDays}`); },
});
eq('the composed message is handed to the caller with its numbers', composed, ['2026-11:2']);

// ---- a send that answers not ok is a failure, not a sent
sentTo.length = 0;
const refusedBySend = await runMonthlyNotifications(deps([member('a')], () => true, false));
eq('a send path that refuses is reported as failed, and not counted as sent',
  [refusedBySend.sent, refusedBySend.failed.map((row) => row.reason)], [0, ['telegram-rejected']]);

// ---- the resolver handed to the caller asks the package surface, and guesses nothing
const asked: string[] = [];
const gate = permissionFromGate(async (username, kind) => {
  asked.push(`${username}:${kind}`);
  return { allowed: username === 'sam' };
});
eq('the gate is asked about the member\'s own username and the monthly kind', await gate(member('a', { username: 'sam' })), { allowed: true });
eq('and what it asked is the monthly kind', asked, ['sam:monthly']);
eq('a member with no username is refused rather than guessed', await gate(member('b')), { allowed: false, reason: 'notification_not_in_package' });
eq('a package that does not include it is refused with the same reason',
  await gate(member('c', { username: 'other' })), { allowed: false, reason: 'notification_not_in_package' });

// ---- the month as the member lived it: plan work and free sessions, counted once each
const planSet = (local: string) => ({
  setNumber: 1, weight: '100', reps: '5', unit: 'kg' as const,
  performedAt: new Date(`${local}+02:00`).toISOString(), performedOffsetMinutes: CAIRO,
});
const freeSession = (date: string, id: string): any => ({
  id, date,
  exercises: [{ id: 'e1', name: 'Barbell Bench Press', catalogueId: 'ex.barbell-bench-press',
    sets: [{ setNumber: 1, weight: '80', reps: '8', unit: 'kg' as const }] }],
});

const planOnlyScan = combineMemberScan({
  plans: [{ id: 'p1', exerciseLogs: { w1: { e1: { setEntries: [planSet('2026-11-03T18:00:00'), planSet('2026-11-03T18:10:00')] } } } }],
  offsetMinutes: CAIRO,
});
eq('plan work alone counts the day and its sets', planOnlyScan.days.map((day) => [day.date, day.sets]), [['2026-11-03', 2]]);

const bothScan = combineMemberScan({
  plans: [{ id: 'p1', exerciseLogs: { w1: { e1: { setEntries: [planSet('2026-11-03T18:00:00'), planSet('2026-11-03T18:10:00')] } } } }],
  freeSessions: [freeSession('2026-11-05', 'f1')],
  offsetMinutes: CAIRO,
});
eq('a free session adds its own day to the plan\'s', bothScan.days.map((day) => [day.date, day.sets]).sort(), [['2026-11-03', 2], ['2026-11-05', 1]]);

const sameDay = combineMemberScan({
  plans: [{ id: 'p1', exerciseLogs: { w1: { e1: { setEntries: [planSet('2026-11-03T18:00:00')] } } } }],
  freeSessions: [freeSession('2026-11-03', 'f1')],
  offsetMinutes: CAIRO,
});
eq('a free session on a plan day joins that day instead of making a second one',
  sameDay.days.map((day) => [day.date, day.sets]), [['2026-11-03', 2]]);

const twoPlans = combineMemberScan({
  plans: [
    { id: 'p1', exerciseLogs: { w1: { e1: { setEntries: [planSet('2026-11-03T18:00:00')] } } } },
    { id: 'p2', exerciseLogs: { w1: { e2: { setEntries: [planSet('2026-11-03T19:00:00')] } } } },
  ],
  offsetMinutes: CAIRO,
});
eq('two plans that both use week one do not overwrite each other',
  twoPlans.days.map((day) => [day.date, day.sets]), [['2026-11-03', 2]]);

const nothing = combineMemberScan({ plans: [], offsetMinutes: CAIRO });
eq('a member with no plans and no sessions has no days', nothing.days, []);

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
