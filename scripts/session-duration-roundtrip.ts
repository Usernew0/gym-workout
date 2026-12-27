/* Round-trip proof for «وقت التمرين» (workout duration) in the Excel sheet.
 *
 * Export a plan whose sessions ran 75 and 45 minutes, read the XLSX back with the
 * real import parser, merge into a copy whose durations were lost, and check the
 * minutes come back. Then the safety cases Ebrahim specified: header variants
 * (المدة / Duration), value formats (01:15 / 75 / 75 دقيقة), an empty cell that
 * must not erase a recorded duration, and an unreadable cell that is ignored
 * with a warning. Exits non-zero on the first failed check.
 */
import fs from 'node:fs';
import { exportWorkoutPlanToExcelBuffer } from '../src/lib/workoutExcelExport';
import { parseSheetFileAllSheets } from '../src/lib/sheetParser';
import {
  mergeSheetSessions,
  parseSessionRows,
  parseWorkoutDurationMinutes,
  storedSessionDurationMinutes,
} from '../src/lib/sessionSheet';
import type { WorkoutPlan } from '../src/types';

let failures = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}: got ${JSON.stringify(actual)}${ok ? '' : `, expected ${JSON.stringify(expected)}`}`);
  if (!ok) failures++;
}

const plan: WorkoutPlan = {
  id: 'dur-plan-1',
  ownerUsername: 'ebrahim',
  title: 'Duration Plan',
  weeks: 2,
  defaultWeightUnit: 'kg',
  createdBy: 'admin',
  createdAt: '2026-12-01T10:00:00.000Z',
  exercises: [
    { id: 'e1', name: 'Bench Press', day: 'Day 1 - Push', sets: '4', reps: '8-12' },
    { id: 'e2', name: 'Squat', day: 'Day 2 - Legs', sets: '4', reps: '6-10' },
  ],
  sessions: [
    {
      id: 's1', weekKey: 'w1', day: 'Day 1 - Push',
      startedAt: '2026-12-26T17:00:00.000Z', endedAt: '2026-12-26T18:15:00.000Z', // 75 min
    },
    {
      id: 's2', weekKey: 'w1', day: 'Day 2 - Legs',
      startedAt: '2026-12-27T17:00:00.000Z', endedAt: '2026-12-27T17:45:00.000Z', // 45 min
    },
    { id: 's3', weekKey: 'w2', day: 'Day 1 - Push', startedAt: '2026-12-28T17:00:00.000Z' }, // open
  ],
};

async function main() {
  // 1) Export carries the duration column with the right values.
  const xl = await exportWorkoutPlanToExcelBuffer(plan);
  fs.mkdirSync('/tmp/duration-rt', { recursive: true });
  fs.writeFileSync('/tmp/duration-rt/plan.xlsx', xl.buffer);
  const sheets = await parseSheetFileAllSheets(new File([xl.buffer as any], 'plan.xlsx'));
  const sessionsSheet = sheets.find((s) => s.name === 'Sessions');
  check('export has a Sessions sheet', Boolean(sessionsSheet), true);
  check('Sessions sheet is not read as a workout plan', sessionsSheet?.suggestedRole, 'skip');
  const headerRow = (sessionsSheet?.rawRows || []).find((r) => r[0] === 'Session Date');
  check('duration header beside session date', headerRow?.slice(0, 2), ['Session Date', 'وقت التمرين (Duration)']);
  check(
    'exported durations parsed back (75, 45, open=empty)',
    (sessionsSheet?.sessions || []).map((s) => s.durationMinutes ?? null),
    [75, 45, null]
  );

  // 2) Round-trip: durations lost on the stored copy come back from the sheet.
  const lost = plan.sessions!.map((s) => ({ ...s, endedAt: undefined }));
  const restored = mergeSheetSessions(lost, sessionsSheet!.sessions);
  check('round-trip restores 75 min', storedSessionDurationMinutes(restored.sessions[0]), 75);
  check('round-trip restores 45 min', storedSessionDurationMinutes(restored.sessions[1]), 45);
  check('open session stays open (empty cell)', restored.sessions[2].endedAt ?? null, null);
  check('round-trip applied count', restored.applied, 2);

  // 3) Edited sheet value wins: 01:15 edited to 90 minutes.
  const edited = parseSessionRows([
    ['Session Date', 'المدة', 'Day', 'Week'],
    ['2026-12-26', '90', 'Day 1 - Push', 'Week 1'],
  ]);
  check('Arabic header «المدة» + plain minutes', edited.sessions[0]?.durationMinutes, 90);
  const afterEdit = mergeSheetSessions(plan.sessions, edited.sessions);
  check('edited duration applied to its session', storedSessionDurationMinutes(afterEdit.sessions[0]), 90);
  check('other session untouched', storedSessionDurationMinutes(afterEdit.sessions[1]), 45);

  // 4) Header/value variants.
  const variants = parseSessionRows([
    ['Date', 'Duration'],
    ['2026-12-20', '01:15'],
    ['2026-12-21', '75 دقيقة'],
    ['2026-12-22', '1h 15m'],
    ['2026-12-23', '٧٥'],
  ]);
  check('value formats 01:15 / 75 دقيقة / 1h 15m / ٧٥', variants.sessions.map((s) => s.durationMinutes), [75, 75, 75, 75]);
  check('Excel time fraction 0.0520833 = 75 min', parseWorkoutDurationMinutes('0.0520833'), 75);

  // 5) Empty cell never erases; unreadable cell ignored with a warning.
  const blank = parseSessionRows([
    ['Session Date', 'وقت التمرين', 'Day'],
    ['2026-12-26', '', 'Day 1 - Push'],
  ]);
  const afterBlank = mergeSheetSessions(plan.sessions, blank.sessions);
  check('empty duration cell keeps recorded 75', storedSessionDurationMinutes(afterBlank.sessions[0]), 75);

  const garbage = parseSessionRows([
    ['Session Date', 'Duration', 'Day'],
    ['2026-12-26', 'abc', 'Day 1 - Push'],
  ]);
  check('unreadable duration produces a warning', garbage.warnings.length, 1);
  const afterGarbage = mergeSheetSessions(plan.sessions, garbage.sessions);
  check('unreadable duration keeps recorded 75', storedSessionDurationMinutes(afterGarbage.sessions[0]), 75);
  check('over-cap duration rejected', parseWorkoutDurationMinutes('999'), null);

  // 6) A dated row with no stored session restores as a finished session.
  const orphan = mergeSheetSessions([], variants.sessions.slice(0, 1));
  check('orphan dated row restored', storedSessionDurationMinutes(orphan.sessions[0]), 75);

  console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
