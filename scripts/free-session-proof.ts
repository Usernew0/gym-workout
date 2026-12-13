/**
 * A workout outside the plan: the session model, and what it does and does not change.
 *
 * The case that matters is a member who records free work on a day their plan already covers, so
 * this proof pins the three places a session could leak into: the streak, the records, and the
 * muscle-set chart. Two of them are deliberately unchanged, and the proof says so out loud rather
 * than leaving it to be discovered.
 */
import {
  addSet, deleteSession, matchedExercise, mergeSession, newSession, removeSet,
  sessionDayContribution, sessionHasWork, sessionsOn, summariseSession, unmatchedExercise,
  updateSet,
  type FreeSession,
} from '../src/lib/freeSession';
import { scanDays, streaks } from '../src/lib/streak';
import { buildCatalog, buildRecords, SEED_CATALOG } from '../src/lib/exerciseCatalog/index.js';
import { aggregateMuscleFocus } from '../src/lib/exerciseCatalog/aggregate';
import type { ExerciseLogEntry, SetLogEntry, WorkoutPlan } from '../src/types';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) { passed += 1; return; }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};
const eq = (label: string, actual: unknown, expected: unknown) =>
  check(label, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });

const CAIRO = 120;
const DAY = '2026-12-13';

const set = (setNumber: number, weight: string, reps: string, extra: Partial<SetLogEntry> = {}): SetLogEntry =>
  ({ setNumber, weight, reps, unit: 'kg', ...extra });

/** A session with two exercises: bench (matched) and a machine the catalogue does not know. */
const session = (): FreeSession => {
  const base = newSession(DAY, 1765620000000, 'Push day');
  return {
    ...base,
    startedAt: '2026-12-13T17:00:00+02:00',
    endedAt: '2026-12-13T18:05:00+02:00',
    exercises: [
      { ...matchedExercise(1, { id: 'ex.barbell-bench-press', name: 'Bench Press' }),
        sets: [set(1, '40', '10', { setType: 'warmup' }), set(2, '80', '8'), set(3, '82.5', '6')] },
      { ...unmatchedExercise(2, 'Mystery Chest Machine'), sets: [set(1, '60', '12')] },
    ],
  };
};

// ---------------------------------------------------------------- what a session says about itself
const summary = summariseSession(session());
eq('the working sets are counted, warm-ups are not', [summary.workingSets, summary.warmupSets], [3, 1]);
eq('volume is the working sets only', summary.volumeKg, 80 * 8 + 82.5 * 6 + 60 * 12);
eq('the duration comes from the session\'s own start and end', summary.durationMinutes, 65);
eq('the exercises with work are counted', summary.exercises, 2);
eq('an exercise the catalogue does not know is reported, not folded in', summary.unmatched, ['Mystery Chest Machine']);

const noEnd = summariseSession({ ...session(), endedAt: undefined });
eq('no end means no duration', noEnd.durationMinutes, null);
eq('and it says which end is missing', noEnd.durationMissing, 'noEnd');
const noStart = summariseSession({ ...session(), startedAt: undefined });
eq('no start means no duration either', [noStart.durationMinutes, noStart.durationMissing], [null, 'noStart']);
const backwards = summariseSession({ ...session(), startedAt: '2026-12-13T18:05:00+02:00', endedAt: '2026-12-13T17:00:00+02:00' });
eq('an end before the start is refused rather than shown as negative', [backwards.durationMinutes, backwards.durationMissing], [null, 'outOfOrder']);

const empty = newSession(DAY, 1);
check('a session with no sets is not work', !sessionHasWork(empty));
eq('and it makes no day contribution', sessionDayContribution(empty), null);
const warmupOnly = { ...empty, exercises: [{ ...matchedExercise(1, { id: 'ex.barbell-bench-press', name: 'Bench Press' }), sets: [set(1, '40', '10', { setType: 'warmup' })] }] };
check('a session of warm-ups only is not work either', !sessionHasWork(warmupOnly));
eq('and contributes no day', sessionDayContribution(warmupOnly), null);

// ---------------------------------------------------------------- editing a session
const twoSets = { ...empty, exercises: [{ ...matchedExercise(1, { id: 'ex.barbell-bench-press', name: 'Bench Press' }), sets: [set(1, '80', '8'), set(2, '85', '6')] }] };
const withThree = { ...twoSets, exercises: [{ ...twoSets.exercises[0], sets: addSet(twoSets.exercises[0], 'kg').sets }] };
eq('a new set is numbered after the last one', withThree.exercises[0].sets.map((s) => s.setNumber), [1, 2, 3]);
const removed = removeSet(withThree, withThree.exercises[0].id, 2);
eq('removing a set renumbers the rest so there is no hole', removed.exercises[0].sets.map((s) => s.setNumber), [1, 2]);
eq('and the weights stay in order', removed.exercises[0].sets.map((s) => s.weight), ['80', '']);
const patched = updateSet(twoSets, twoSets.exercises[0].id, 2, { weight: '90', setType: 'drop' });
eq('a patch lands on the set it names', patched.exercises[0].sets[1], { setNumber: 2, weight: '90', reps: '6', unit: 'kg', setType: 'drop' });
eq('and leaves the other set alone', patched.exercises[0].sets[0].weight, '80');
eq('a warm-up patch changes what counts', summariseSession(updateSet(twoSets, twoSets.exercises[0].id, 1, { setType: 'warmup' })).workingSets, 1);

