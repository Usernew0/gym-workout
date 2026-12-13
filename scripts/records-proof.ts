/**
 * Proof run for per-exercise personal records (A1).
 *
 *   npx tsx scripts/records-proof.ts
 *
 * It asserts the behaviour the workout card relies on: alias matching, the estimated
 * 1RM and its limits, the five-session history, and a PR that is only ever claimed
 * against the member's own past sets. Fixtures only, no Firestore, no network.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ExerciseLogEntry, SetLogEntry, WorkoutPlan } from '../src/types';
import {
  EPLEY_MAX_REPS,
  aggregateMuscleFocus,
  buildCatalog,
  buildRecords,
  detectSavedRecord,
  estimateOneRepMax,
  qualifiesForRecords,
  SEED_CATALOG,
} from '../src/lib/exerciseCatalog/index.js';

const NOW = '2026-12-13T10:00:00+02:00';
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(Date.parse(NOW) - days * DAY).toISOString();

let passed = 0;
const failures: string[] = [];
function check(label: string, condition: boolean, detail?: unknown) {
  if (condition) { passed += 1; return; }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
}
const eq = (label: string, actual: unknown, expected: unknown) =>
  check(label, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });
const close = (label: string, actual: number | null | undefined, expected: number) =>
  check(label, actual !== null && actual !== undefined && Math.abs(actual - expected) < 0.01, { actual, expected });

const index = buildCatalog(SEED_CATALOG);

const plan = (over: Partial<WorkoutPlan>): WorkoutPlan => ({
  id: 'plan-1', ownerUsername: 'member', title: 'Push Pull Legs', weeks: 4,
  exercises: [], createdBy: 'coach', createdAt: daysAgo(60), ...over,
});

const set = (setNumber: number, weight: string, reps: string, unit: 'kg' | 'lbs' = 'kg'): SetLogEntry =>
  ({ setNumber, weight, reps, unit });

const log = (over: Partial<ExerciseLogEntry>): ExerciseLogEntry => ({ ...over });

// ---------------------------------------------------------------- the formula
close('Epley: 100 kg for 5 reps estimates 116.67 kg', estimateOneRepMax(100, 5), 116.67);
close('Epley: a single is its own estimate', estimateOneRepMax(100, 1), 100);
eq('above the formula range there is no estimate', estimateOneRepMax(60, 15), null);
eq('the formula range stops at 12 reps', EPLEY_MAX_REPS, 12);
eq('an unloaded set does not count', qualifiesForRecords({ weight: 0, reps: 8 }), false);
eq('a set with no reps does not count', qualifiesForRecords({ weight: 80, reps: 0 }), false);
eq('a loaded, completed set counts', qualifiesForRecords({ weight: 80, reps: 8 }), true);

// ---------------------------------------------------------------- fixtures
const main = plan({
  id: 'plan-main', title: 'Push Pull Legs', weeks: 6,
  exercises: [
    { id: 'e1', name: 'Incline Dumbbell Press', day: 'Push' },
    { id: 'e2', name: 'Cable Lateral Raise', day: 'Push' },
  ],
  exerciseLogs: {
    w1: { e1: log({ setEntries: [set(1, '80', '5'), set(2, '60', '12')], updatedAt: daysAgo(40) }) },
    w2: { e1: log({ setEntries: [set(1, '70', '8')], updatedAt: daysAgo(33) }) },
    w3: { e2: log({ setEntries: [set(1, '12', '15')], updatedAt: daysAgo(26) }) },
  },
  sessions: [
    { id: 's1', weekKey: 'w1', startedAt: daysAgo(40), day: 'Push' },
    { id: 's2', weekKey: 'w2', startedAt: daysAgo(33), day: 'Push' },
    { id: 's3', weekKey: 'w3', startedAt: daysAgo(26), day: 'Push' },
  ],
});

/** A second plan writes the exercise with an alias, and one name the catalogue lacks. */
const other = plan({
  id: 'plan-other', title: 'Upper Lower', weeks: 3,
  exercises: [
    { id: 'o1', name: 'Incline DB Press', day: 'Upper' },
    { id: 'o2', name: 'Incline Chest Thing', day: 'Upper' },
  ],
  exerciseLogs: {
    w1: {
      o1: log({ setEntries: [set(1, '85', '5')], updatedAt: daysAgo(19) }),
      o2: log({ setEntries: [set(1, '50', '10')], updatedAt: daysAgo(19) }),
    },
  },
  sessions: [{ id: 's9', weekKey: 'w1', startedAt: daysAgo(19), day: 'Upper' }],
});

