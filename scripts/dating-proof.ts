/**
 * How a set gets its date, and what the screen is allowed to claim about it.
 *
 * Four things are pinned here, because each one was wrong in a way a member could see:
 *  - a session that contradicts a log must not delete the week (week 5 vanished from the card);
 *  - a window whose sets all share one edit time must say so instead of presenting one day as fact;
 *  - a set saved while a session is running must be stamped, or today's work never reaches the
 *    7-day window;
 *  - and that stamp must not be invented for a row he did not touch.
 */
import { aggregateMuscleFocus } from '../src/lib/exerciseCatalog/aggregate';
import { buildCatalog } from '../src/lib/exerciseCatalog/catalog';
import { SEED_CATALOG } from '../src/lib/exerciseCatalog/catalog.seed';
import { stampPerformedAt } from '../src/lib/setTiming';
import type { ExerciseLogEntry, SetLogEntry, WorkoutPlan } from '../src/types';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};
const eq = (label: string, actual: unknown, expected: unknown) =>
  check(label, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });

const index = buildCatalog(SEED_CATALOG);
const set = (weight: string, reps: string, performedAt?: string): SetLogEntry => ({
  setNumber: 1, weight, unit: 'kg', reps, rpe: '', rir: '', ...(performedAt ? { performedAt } : {}),
});
const entry = (sets: SetLogEntry[], updatedAt: string): ExerciseLogEntry => ({
  sets: String(sets.length), weight: sets[0]?.weight || '', unit: 'kg', reps: sets[0]?.reps || '',
  setEntries: sets, updatedAt,
});

const plan = (over: Partial<WorkoutPlan>): WorkoutPlan => ({
  id: 'plan-dating', ownerUsername: 'member', title: 'Sheet', weeks: 8,
  exercises: [{ id: 'ex-1', name: 'Barbell Bench Press', day: 'DAY 1 — TORSO A', sets: '3', reps: '8' }],
  createdBy: 'coach', createdAt: '2026-11-21T18:34:01.417Z',
  ...over,
} as WorkoutPlan);

const EDIT_STAMP = '2026-12-09T23:54:45.877Z';
const NOW = '2026-12-19T03:00:00.000Z';
const SESSION = { id: 'sess-1', weekKey: 'w5', day: 'DAY 1 — TORSO A', startedAt: '2026-12-19T02:13:19.485Z' };

const summarise = (p: WorkoutPlan) =>
  aggregateMuscleFocus([p], { now: NOW, windowDays: 30, index });

// ---------------------------------------------------------------- a session must not delete a week
const withSession = summarise(plan({
  sessions: [SESSION as any],
  exerciseLogs: { w5: { 'ex-1': entry([set('35', '9'), set('35', '7'), set('35', '6')], EDIT_STAMP) } },
}));
eq('a week a session contradicts is not dated by its edit', withSession.period.current.sets, 0);
eq('and it is recorded as contradicted', withSession.dateLink.contradictedByEdit, 3);
eq('its work is kept as imported volume, not thrown away', withSession.imported.sets, 3);
eq('the imported volume is the volume of those sets', withSession.imported.volumeKg, 770);
eq('and it is never a training day', withSession.period.current.workouts, 0);

// ---------------------------------------------------------------- without a session, the same week
const noSession = summarise(plan({
  exerciseLogs: { w5: { 'ex-1': entry([set('35', '9'), set('35', '7')], EDIT_STAMP) } },
}));
eq('a week with no session is not in the window', noSession.period.current.sets, 0);
eq('it is recorded as a plan-week entry', noSession.dateLink.planWeekSets, 2);
eq('and its work shows as imported volume', noSession.imported.sets, 2);
eq('with no day counted for it', noSession.period.current.workouts, 0);

// ---------------------------------------------------------------- when real dates exist, the note goes
const stamped = summarise(plan({
  exerciseLogs: {
    w5: { 'ex-1': entry([set('35', '9', '2026-12-18T20:00:00.000Z'), set('35', '7', '2026-12-19T01:00:00.000Z')], EDIT_STAMP) },
  },
}));
eq('sets carrying their own times are counted', stamped.period.current.sets, 2);
eq('and the days are two', stamped.period.current.workouts, 2);
eq('nothing in that week reads as imported', stamped.imported.sets, 0);

const sessionDated = summarise(plan({
  sessions: [{ ...SESSION, startedAt: '2026-12-09T20:00:00.000Z' } as any],
  exerciseLogs: { w5: { 'ex-1': entry([set('35', '9'), set('35', '7')], '2026-12-09T21:00:00.000Z') } },
}));
eq('a real session dates its week', sessionDated.dateLink.linkedBySession, 2);
eq('and that week counts as one training day', sessionDated.period.current.workouts, 1);
eq('with nothing imported behind it', sessionDated.imported.sets, 0);

// ---------------------------------------------------------------- stamping during a session
const before: ExerciseLogEntry = entry([set('35', '9')], EDIT_STAMP);
const duringSession = stampPerformedAt(
  entry([set('40', '9')], EDIT_STAMP), before, NOW, { duringSession: true },
);
check('a row changed during a session is stamped now',
  duringSession.setEntries?.[0]?.performedAt === NOW, duringSession.setEntries?.[0]);
check('and it keeps the offset with it',
  typeof duringSession.setEntries?.[0]?.performedOffsetMinutes === 'number');

const untouched = stampPerformedAt(entry([set('35', '9')], EDIT_STAMP), before, NOW, { duringSession: true });
check('a row he did not touch keeps no invented time',
  untouched.setEntries?.[0]?.performedAt === undefined, untouched.setEntries?.[0]);

const noSessionSave = stampPerformedAt(entry([set('40', '9')], EDIT_STAMP), before, NOW);
check('without a session, an imported row is still left unstamped',
  noSessionSave.setEntries?.[0]?.performedAt === undefined);

const freshRow = stampPerformedAt(entry([set('40', '9')], EDIT_STAMP), entry([set('', '')], EDIT_STAMP), NOW);
check('a row that was empty is stamped even with no session',
  freshRow.setEntries?.[0]?.performedAt === NOW);

const cleared = stampPerformedAt(entry([set('', '')], EDIT_STAMP), before, NOW, { duringSession: true });
check('clearing a row drops its stamp', cleared.setEntries?.[0]?.performedAt === undefined);

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
