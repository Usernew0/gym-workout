/**
 * Training days, streaks and the month in numbers.
 *
 * These are the numbers a member would quote to a friend, so the proof pins the places they
 * could go wrong: a set just before midnight belongs to the member's own day, a warm-up is
 * not training, an imported row without a stamp is never given a day, today not being logged
 * yet does not end a run, and an empty month reports nothing rather than zeros that look busy.
 */
import {
  dayKeyOf, isMonthKey, localDateKey, localOffsetMinutes, monthOf, monthReport, previousDay,
  scanDays, streaks,
  type TrainedDay,
} from '../src/lib/streak';
import type { ExerciseLogEntry, SetLogEntry } from '../src/types';
import { countCase, nounForCount, phraseForCount } from '../src/lib/counts';
import { offsetMinutesAt, stampPerformedAt } from '../src/lib/setTiming';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) { passed += 1; return; }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};
const eq = (label: string, actual: unknown, expected: unknown) =>
  check(label, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });

const CAIRO = 120;

/** A working set performed at a local Cairo wall-clock time. */
const at = (localDateTime: string, overrides: Partial<SetLogEntry> = {}): SetLogEntry => ({
  setNumber: 1,
  weight: '80',
  reps: '8',
  unit: 'kg',
  performedAt: new Date(`${localDateTime}+02:00`).toISOString(),
  ...overrides,
});

const logs = (...sets: SetLogEntry[]): Record<string, Record<string, ExerciseLogEntry>> => ({
  w1: { 'ex-1': { setEntries: sets } },
});

// ---------------------------------------------------------------- the day a set belongs to
eq('an evening set stays on its own local day', dayKeyOf(at('2026-12-01T22:30:00').performedAt as string, CAIRO), '2026-12-01');
eq('a set at 23:30 local is still that day', dayKeyOf(new Date('2026-12-01T21:30:00Z').toISOString(), CAIRO), '2026-12-01');
eq('and the same instant is the next day for a member two hours further east', dayKeyOf(new Date('2026-12-01T21:30:00Z').toISOString(), 240), '2026-12-02');
eq('a stamp that is not a date belongs to no day', dayKeyOf('not a date', CAIRO), null);
eq('the day before the first of a month is the last of the previous one', previousDay('2026-12-01'), '2026-11-30');
eq('and across a year end', previousDay('2027-01-01'), '2026-12-31');

// ---------------------------------------------------------------- what counts as training
const mixed = scanDays(logs(
  at('2026-12-01T18:00:00'),
  at('2026-12-01T18:10:00', { setType: 'warmup', weight: '40', reps: '10' }),
  at('2026-12-01T18:20:00', { setType: 'drop', weight: '60', reps: '12' }),
  at('2026-12-01T18:30:00', { setType: 'failure' }),
), CAIRO);
eq('two working days worth of sets on one day is one day', mixed.days.length, 1);
eq('a drop set and a failure set count as working', mixed.days[0].sets, 3);
eq('a warm-up is counted separately, not as work', mixed.warmupSets, 1);
eq('the warm-up weight is not in the volume', mixed.days[0].volumeKg, 80 * 8 + 60 * 12 + 80 * 8);
eq('the day counts the exercises it held', mixed.days[0].exercises, 1);

const warmupOnly = scanDays(logs(at('2026-12-02T09:00:00', { setType: 'warmup' })), CAIRO);
eq('a day of warm-ups only is not a training day', warmupOnly.days.length, 0);
eq('but the warm-up is still reported as seen', warmupOnly.warmupSets, 1);

// A row with no stamp is imported or legacy: it is counted as undated, never placed on a day.
const legacy = scanDays(logs(
  at('2026-12-03T18:00:00'),
  { setNumber: 2, weight: '100', reps: '5', unit: 'kg' },
), CAIRO);
eq('a set with no stamp is not given a day', legacy.days.length, 1);
eq('and it is reported as undated rather than dropped silently', legacy.undatedSets, 1);
eq('the undated set is not in the day\'s volume', legacy.days[0].volumeKg, 80 * 8);

// Pounds are converted before volume is added up, so a mixed plan is one number.
const pounds = scanDays(logs(at('2026-12-04T18:00:00', { weight: '225', reps: '5', unit: 'lbs' })), CAIRO, 'kg');
eq('a pound set is counted in kilograms', pounds.days[0].volumeKg, 510.3);
const poundsPlan = scanDays({
  w1: { 'ex-1': { setEntries: [{ setNumber: 1, weight: '100', reps: '10', performedAt: at('2026-12-05T18:00:00').performedAt }] } },
}, CAIRO, 'lbs');
eq('a set with no unit uses the plan\'s own unit', poundsPlan.days[0].volumeKg, 453.6);