// ---------------------------------------------------------------- saving a session
const list = mergeSession(mergeSession([], session()), { ...newSession('2026-12-12', 2), exercises: [] });
eq('sessions are newest day first', list.map((s) => s.date), ['2026-12-13', '2026-12-12']);
const replaced = mergeSession(list, { ...session(), title: 'Push day, corrected' });
eq('saving the same session replaces it rather than adding a row', replaced.length, 2);
eq('and keeps the correction', replaced[0].title, 'Push day, corrected');
eq('deleting removes exactly one', deleteSession(replaced, replaced[0].id).length, 1);
eq('the sessions on a day are the ones dated that day', sessionsOn(replaced, DAY).length, 1);

// ---------------------------------------------------------------- the plan day it lands on
const planLogs: Record<string, Record<string, ExerciseLogEntry>> = {
  w1: {
    'plan-ex-1': {
      setEntries: [{
        setNumber: 1, weight: '100', reps: '5', unit: 'kg',
        performedAt: '2026-12-13T09:00:00+02:00', performedOffsetMinutes: CAIRO,
      }],
    },
  },
};
const contribution = sessionDayContribution(session())!;
const planOnly = scanDays(planLogs, CAIRO);
const withFree = scanDays(planLogs, CAIRO, 'kg', [contribution]);

eq('the plan day is one day either way', [planOnly.days.length, withFree.days.length], [1, 1]);
eq('the free session adds its sets to the same day rather than making a second one',
  withFree.days[0].sets, planOnly.days[0].sets + contribution.sets);
eq('and adds its volume to that day', withFree.days[0].volumeKg, Math.round((planOnly.days[0].volumeKg + contribution.volumeKg) * 10) / 10);
eq('the plan work is untouched by the free session', planOnly.days[0].sets, 1);
eq('the streak counts the same day once', [streaks(planOnly.days, DAY).current, streaks(withFree.days, DAY).current], [1, 1]);

// A free session on a day the plan does not cover is the other half of the same question.
const freeOnlyDay = { ...session(), date: '2026-12-14' };
const freeContribution = sessionDayContribution(freeOnlyDay)!;
const planWithoutThatDay = scanDays(planLogs, CAIRO);
const withFreeNextDay = scanDays(planLogs, CAIRO, 'kg', [freeContribution]);
eq('without counting free work, the day the plan misses is not a training day',
  planWithoutThatDay.days.map((d) => d.date), ['2026-12-13']);
eq('with free work counted, that day becomes a training day',
  withFreeNextDay.days.map((d) => d.date), ['2026-12-14', '2026-12-13']);
eq('and the streak runs across both days', streaks(withFreeNextDay.days, '2026-12-14').current, 2);

// ---------------------------------------------------------------- the two surfaces that do not move
// Both read plans, and a free session is not a plan, so neither can pick one up by accident. These
// are real calls into those modules rather than an assertion about intent.
const index = buildCatalog(SEED_CATALOG);

const plan: WorkoutPlan = {
  id: 'plan-a', ownerUsername: 'member', title: 'PPL', weeks: 2, defaultWeightUnit: 'kg',
  createdBy: 'admin', createdAt: '2026-12-01T10:00:00Z',
  exercises: [{ id: 'plan-ex-1', name: 'Bench Press', day: 'Day 1', sets: '1', reps: '5' }],
  exerciseLogs: planLogs,
};
const records = buildRecords([plan], index);
const planRecords = records.byExercise.get('ex.barbell-bench-press');
eq('records see the plan\'s own set and nothing from the free session', planRecords?.sets ?? null, 1);
eq('and no record exists for the free session\'s unmatched exercise',
  [...records.unmatched.keys()].length, 0);
const focus = aggregateMuscleFocus([plan], { now: new Date('2026-12-13T12:00:00+02:00'), windowDays: 30, index });
eq('the muscle chart counts the plan\'s one set, not the session\'s four', focus.totals.workingSets, 1);
check('a session is not a plan, so passing sessions where plans are expected is a type error rather than a silent merge',
  !('exerciseLogs' in session()));
check('a free session never writes into the plan\'s exerciseLogs',
  Object.keys(planLogs.w1).length === 1 && planLogs.w1['plan-ex-1'].setEntries?.length === 1);

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