const book = buildRecords([main, other], index);

// ---------------------------------------------------------------- matching
const incline = book.byExercise.get('ex.incline-dumbbell-press');
check('an alias in another plan lands on the same catalogue exercise', Boolean(incline));
eq('sets from both plans are counted together', incline?.sets, 4);
// a plan whose only spelling is the alias still reaches the catalogue entry
const aliasOnly = plan({
  id: 'plan-alias', title: 'Alias Plan', weeks: 1,
  exercises: [{ id: 'a1', name: 'Incline DB Press' }],
  exerciseLogs: { w1: { a1: log({ setEntries: [set(1, '70', '8')], updatedAt: daysAgo(5) }) } },
});
eq('an alias-only plan matches through the alias map',
  buildRecords([aliasOnly], index).byExercise.get('ex.incline-dumbbell-press')?.matchedVia, 'alias');
eq('the unmatched name is reported, not folded', book.unmatched.map((row) => row.name), ['Incline Chest Thing']);
eq('the unmatched sets are not counted anywhere', incline?.sets, 4);

// ---------------------------------------------------------------- records
close('the best set is the one with the best estimated 1RM', incline?.bestSet?.weightKg, 85);
close('the estimated 1RM is the best set\'s estimate', incline?.oneRepMax?.kg, 99.17);
close('the heaviest weight is tracked separately', incline?.bestWeight?.weightKg, 85);
eq('a session list never runs past five', (incline?.sessions.length || 0) <= 5, true);
eq('sessions are newest first', incline?.sessions[0]?.weekKey, 'w1');

const lateral = book.byExercise.get('ex.cable-lateral-raise');
eq('a row whose only sets are above 12 reps gets no estimate', lateral?.oneRepMax, null);
eq('and it says how many sets it skipped', lateral?.oneRepMaxSkipped, 1);

// pounds are compared in kilos, so a mixed-unit history is not a fake record
const lbs = plan({
  id: 'plan-lbs', title: 'Lbs Plan', weeks: 2, defaultWeightUnit: 'lbs',
  exercises: [{ id: 'p1', name: 'Incline Dumbbell Press' }],
  exerciseLogs: { w1: { p1: log({ setEntries: [set(1, '187.4', '5', 'lbs')], updatedAt: daysAgo(12) }) } },
});
const lbsBook = buildRecords([lbs], index);
close('187.4 lbs is compared as 85 kg', lbsBook.byExercise.get('ex.incline-dumbbell-press')?.bestWeight?.weightKg, 85);

// ---------------------------------------------------------------- PR claims
const pr = detectSavedRecord([main, other], index, {
  planId: 'plan-main', weekKey: 'w4', exerciseId: 'e1', name: 'Incline Dumbbell Press',
});
// w4 holds nothing yet, so nothing new is compared: a save with no sets claims nothing.
eq('a save with no sets claims no record', pr, null);

const withNewSet = {
  ...main,
  exerciseLogs: {
    ...main.exerciseLogs,
    w4: { e1: log({ setEntries: [set(1, '90', '5')], updatedAt: NOW }) },
  },
};
const claim = detectSavedRecord([withNewSet, other], index, {
  planId: 'plan-main', weekKey: 'w4', exerciseId: 'e1', name: 'Incline Dumbbell Press',
});
eq('a heavier set claims an estimated-1RM record', claim?.kind, 'oneRepMax');
close('the claim carries what the previous best was', claim?.previousOneRepMaxKg ?? null, 99.17);

const tiePlan = {
  ...main,
  exerciseLogs: {
    ...main.exerciseLogs,
    w4: { e1: log({ setEntries: [set(1, '85', '5')], updatedAt: NOW }) },
  },
};
eq('a tie is not a record',
  detectSavedRecord([tiePlan, other], index, {
    planId: 'plan-main', weekKey: 'w4', exerciseId: 'e1', name: 'Incline Dumbbell Press',
  }), null);

