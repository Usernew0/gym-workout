/**
 * The scheduled monthly summary against real Firestore documents.
 *
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npx tsx scripts/monthly-notification-emulator.ts
 *
 * It reads members and their saved work from the emulator, runs the same runMonthlyNotifications the
 * deployment calls, and sends through a recorder instead of Telegram, so the proof is about who was
 * picked and what the message said. Without FIRESTORE_EMULATOR_HOST it skips and says so, rather
 * than passing on nothing.
 */
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { runMonthlyNotifications, type MonthlyMember } from '../server/monthlyNotification';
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

const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!host) {
  console.log('skipped: FIRESTORE_EMULATOR_HOST is not set, so no emulator run happened.');
  process.exit(0);
}

const app = getApps().length ? getApps()[0] : initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-gym' });
const db = getFirestore(app);

const CAIRO = 120;
const setAt = (local: string): ExerciseLogEntry['setEntries'] => ([{
  setNumber: 1, weight: '80', reps: '8', unit: 'kg',
  performedAt: new Date(`${local}+02:00`).toISOString(), performedOffsetMinutes: CAIRO,
}]);

// Two members with the same work and different packages: the surface, not the data, decides. The
// third has work in a different month, so the month boundary is what leaves it out rather than an
// empty account.
const members = [
  { id: 'emu-allowed', username: 'emu-allowed', chatId: 'chat-allowed', package: { notifications: { monthly: true } }, day: '2026-11-03' },
  { id: 'emu-refused', username: 'emu-refused', chatId: 'chat-refused', package: { notifications: { monthly: false } }, day: '2026-11-03' },
  { id: 'emu-quiet', username: 'emu-quiet', chatId: 'chat-quiet', package: { notifications: { monthly: true } }, day: '2026-10-06' },
];
for (const member of members) {
  await db.collection('users').doc(member.id).set({ username: member.username, telegramChatId: member.chatId, package: member.package });
  await db.collection('freeSessions').doc(`${member.id}-s1`).set({
    ownerUid: member.id, ownerUsername: member.username, date: member.day,
    exercises: [{ id: 'e1', name: 'Barbell Bench Press', catalogueId: 'ex.barbell-bench-press', sets: setAt(`${member.day}T18:00:00`) }],
  });
}

const readMembers = async (): Promise<MonthlyMember[]> => {
  const snapshot = await db.collection('users').where('telegramChatId', '!=', '').get();
  const out: MonthlyMember[] = [];
  for (const doc of snapshot.docs) {
    const data = doc.data();
    const sessions = await db.collection('freeSessions').where('ownerUid', '==', doc.id).get();
    const logs: Record<string, Record<string, ExerciseLogEntry>> = {};
    sessions.docs.forEach((session, index) => {
      const row = session.data();
      logs[`w${index + 1}`] = { e1: { setEntries: (row.exercises?.[0]?.sets || []) as ExerciseLogEntry['setEntries'] } };
    });
    out.push({
      id: doc.id,
      chatId: data.telegramChatId,
      todayISO: '2026-12-01',
      scan: scanDays(logs, CAIRO),
      lang: 'en',
    });
  }
  return out;
};

const sent: { chatId: string; text: string }[] = [];
const report = await runMonthlyNotifications({
  listMembers: readMembers,
  // The package surface, read from the document the emulator holds.
  permission: async (member) => {
    const doc = await db.collection('users').doc(member.id).get();
    const monthly = doc.data()?.package?.notifications?.monthly === true;
    return monthly ? { allowed: true } : { allowed: false, reason: 'notification_not_in_package' };
  },
  send: async (input) => { sent.push({ chatId: input.chatId, text: input.text }); return { ok: true }; },
});

eq('the emulator run sent exactly the member whose package allows it', sent.map((row) => row.chatId), ['chat-allowed']);
eq('the refused member is reported with the surface\'s reason',
  report.refused.map((row) => [row.id, row.reason]), [['emu-refused', 'notification_not_in_package']]);
eq('the member with no work that month is skipped', report.skipped.map((row) => row.id), ['emu-quiet']);
eq('one message was sent in total', report.sent, 1);
check('the message carries the month and the numbers', (sent[0]?.text || '').includes('2026-11') && (sent[0]?.text || '').includes('1 day trained'), sent[0]?.text);

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