// ---------------------------------------------------------------- the streak
const day = (date: string): TrainedDay => ({ date, sets: 3, volumeKg: 1000, exercises: 1 });
const run = [day('2026-12-10'), day('2026-12-11'), day('2026-12-12'), day('2026-12-13')];
eq('four days in a row ending today', streaks(run, '2026-12-13').current, 4);
eq('and today is what makes it today\'s run', streaks(run, '2026-12-13').trainedToday, true);
eq('the run starts on the first of those days', streaks(run, '2026-12-13').currentStart, '2026-12-10');
const notToday = [day('2026-12-10'), day('2026-12-11'), day('2026-12-12')];
eq('not having trained yet today does not break the run', streaks(notToday, '2026-12-13').current, 3);
eq('but it says today is not logged', streaks(notToday, '2026-12-13').trainedToday, false);
eq('a missed day ends the run', streaks([day('2026-12-10'), day('2026-12-11')], '2026-12-13').current, 0);
eq('an empty record has a streak of zero, not one', streaks([], '2026-12-13').current, 0);
eq('the longest run is remembered after a break',
  streaks([day('2026-11-01'), day('2026-11-02'), day('2026-11-03'), day('2026-12-12')], '2026-12-13').longest, 3);
eq('a single day is a run of one', streaks([day('2026-12-13')], '2026-12-13').longest, 1);
eq('the run survives a month boundary',
  streaks([day('2026-11-29'), day('2026-11-30'), day('2026-12-01')], '2026-12-01').current, 3);

// ---------------------------------------------------------------- the month
const monthScan = scanDays(logs(
  at('2026-11-30T18:00:00'),
  at('2026-12-01T18:00:00'),
  at('2026-12-01T18:30:00'),
  at('2026-12-20T18:00:00'),
  at('2027-01-02T18:00:00'),
), CAIRO);
const december = monthReport(monthScan, '2026-12');
eq('the month counts only its own days', december.trainedDays, 2);
eq('and its own sets', december.workingSets, 3);
eq('the first and last day of work are named', [december.firstDay, december.lastDay], ['2026-12-01', '2026-12-20']);
const november = monthReport(monthScan, '2026-11');
eq('a neighbouring month gets its own day', november.trainedDays, 1);
const empty = monthReport(monthScan, '2026-09');
eq('an empty month reports no days', empty.trainedDays, 0);
eq('and names no first day, so it cannot look busy', empty.firstDay, null);
eq('a malformed month reports nothing rather than guessing', monthReport(monthScan, '2026-13').trainedDays, 0);
eq('a month key is checked for shape and range', [isMonthKey('2026-12'), isMonthKey('2026-13'), isMonthKey('2026-1')], [true, false, false]);
eq('a date knows its month', monthOf('2026-12-13'), '2026-12');

// ---------------------------------------------------------------- nothing is claimed twice
const emptyScan = scanDays(undefined, CAIRO);
eq('no logs means no days', emptyScan.days.length, 0);
eq('and no undated sets', emptyScan.undatedSets, 0);
eq('the streak of an empty record is zero', streaks(emptyScan.days, '2026-12-13').current, 0);

// ---------------------------------------------------------------- today, from the device clock
const pinned = new Date('2026-12-13T22:30:00Z');
eq('the local day comes from the device clock, not from UTC',
  localDateKey(new Date(pinned.getTime() + localOffsetMinutes(pinned) * 60_000)),
  localDateKey(new Date(Date.UTC(2026, 11, 13, 22, 30))));
check('a local date key is always ten characters', localDateKey().length === 10);

// ---------------------------------------------------------------- counting, in both languages
// English has two cases and Arabic four, so these are pinned at the boundaries: the dual, three,
// ten, eleven and a hundred.
eq('English: one is the only singular', [1, 2, 3, 10, 11, 100].map((n) => countCase('en', n)),
  ['one', 'many', 'many', 'many', 'many', 'many']);
eq('Arabic: one, dual, three to ten, then singular again',
  [1, 2, 3, 10, 11, 100].map((n) => countCase('ar', n)),
  ['one', 'two', 'few', 'few', 'many', 'many']);
eq('Arabic: zero takes the many case', countCase('ar', 0), 'many');
eq('English labels read day, then days',
  [1, 2, 5].map((n) => nounForCount('en', 'day', n)), ['day', 'days', 'days']);
eq('Arabic labels read يوم, يومين, أيام, يوم',
  [1, 2, 5, 11].map((n) => nounForCount('ar', 'day', n)), ['يوم', 'يومين', 'أيام', 'يوم']);
