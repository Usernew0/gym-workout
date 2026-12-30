/**
 * Proof run for the monthly summary: who is due, what it says, and what happens when the package
 * surface says no.
 *
 *   npx tsx scripts/monthly-notification-proof.ts
 *
 * The send itself is not here: this proves the message and the decision, which is the half that can
 * be proved without a server. The scheduled function and the emulator run are the other half.
 */
import {
  composeMonthlyNotification,
  isMonthlyNotificationDay,
  prepareMonthlySend,
  previousMonthOf,
} from '../src/lib/monthlyNotification';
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

// Two training days in November, nothing in December.
const scan = scanDays({
  w1: { e1: { setEntries: [
    ...setAt('2026-11-03T18:00:00'),
    ...setAt('2026-11-05T18:00:00'),
    ...setAt('2026-11-05T18:10:00'),
  ] } },
}, CAIRO);
const TODAY = '2026-12-01';

eq('the summary is about the month before the member\'s own day', previousMonthOf(TODAY), '2026-11');
eq('and January looks back to December of the year before', previousMonthOf('2027-01-01'), '2026-12');
eq('the due day is the member\'s own day', [isMonthlyNotificationDay('2026-12-01', 1), isMonthlyNotificationDay('2026-12-02', 1)], [true, false]);

const message = composeMonthlyNotification({ scan, todayISO: TODAY, lang: 'en' });
check('a month with training days produces a message', message !== null, message);
eq('it is about November', message?.month, '2026-11');
eq('its numbers are the month\'s own', message?.numbers, { trainedDays: 2, workingSets: 3, volumeKg: 1920, longestRun: 1 });
check('and the text says those numbers', (message?.body || '').includes('2 days trained') && (message?.body || '').includes('3 sets'), message?.body);
check('the run it quotes is the run so far, not one it pretends belongs to the month',
  (message?.body || '').includes('Longest run so far'), message?.body);
check('the title names the month', (message?.title || '').includes('2026-11'), message?.title);
check('no tonnage figure in the text: weight moved is not work and he does not read it',
  !/kg|كجم/.test(`${message?.title || ''} ${message?.body || ''}`), `${message?.title} / ${message?.body}`);

const arabic = composeMonthlyNotification({ scan, todayISO: TODAY, lang: 'ar' });
check('the Arabic message is Arabic', /[\u0600-\u06FF]/.test(arabic?.body || ''), arabic?.body);
check('and it writes the dual as a dual', (arabic?.body || '').includes('يومين'), arabic?.body);
check('and the Arabic text carries no tonnage figure either',
  !/kg|كجم/.test(`${arabic?.title || ''} ${arabic?.body || ''}`), arabic?.body);

const emptyScan = scanDays({}, CAIRO);
eq('a month with nothing in it sends nothing', composeMonthlyNotification({ scan: emptyScan, todayISO: TODAY, lang: 'en' }), null);
eq('and a month that has not started yet sends nothing', composeMonthlyNotification({ scan, todayISO: '2026-11-01', lang: 'en' }), null);

// The package surface decides, in both states.
eq('a member whose package says no gets no message',
  prepareMonthlySend({ scan, todayISO: TODAY, lang: 'en' }, { allowed: false, reason: 'notification_not_in_package' }, 1),
  { sent: false, reason: 'notification_not_in_package' });
eq('a refusal without a reason still refuses', prepareMonthlySend({ scan, todayISO: TODAY, lang: 'en' }, { allowed: false }, 1),
  { sent: false, reason: 'not-in-package' });
const allowed = prepareMonthlySend({ scan, todayISO: TODAY, lang: 'en' }, { allowed: true }, 1);
check('a member whose package says yes gets the composed message', allowed.sent === true, allowed);
eq('the message that would be sent is the one proved above', allowed.sent ? allowed.message : null, message);
eq('nothing goes out on a day that is not the due day',
  prepareMonthlySend({ scan, todayISO: '2026-12-02', lang: 'en' }, { allowed: true }, 1),
  { sent: false, reason: 'not-due' });
eq('and nothing goes out for an empty month even when it is allowed',
  prepareMonthlySend({ scan: emptyScan, todayISO: TODAY, lang: 'en' }, { allowed: true }, 1),
  { sent: false, reason: 'nothing-to-report' });

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
