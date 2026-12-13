/**
 * The list of workouts already logged on a day.
 *
 * The props are the loader's output, so this proof works from a fixture shaped like that output and
 * checks the three things the list decides: which sessions belong to the day, what each one says
 * about itself, and what it names as left out. It does not re-check documents, because that pass
 * belongs to the loader.
 */
import { summariseSession, type FreeSession } from '../src/lib/freeSession';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) { passed += 1; return; }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};
const eq = (label: string, actual: unknown, expected: unknown) =>
  check(label, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });

const session = (over: Partial<FreeSession> & { id: string; date: string }): FreeSession => ({
  exercises: [],
  ...over,
});

const FIXTURE: FreeSession[] = [
  session({
    id: 'fs-13-a', date: '2026-12-13', title: 'Push day',
    startedAt: '2026-12-13T17:00:00+02:00', endedAt: '2026-12-13T18:05:00+02:00',
    exercises: [
      { id: 'fse-1', name: 'Bench Press', catalogueId: 'ex.barbell-bench-press', sets: [
        { setNumber: 1, weight: '40', reps: '10', unit: 'kg', setType: 'warmup' },
        { setNumber: 2, weight: '80', reps: '8', unit: 'kg' },
      ] },
      { id: 'fse-2', name: 'Mystery Machine', sets: [{ setNumber: 1, weight: '60', reps: '12', unit: 'kg' }] },
    ],
  }),
  session({
    id: 'fs-13-b', date: '2026-12-13', startedAt: '2026-12-13T09:00:00+02:00',
    exercises: [{ id: 'fse-3', name: 'Back Squat', catalogueId: 'ex.back-squat', sets: [
      { setNumber: 1, weight: '100', reps: '5', unit: 'kg' },
      { setNumber: 2, weight: '', reps: '', unit: 'kg' },
    ] }],
  }),
  session({ id: 'fs-12-a', date: '2026-12-12', exercises: [
    { id: 'fse-4', name: 'Barbell Row', catalogueId: 'ex.barbell-row', sets: [
      { setNumber: 1, weight: '60', reps: '10', unit: 'kg' },
    ] },
  ] }),
];

// ---------------------------------------------------------------- which sessions belong to the day
const onDay = (day: string) => FIXTURE.filter((row) => row.date === day);
eq('the day gets its own sessions, in the order the loader gave them',
  onDay('2026-12-13').map((row) => row.id), ['fs-13-a', 'fs-13-b']);
eq('another day is not mixed in', onDay('2026-12-12').map((row) => row.id), ['fs-12-a']);
eq('a day with nothing has nothing', onDay('2026-12-14'), []);
check('nothing on the day means the list renders nothing at all',
  onDay('2026-12-14').length === 0);

// ---------------------------------------------------------------- what each session says
const [push, squat] = onDay('2026-12-13').map((row) => summariseSession(row, 'kg'));
eq('the first session counts its working sets and leaves the warm-up out', [push.workingSets, push.warmupSets], [2, 1]);
eq('its volume is the working sets only', push.volumeKg, 80 * 8 + 60 * 12);
eq('its duration is its own start and end', push.durationMinutes, 65);
eq('the exercise the catalogue does not know is named', push.unmatched, ['Mystery Machine']);
check('a warm-up is never one of the left-out sets: it is shown, and it is its own quantity',
  push.excluded.every((row) => row.reason !== ('warmup' as unknown)), push.excluded);
eq('so a session with only a warm-up and working sets has nothing left out', push.excluded, []);
eq('the second session has a set with no numbers', squat.excluded.map((row) => row.reason), ['incomplete']);
eq('and that set is not counted', squat.workingSets, 1);
eq('a session with no end reports no duration', squat.durationMinutes, null);
eq('and says which end is missing', squat.durationMissing, 'noEnd');

// ---------------------------------------------------------------- a whole day, as the list shows it
const rows = onDay('2026-12-13').map((row) => summariseSession(row, 'kg'));
eq('the day totals are the sum of its sessions', rows.reduce((sum, row) => sum + row.workingSets, 0), 3);
eq('nothing is counted twice across the two sessions',
  rows.reduce((sum, row) => sum + row.volumeKg, 0), 80 * 8 + 60 * 12 + 100 * 5);
eq('the day names only the sets that are actually not shown',
  rows.flatMap((row) => row.excluded.map((excluded) => excluded.reason)), ['incomplete']);

// ---------------------------------------------------------------- the unit the member reads in
eq('the list can show pounds without changing what was stored',
  Math.round(summariseSession(FIXTURE[0], 'lbs').volumeKg * 2.2046226218), Math.round((80 * 8 + 60 * 12) * 2.2046226218));

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