eq('Arabic set labels agree with the number too',
  [1, 2, 5, 11].map((n) => nounForCount('ar', 'set', n)), ['مجموعة', 'مجموعتين', 'مجموعات', 'مجموعة']);
eq('Arabic phrases carry the number only where the language wants it',
  [1, 2, 3, 10, 11, 100].map((n) => phraseForCount('ar', 'day', n)),
  ['يوم واحد', 'يومين', '3 أيام', '10 أيام', '11 يوم', '100 يوم']);
eq('English phrases always carry the number',
  [1, 2, 3, 11].map((n) => phraseForCount('en', 'day', n)), ['1 day', '2 days', '3 days', '11 days']);
eq('a set phrase agrees the same way',
  [1, 2, 11].map((n) => phraseForCount('ar', 'set', n)), ['مجموعة واحدة', 'مجموعتين', '11 مجموعة']);
eq('a negative count is read as its size', nounForCount('ar', 'day', -3), 'أيام');
eq('a nonsense count does not crash the label', nounForCount('ar', 'day', Number.NaN), 'يوم');

// ---------------------------------------------------------------- a set keeps its own offset
// A set saved in another timezone, or before a daylight-saving change, belongs to the day it was
// actually performed, not to whatever offset the device reports when the report is read.
const tokyoSet: SetLogEntry = {
  setNumber: 1, weight: '80', reps: '8', unit: 'kg',
  performedAt: new Date('2026-12-01T14:30:00Z').toISOString(),
  performedOffsetMinutes: 540,
};
eq('a set with its own offset is placed on its own local day',
  scanDays(logs(tokyoSet), 120).days[0].date, '2026-12-01');
eq('the same instant read with the reader\'s offset would be a different day',
  dayKeyOf(tokyoSet.performedAt as string, 120), '2026-12-01');
const edgeSet: SetLogEntry = {
  setNumber: 1, weight: '80', reps: '8', unit: 'kg',
  performedAt: new Date('2026-12-01T16:30:00Z').toISOString(),
  performedOffsetMinutes: 540,
};
eq('a late set in Tokyo stays on the Tokyo day', scanDays(logs(edgeSet), 0).days[0].date, '2026-12-02');
eq('and without its own offset the reader\'s offset decides', scanDays(logs({ ...edgeSet, performedOffsetMinutes: undefined }), 0).days[0].date, '2026-12-01');

const stamped = stampPerformedAt(
  { sets: '1', setEntries: [{ setNumber: 1, weight: '80', reps: '8' }] },
  undefined,
  '2026-12-01T18:00:00Z',
);
eq('a newly saved set carries its offset next to its stamp',
  [typeof stamped.setEntries?.[0].performedAt, stamped.setEntries?.[0].performedOffsetMinutes],
  ['string', offsetMinutesAt('2026-12-01T18:00:00Z')]);
const corrected = stampPerformedAt(
  { sets: '1', setEntries: [{ setNumber: 1, weight: '85', reps: '8', performedAt: '2026-11-01T18:00:00Z', performedOffsetMinutes: 180 }] },
  { sets: '1', setEntries: [{ setNumber: 1, weight: '80', reps: '8', performedAt: '2026-11-01T18:00:00Z', performedOffsetMinutes: 180 }] },
  '2026-12-01T18:00:00Z',
);
eq('correcting a weight keeps the original stamp and offset',
  [corrected.setEntries?.[0].performedAt, corrected.setEntries?.[0].performedOffsetMinutes],
  ['2026-11-01T18:00:00Z', 180]);
const cleared = stampPerformedAt(
  { sets: '1', setEntries: [{ setNumber: 1, weight: '', reps: '' }] },
  { sets: '1', setEntries: [{ setNumber: 1, weight: '80', reps: '8', performedAt: '2026-11-01T18:00:00Z', performedOffsetMinutes: 180 }] },
  '2026-12-01T18:00:00Z',
);
eq('clearing a set clears its offset with its stamp',
  [cleared.setEntries?.[0].performedAt, cleared.setEntries?.[0].performedOffsetMinutes], [undefined, undefined]);
const legacyRow = stampPerformedAt(
  { sets: '1', setEntries: [{ setNumber: 1, weight: '80', reps: '8' }] },
  { sets: '1', setEntries: [{ setNumber: 1, weight: '80', reps: '8' }] },
  '2026-12-01T18:00:00Z',
);
eq('a row that was already logged before the stamp existed is not given one now',
  legacyRow.setEntries?.[0].performedAt, undefined);

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