// editing a set that already held a value is not a new record
eq('an edit of an existing set claims nothing',
  detectSavedRecord([main, other], index, {
    planId: 'plan-other', weekKey: 'w1', exerciseId: 'o1', name: 'Incline DB Press',
    previous: [set(1, '80', '5')],
  }), null);

// the very first set a member logs is a baseline, not a record
eq('the first set ever logged claims nothing',
  detectSavedRecord([main], index, {
    planId: 'plan-main', weekKey: 'w6', exerciseId: 'e1', name: 'Incline Dumbbell Press',
  }), null);

// an unmatched name never produces a record
eq('an unmatched name claims no record',
  detectSavedRecord([main, other], index, {
    planId: 'plan-other', weekKey: 'w1', exerciseId: 'o2', name: 'Incline Chest Thing',
  }), null);

// ---------------------------------------------------------------- set types (A3)
const typed = plan({
  id: 'plan-types', title: 'Typed Sets', weeks: 2,
  exercises: [{ id: 't1', name: 'Back Squat' }],
  exerciseLogs: {
    w1: {
      t1: log({
        setEntries: [
          { setNumber: 1, weight: '200', reps: '5', unit: 'kg', setType: 'warmup' },
          { setNumber: 2, weight: '100', reps: '5', unit: 'kg' },
          { setNumber: 3, weight: '80', reps: '8', unit: 'kg', setType: 'drop' },
          { setNumber: 4, weight: '95', reps: '3', unit: 'kg', setType: 'failure' },
        ],
        updatedAt: daysAgo(10),
      }),
    },
  },
  sessions: [{ id: 'st', weekKey: 'w1', startedAt: daysAgo(10), day: 'Legs' }],
});
const squat = buildRecords([typed], index).byExercise.get('ex.back-squat');
eq('a warm-up set is logged but not counted as a record set', squat?.sets, 3);
eq('a warm-up heavier than every working set never becomes the best weight', squat?.bestWeight?.weightKg, 100);
eq('the estimated 1RM is the working sets only', Math.round((squat?.oneRepMax?.kg || 0) * 100) / 100, 116.67);
eq('a drop set counts as work', squat?.bestWeight !== null && squat?.sets === 3, true);

// a warm-up must never announce a personal best either
const warmupFirst = plan({
  id: 'plan-wf', title: 'Warm-up First', weeks: 2,
  exercises: [{ id: 'f1', name: 'Back Squat' }],
  exerciseLogs: {
    w1: { f1: log({ setEntries: [{ setNumber: 1, weight: '200', reps: '5', unit: 'kg', setType: 'warmup' }], updatedAt: daysAgo(14) }) },
    w2: { f1: log({ setEntries: [{ setNumber: 1, weight: '90', reps: '5', unit: 'kg' }], updatedAt: daysAgo(7) }) },
  },
});
eq('a warm-up in the past cannot be beaten by a working set for a PR',
  detectSavedRecord([warmupFirst], index, {
    planId: 'plan-wf', weekKey: 'w2', exerciseId: 'f1', name: 'Back Squat',
  }), null);

// volume: warm-ups are counted on their own line, never as working sets
const focus = aggregateMuscleFocus([typed], { now: NOW, windowDays: 30, index });
eq('working-set volume excludes the warm-up', focus.totals.workingSets, 3);
eq('the warm-up is reported on its own line', focus.totals.warmupSets, 1);

// ---------------------------------------------------------------- report
const OUT_DIR = resolve(process.cwd(), 'tmp/records-proof');
mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(resolve(OUT_DIR, 'report.json'), JSON.stringify({
  passed, failures,
  book: {
    matched: [...book.byExercise.values()].map((row) => ({
      exerciseId: row.exerciseId,
      sets: row.sets,
      bestSet: row.bestSet && { kg: row.bestSet.weightKg, reps: row.bestSet.reps },
      oneRepMaxKg: row.oneRepMax?.kg ?? null,
      sessions: row.sessions.map((s) => ({ week: s.weekKey, at: s.at, sets: s.sets })),
    })),
    unmatched: book.unmatched,
  },
}, null, 2));

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
