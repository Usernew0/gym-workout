/**
 * Proof run for the exercise catalogue and body-map aggregation.
 *
 *   npx tsx scripts/exercise-catalog-proof.ts
 *
 * It asserts the behaviour the map and the reference will rely on, then writes a
 * report (`report.json`) and a preview (`preview.html`) so a person can look at the
 * numbers instead of trusting the log. The preview is a verification harness, not a
 * product screen: the map UI is built separately on top of these functions.
 *
 * Nothing here touches Firestore, Supabase or a network. Fixtures only.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { stampPerformedAt } from '../src/lib/setTiming';
import { exportWorkoutPlanToExcelBuffer } from '../src/lib/workoutExcelExport';
import { parseSheetFile } from '../src/lib/sheetParser';
import {
  displayLimits, limitsFromPolicy, localReferencePayload, parseServerReference,
  policyFromApplied, referenceView, sectionForMuscle,
} from '../src/lib/exerciseCatalog/referenceSource';
import { mergeUpdatedWorksheetIntoPlan } from '../src/lib/gymService';
import { resolve } from 'node:path';
import type { ExerciseLogEntry, WorkoutPlan } from '../src/types';
import {
  ANGLE_IDS,
  SAMPLE_VIDEOS,
  SEED_CATALOG,
  aggregateMuscleFocus,
  buildCatalog,
  buildMuscleReference,
  matchExercise,
  muscleAccessView,
  musclesWithReference,
  resolveCatalogAccess,
  reviewEntry,
  selectExercisesForMuscle,
  selectRegionsForMuscle,
} from '../src/lib/exerciseCatalog/index.js';

const NOW = '2026-12-13T10:00:00+02:00';
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(Date.parse(NOW) - days * DAY).toISOString();
const OUT_DIR = resolve(process.cwd(), 'tmp/catalog-proof');

let passed = 0;
const failures: string[] = [];
function check(label: string, condition: boolean, detail?: unknown) {
  if (condition) { passed += 1; return; }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
}
const eq = (label: string, actual: unknown, expected: unknown) =>
  check(label, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });

// ---------------------------------------------------------------- fixtures
const plan = (over: Partial<WorkoutPlan>): WorkoutPlan => ({
  id: 'plan-1', ownerUsername: 'member', title: 'Push Pull Legs', weeks: 4,
  exercises: [], createdBy: 'coach', createdAt: daysAgo(60), ...over,
});

const log = (over: Partial<ExerciseLogEntry>): ExerciseLogEntry => ({ ...over });
const sets = (count: number, weight = '80', reps = '8') =>
  Array.from({ length: count }, (_, i) => ({ setNumber: i + 1, weight, reps, unit: 'kg' as const }));

/** A plan with real session records: the only dates a member-facing headline counts. */
const healthy = plan({
  id: 'plan-4', title: 'Upper Lower', createdAt: daysAgo(30),
  exercises: [
    { id: 'q1', name: 'Barbell Bench Press', day: 'Push' },
    { id: 'q2', name: 'Seated Cable Row', day: 'Pull' },
    { id: 'q3', name: 'Back Squat', day: 'Legs' },
    { id: 'q4', name: 'Lateral Raise', day: 'Push' },
    { id: 'q5', name: 'Lat Pulldown', day: 'Pull' },
  ],
  exerciseLogs: {
    w1: { q1: log({ setEntries: sets(4), updatedAt: daysAgo(16) }), q4: log({ setEntries: sets(3, '12'), updatedAt: daysAgo(16) }) },
    w2: { q2: log({ setEntries: sets(4, '60'), updatedAt: daysAgo(11) }), q5: log({ setEntries: sets(3, '55'), updatedAt: daysAgo(11) }) },
    w3: {
      q3: log({ setEntries: sets(5, '100'), updatedAt: daysAgo(6) }),
      q1: log({ setEntries: sets(3), updatedAt: daysAgo(2) }),
      q4: log({ setEntries: sets(2, '14'), updatedAt: daysAgo(2) }),
    },
  },
  sessions: [
    { id: 'h1', weekKey: 'w1', startedAt: daysAgo(16), day: 'Push' },
    { id: 'h2', weekKey: 'w1', startedAt: daysAgo(18), day: 'Pull' },
    { id: 'h3', weekKey: 'w2', startedAt: daysAgo(11), day: 'Pull' },
    { id: 'h4', weekKey: 'w2', startedAt: daysAgo(9), day: 'Push' },
    { id: 'h5', weekKey: 'w3', startedAt: daysAgo(2), day: 'Push' },
    { id: 'h6', weekKey: 'w3', startedAt: daysAgo(4), day: 'Pull' },
    { id: 'h7', weekKey: 'w3', startedAt: daysAgo(6), day: 'Legs' },
  ],
});

const fixtures: WorkoutPlan[] = [
  plan({
    id: 'plan-1',
    exercises: [
      { id: 'e1', name: 'Barbell Bench Press', day: 'Day 1 - Push' },
      { id: 'e2', name: 'Cable Y-Raise', day: 'Day 1 - Push' },
      { id: 'e3', name: 'Machine Chest Press', day: 'Day 1 - Push' },
      { id: 'e4', name: 'Seated Cable Row', day: 'Day 2 - Pull' },
      { id: 'e5', name: 'Leg Press', day: 'Day 3 - Legs' },
      { id: 'e6', name: 'Barbell Bench Press', day: 'Day 4 - Push B' },
      { id: 'e7', name: 'Leg Press', day: 'Day 3 - Legs' },
    ],
    exerciseLogs: {
      // Old week, last edited 45 days ago, no session: edit-dated only.
      w1: { e1: log({ setEntries: sets(4), updatedAt: daysAgo(45) }) },
      // No edit time, but one session trained that plan week and day 12 days ago.
      w2: { e6: log({ setEntries: sets(2, '85') }) },
      // The current week, never started as a session: edit times only.
      w3: {
        e1: log({ setEntries: sets(3), updatedAt: daysAgo(3) }),
        // Never catalogued: must not colour anything.
        e2: log({ setEntries: sets(4, '10'), updatedAt: daysAgo(3) }),
        // Catalogued but still a draft: off the map, with its own reason.
        e3: log({ setEntries: sets(2, '60'), updatedAt: daysAgo(2) }),
        // Exercise-level log only (no per-set rows): reported, not counted.
        e4: log({ sets: '3', reps: '10', updatedAt: daysAgo(2) }),
        // Two sessions on the same plan week and day: ambiguous, stays undated.
        e5: log({ setEntries: sets(2, '120') }),
        e7: log({ setEntries: sets(2, '130') }),
      },
    },
    sessions: [
      { id: 's1', weekKey: 'w2', startedAt: daysAgo(12), day: 'Day 4 - Push B' },
      { id: 's2', weekKey: 'w3', startedAt: daysAgo(13), day: 'Day 3 - Legs' },
      { id: 's3', weekKey: 'w3', startedAt: daysAgo(12), day: 'Day 3 - Legs' },
    ],
  }),
  // Same plan id again: must be counted once.
  plan({ id: 'plan-1', exercises: [{ id: 'e1', name: 'Barbell Bench Press' }], exerciseLogs: { w1: { e1: log({ setEntries: sets(3), updatedAt: daysAgo(3) }) } } }),
  // A second plan, logged 20 days ago, single week, no session.
  plan({
    id: 'plan-2', title: 'Upper Lower',
    exercises: [{ id: 'u1', name: 'lat pulldown' }],
    exerciseLogs: { w1: { u1: log({ setEntries: sets(3, '55'), updatedAt: daysAgo(20) }) } },
  }),
  // Regression: an old week edited today, with a later week logged 10 days ago.
  plan({
    id: 'plan-3', title: 'Push day', createdAt: daysAgo(90),
    exercises: [{ id: 'p1', name: 'Barbell Bench Press', day: 'Push' }],
    exerciseLogs: {
      w2: { p1: log({ setEntries: sets(5), updatedAt: daysAgo(0.2) }) },
      w3: { p1: log({ setEntries: sets(1), updatedAt: daysAgo(10) }) },
    },
  }),
  healthy,
];

// Session-link qualification: can a log be tied to one session?
const linkPlan = plan({
  id: 'plan-5', title: 'Link check', createdAt: daysAgo(60),
  exercises: [{ id: 'c1', name: 'Standing Calf Raise', day: 'Legs' }],
  exerciseLogs: {
    // Written two hours after the session started: a clean link.
    w1: { c1: log({ setEntries: sets(3, '90'), updatedAt: new Date(Date.parse(daysAgo(5)) + 2 * 3600_000).toISOString() }) },
    // Written three days BEFORE its session started: a later edit of old work, unusable.
    w2: { c1: log({ setEntries: sets(4, '85'), updatedAt: daysAgo(23) }) },
    // Written two days after the session: dated by the session, flagged as a late log.
    w3: { c1: log({ setEntries: sets(2, '95'), updatedAt: daysAgo(1) }) },
  },
  sessions: [
    { id: 'k1', weekKey: 'w1', startedAt: daysAgo(5), endedAt: new Date(Date.parse(daysAgo(5)) + 3600_000).toISOString(), day: 'Legs' },
    { id: 'k2', weekKey: 'w2', startedAt: daysAgo(20), endedAt: new Date(Date.parse(daysAgo(20)) + 3600_000).toISOString(), day: 'Legs' },
    { id: 'k3', weekKey: 'w3', startedAt: daysAgo(3), endedAt: new Date(Date.parse(daysAgo(3)) + 3600_000).toISOString(), day: 'Legs' },
  ],
});

// ---------------------------------------------------------------- catalogue
const index = buildCatalog(SEED_CATALOG);
eq('seed catalogue has no validation issues', index.issues, []);
check('seed covers a useful number of exercises', index.reviewed.length >= 30, index.reviewed.length);
check('seed keeps two drafts off the reviewed set', index.entries.length - index.reviewed.length === 2,
  { entries: index.entries.length, reviewed: index.reviewed.length });

eq('name resolves plainly', matchExercise(index, 'Barbell Bench Press').status, 'matched');
eq('name resolves with odd casing and dashes', matchExercise(index, '  barbell bench-press ').status, 'matched');
eq('name resolves through a list number', matchExercise(index, '1. Barbell Bench Press').status, 'matched');
eq('alias resolves', matchExercise(index, 'BB Bench').status, 'matched');
eq('arabic name resolves', matchExercise(index, 'بنش برس بالبار').status, 'matched');
eq('unknown name stays unmapped', matchExercise(index, 'Cable Y-Raise').status, 'unmapped');
eq('empty name stays unmapped', matchExercise(index, '   ').status, 'unmapped');

const dupes = buildCatalog([
  ...SEED_CATALOG,
  { ...SEED_CATALOG[0], id: 'ex.copy-of-bench', name: { en: 'Barbell Bench Press', ar: 'نسخة' }, sortOrder: 999 },
]);
check('duplicate name is reported', dupes.issues.some((i) => i.code === 'duplicate-name'), dupes.issues);
const badRegion = buildCatalog([
  { ...SEED_CATALOG[0], id: 'ex.bad', primary: { muscle: 'chest', region: 'back-lats' } },
]);
check('region from another muscle is rejected', badRegion.issues.some((i) => i.code === 'region-muscle-mismatch'), badRegion.issues);
const drafted = reviewEntry(SEED_CATALOG[0], { status: 'draft', reviewedBy: 'coach', reviewedAt: daysAgo(1) });
eq('reviewEntry can send an entry back to draft', buildCatalog([drafted]).reviewed.length, 0);

// ---------------------------------------------------------------- aggregation
// Member-facing basis (default): only real session dates count.
const week = aggregateMuscleFocus(fixtures, { now: NOW, windowDays: 7, index });
const month = aggregateMuscleFocus(fixtures, { now: NOW, windowDays: 30, index });
// Diagnostics basis: bounded edit times are counted too.
const gradedWeek = aggregateMuscleFocus(fixtures, { now: NOW, windowDays: 7, index, dateBasis: 'graded' });
const gradedMonth = aggregateMuscleFocus(fixtures, { now: NOW, windowDays: 30, index, dateBasis: 'graded' });

// The headline across every fixture is exactly the session-dated work (the healthy plan).
eq('the member headline counts only session-dated sets', week.totals.workingSets, 10);
eq('and says how many sets were dated from a session', week.totals.datedBySessionSets, 10);
eq('sets with only an edit time are imported, not dated', week.imported.sets, 25);
eq('and none of them is counted as edit-dated', week.totals.editDatedSets, 0);
eq('the 30 day headline is session-dated work only', month.totals.workingSets, 26);
eq('two sessions in one week and day stay undated', week.totals.ambiguousDateSets, 4);
eq('duplicate plan id is counted once', week.inputs.plans, 4);
eq('unstructured sets need a session date too', week.totals.unstructuredSets, 0);
eq('graded diagnostics report the exercise-level log', gradedWeek.totals.unstructuredSets, 3);

// A member whose whole history is legacy (no sessions started) gets an empty map and a
// reason, not a body coloured from edit times.
const legacyOnly = aggregateMuscleFocus(fixtures.filter((p) => p.id !== 'plan-4'), { now: NOW, windowDays: 7, index });
eq('legacy history produces no headline sets', legacyOnly.totals.workingSets, 0);
eq('and the map is empty rather than recoloured', legacyOnly.coverage.confidence, 'none');
eq('and the reason is spelled out', legacyOnly.coverage.reasons.includes('imported-history-has-no-dates'), true);
eq('while the imported sets are still counted as volume', legacyOnly.imported.sets, 25);
eq('and a back-edited old week never enters the window', legacyOnly.totals.outsideWindowSets, 0);

eq('graded diagnostics do count the bounded edit times', gradedWeek.totals.workingSets, 19);
eq('graded diagnostics keep the old weeks out of the window', gradedWeek.totals.outsideWindowSets, 14);
eq('graded diagnostics show the back-edit cap', gradedMonth.totals.clampedSets, 5);

const healthyWeek = aggregateMuscleFocus([healthy], { now: NOW, windowDays: 7, index });
const healthyMonth = aggregateMuscleFocus([healthy], { now: NOW, windowDays: 30, index });
eq('a plan with sessions fills the 7 day map', healthyWeek.totals.workingSets, 10);
eq('and all of it is mapped', healthyWeek.totals.mappedSets, 10);
eq('nothing is excluded when sessions exist', healthyWeek.totals.editDatedSets, 0);
eq('the 30 day window picks up the older weeks', healthyMonth.totals.workingSets, 24);
const chestHealthy = healthyWeek.muscles.find((m) => m.muscle === 'chest')!;
eq('bench press sets land on the chest directly', chestHealthy.direct, 3);
eq('the lower chest is assisting the same movement', chestHealthy.assisted, 0);
eq('chest estimate is direct + weighted assists', chestHealthy.estimated, 3);
const quadsHealthy = healthyWeek.muscles.find((m) => m.muscle === 'quads')!;
eq('squat sets land on the quads', quadsHealthy.direct, 5);
const backHealthy = healthyMonth.muscles.find((m) => m.muscle === 'back')!;
check('30d gives the back its row and pulldown sets', backHealthy.direct > 0, backHealthy);

eq('unmapped names are listed, not guessed', gradedWeek.unmapped.map((u) => u.reason).sort(),
  ['not-in-catalogue', 'pending-review']);
eq('the pending-review row names the draft exercise', gradedWeek.unmapped.find((u) => u.reason === 'pending-review')!.sets, 2);
eq('the uncatalogued row keeps its set count', gradedWeek.unmapped.find((u) => u.reason === 'not-in-catalogue')!.sets, 4);
eq('every counted set is either mapped or listed as unmapped',
  gradedWeek.totals.workingSets - gradedWeek.totals.mappedSets,
  gradedWeek.unmapped.reduce((sum, row) => sum + row.sets, 0));

// The regression the parent asked for: an old week edited today.
const trustWeek = aggregateMuscleFocus(fixtures, { now: NOW, windowDays: 7, index, dateBasis: 'graded', editDatePolicy: 'trust' });
eq('trusting edit times would wrongly pull them into the week',
  trustWeek.muscles.find((m) => m.muscle === 'chest')!.direct, 11);
check('the calendar-clamp option never counts more than the sequence bound',
  aggregateMuscleFocus(fixtures, { now: NOW, windowDays: 7, index, dateBasis: 'graded', editDatePolicy: 'calendar-clamp' }).totals.workingSets
  <= gradedWeek.totals.workingSets, null);

check('low confidence is explained', gradedWeek.coverage.confidence === 'low' && gradedWeek.coverage.reasons.length > 0, gradedWeek.coverage);
eq('the session-only headline never carries a back-edit', week.muscles.find((m) => m.muscle === 'chest')!.direct, 3);
eq('the session-only chest headline is only the session-dated bench work',
  week.muscles.find((m) => m.muscle === 'chest')!.direct, 3);
eq('empty member has no confidence and no colour', aggregateMuscleFocus([], { now: NOW, index }).coverage.confidence, 'none');
check('caveats always ship with the numbers',
  week.caveats.includes('counts-completed-sets-not-activation') &&
  week.caveats.includes('assisting-muscles-are-attribution-not-isolation') &&
  week.caveats.includes('edit-times-are-not-workout-times') &&
  week.caveats.includes('headline-counts-only-session-dated-sets'), week.caveats);
check('every muscle and region is present even at zero',
  week.muscles.length === 14 && week.regions.length === 34, { m: week.muscles.length, r: week.regions.length });
eq('unstructured sets stay out of the count even when the option is on',
  aggregateMuscleFocus(fixtures, { now: NOW, windowDays: 7, index, dateBasis: 'graded', includeUnstructured: true }).totals.workingSets, 19);

// ---------------------------------------------------------------- session link
const link = aggregateMuscleFocus([linkPlan], { now: NOW, windowDays: 30, index });
eq('a log written after its session is linked', link.dateLink.linkedBySession, 5);
eq('a log written before its session is not usable', link.dateLink.contradictedByEdit, 4);
eq('the contradicted sets are imported, not dated', link.imported.sets, 4);
eq('a late log is still dated by the session but counted', link.dateLink.lateLogged, 2);
eq('a week and day with no session is reported', link.dateLink.noSessionForWeekDay, 0);
eq('the uncontradicted, on-time linked sets reach the map', link.totals.workingSets, 3);
const linkWeek = aggregateMuscleFocus([linkPlan], { now: NOW, windowDays: 7, index });
eq('only the recent linked session is in the 7 day window', linkWeek.totals.workingSets, 3);
check('the calves are the muscle credited', (linkWeek.muscles.find((m) => m.muscle === 'calves')?.direct || 0) === 3, null);

// ---------------------------------------------------------------- performedAt
const emptyEntry: ExerciseLogEntry = { setEntries: [{ setNumber: 1, weight: '', reps: '', unit: 'kg' }] };
const firstLog = stampPerformedAt(
  { setEntries: [{ setNumber: 1, weight: '80', reps: '8', unit: 'kg' }] }, emptyEntry, daysAgo(5),
);
eq('a newly logged set is stamped', firstLog.setEntries?.[0].performedAt, daysAgo(5));
const laterEdit = stampPerformedAt(
  { setEntries: [{ setNumber: 1, weight: '85', reps: '8', unit: 'kg', performedAt: firstLog.setEntries![0].performedAt }] },
  firstLog, daysAgo(0.1),
);
eq('an ordinary edit keeps the original performance time', laterEdit.setEntries?.[0].performedAt, daysAgo(5));
const cleared = stampPerformedAt(
  { setEntries: [{ setNumber: 1, weight: '', reps: '', unit: 'kg' }] }, laterEdit, daysAgo(0.05),
);
eq('clearing a set drops its stamp', cleared.setEntries?.[0].performedAt, undefined);
const reEntered = stampPerformedAt(
  { setEntries: [{ setNumber: 1, weight: '85', reps: '8', unit: 'kg' }] }, cleared, daysAgo(0.02),
);
eq('re-entering a cleared set is a new performance', reEntered.setEntries?.[0].performedAt, daysAgo(0.02));
const legacySet = stampPerformedAt(
  { setEntries: [{ setNumber: 1, weight: '80', reps: '8', unit: 'kg' }] },
  { setEntries: [{ setNumber: 1, weight: '80', reps: '8', unit: 'kg' }] }, NOW,
);
eq('a set that already had values without a stamp is never back-filled', legacySet.setEntries?.[0].performedAt, undefined);

const perfPlan = plan({
  id: 'plan-6', title: 'Performed times', createdAt: daysAgo(60),
  exercises: [{ id: 'x1', name: 'Barbell Bench Press', day: 'Push' }],
  exerciseLogs: {
    w1: {
      x1: {
        setEntries: [
          { setNumber: 1, weight: '80', reps: '8', unit: 'kg', performedAt: daysAgo(1) },
          { setNumber: 2, weight: '82.5', reps: '6', unit: 'kg', performedAt: daysAgo(1) },
        ],
        sets: '2', weight: '80', reps: '8', unit: 'kg', updatedAt: daysAgo(40),
      },
    },
  },
  // The stored association would put this week 40 days back; the sets' own times win.
  sessions: [{ id: 'z1', weekKey: 'w1', startedAt: daysAgo(40), endedAt: daysAgo(40), day: 'Push' }],
});
const perfSummary = aggregateMuscleFocus([perfPlan], { now: NOW, windowDays: 7, index });
eq('a recorded performance time wins over the session association', perfSummary.totals.workingSets, 2);
eq('and is counted as a per-set date', perfSummary.totals.datedByPerformedSets, 2);
eq('the old edit time does not move it out of the week', perfSummary.totals.outsideWindowSets, 0);
eq('the chest gets those sets', perfSummary.muscles.find((m) => m.muscle === 'chest')!.direct, 2);

const lateExcluded = aggregateMuscleFocus([linkPlan], { now: NOW, windowDays: 7, index });
eq('late-logged sets are excluded from the dated headline by default', lateExcluded.totals.lateLoggedSets, 2);
eq('and the headline keeps only the uncontradicted session sets', lateExcluded.totals.workingSets, 3);
const lateIncluded = aggregateMuscleFocus([linkPlan], { now: NOW, windowDays: 7, index, lateLoggedPolicy: 'include' });
eq('a caller can include them, still reported', [lateIncluded.totals.workingSets, lateIncluded.totals.lateLoggedSets], [5, 2]);

// Dates from association never read as high confidence; stamped sets can.
check('association-only dates never read as high confidence',
  healthyMonth.coverage.confidence !== 'high' &&
  healthyMonth.coverage.reasons.includes('dates-are-session-associations'),
  { confidence: healthyMonth.coverage.confidence, reasons: healthyMonth.coverage.reasons });

const stampedPlan = plan({
  id: 'plan-stamped', title: 'Stamped', createdAt: daysAgo(20),
  exercises: [
    { id: 't1', name: 'Barbell Bench Press', day: 'Push' },
    { id: 't2', name: 'Seated Cable Row', day: 'Pull' },
    { id: 't3', name: 'Back Squat', day: 'Legs' },
  ],
  exerciseLogs: {
    w1: {
      t1: { setEntries: sets(4).map((x, i) => ({ ...x, performedAt: daysAgo(2 + i * 0.01) })), updatedAt: daysAgo(2) },
      t2: { setEntries: sets(4, '60').map((x, i) => ({ ...x, performedAt: daysAgo(3 + i * 0.01) })), updatedAt: daysAgo(3) },
      t3: { setEntries: sets(4, '100').map((x, i) => ({ ...x, performedAt: daysAgo(5 + i * 0.01) })), updatedAt: daysAgo(5) },
    },
    w2: {
      t1: { setEntries: sets(3).map((x, i) => ({ ...x, performedAt: daysAgo(9 + i * 0.01) })), updatedAt: daysAgo(9) },
      t2: { setEntries: sets(3, '62').map((x, i) => ({ ...x, performedAt: daysAgo(10 + i * 0.01) })), updatedAt: daysAgo(10) },
      t3: { setEntries: sets(3, '105').map((x, i) => ({ ...x, performedAt: daysAgo(12 + i * 0.01) })), updatedAt: daysAgo(12) },
    },
  },
  sessions: [{ id: 'st1', weekKey: 'w1', startedAt: daysAgo(2), day: 'Push' }],
});
const stampedMonth = aggregateMuscleFocus([stampedPlan], { now: NOW, windowDays: 30, index });
eq('stamped sets are dated from their own times', stampedMonth.totals.datedByPerformedSets, 21);
eq('and nothing is excluded', [stampedMonth.totals.editDatedSets, stampedMonth.totals.lateLoggedSets], [0, 0]);
eq('so the confidence can be high', stampedMonth.coverage.confidence, 'high');
check('and no association reason is reported',
  !stampedMonth.coverage.reasons.includes('dates-are-session-associations'), stampedMonth.coverage.reasons);

// Export -> parse round trip keeps the performance times.
const rtPlan = plan({
  id: 'plan-rt', title: 'Round trip', weeks: 1, createdAt: daysAgo(10),
  exercises: [{ id: 'r1', name: 'Barbell Bench Press', day: 'Push' }],
  exerciseLogs: {
    w1: {
      r1: {
        sets: '2', weight: '80', reps: '8', unit: 'kg', updatedAt: daysAgo(2),
        setEntries: [
          { setNumber: 1, weight: '80', reps: '8', unit: 'kg', performedAt: daysAgo(2) },
          { setNumber: 2, weight: '82.5', reps: '6', unit: 'kg', performedAt: daysAgo(2) },
        ],
      },
    },
  },
});
const exported = await exportWorkoutPlanToExcelBuffer(rtPlan);
const roundTripFile = new File([exported.buffer], exported.filename);
const parsedRows = await parseSheetFile(roundTripFile);
const stamps: string[] = [];
const collect = (value: unknown) => {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) { value.forEach(collect); return; }
  const record = value as Record<string, unknown>;
  if (typeof record.performedAt === 'string') stamps.push(record.performedAt);
  Object.values(record).forEach(collect);
};
collect(parsedRows);
eq('the exported sheet carries both performance times', stamps.length, 2);
check('and the import reads them back unchanged', stamps.every((stamp) => stamp === daysAgo(2)), stamps);

// An ordinary edit and a re-import on a set that already carries its time.
const storedPlan = plan({
  id: 'plan-merge', title: 'Merge', weeks: 2, createdAt: daysAgo(30),
  exercises: [{ id: 'm1', name: 'Barbell Bench Press', day: 'Push', sets: '2', reps: '8' }],
  exerciseLogs: {
    w1: {
      m1: {
        sets: '2', weight: '80', reps: '8', unit: 'kg', updatedAt: daysAgo(20),
        setEntries: [
          { setNumber: 1, weight: '80', reps: '8', unit: 'kg', performedAt: daysAgo(20) },
          { setNumber: 2, weight: '80', reps: '8', unit: 'kg', performedAt: daysAgo(20) },
        ],
      },
    },
  },
});
const imported = mergeUpdatedWorksheetIntoPlan(storedPlan, {
  exercises: [{
    id: 'm1', name: 'Barbell Bench Press', day: 'Push', sets: '2',
    weeklyLogs: {
      1: {
        weekNumber: 1,
        entries: [
          // A sheet that carries a different time must not overwrite the stored one.
          { setNumber: 1, weight: '90', reps: '5', unit: 'kg', performedAt: daysAgo(1) },
          // A sheet without a time must not clear or invent one either.
          { setNumber: 2, weight: '92.5', reps: '4', unit: 'kg' },
        ],
      },
    },
  }],
});
const mergedSets = imported.exerciseLogs?.w1?.m1?.setEntries || [];
eq('the stored performance time wins over an imported one', mergedSets[0]?.performedAt, daysAgo(20));
eq('an import never overwrites a member-logged value without an explicit replace', mergedSets[0]?.weight, '80');
eq('a set imported without a time keeps the stored one', mergedSets[1]?.performedAt, daysAgo(20));
eq('and keeps its own value', mergedSets[1]?.weight, '80');

const replaced = mergeUpdatedWorksheetIntoPlan(storedPlan, {
  replaceExistingWeekLogs: true,
  exercises: [{
    id: 'm1', name: 'Barbell Bench Press', day: 'Push', sets: '2',
    weeklyLogs: {
      1: {
        weekNumber: 1,
        entries: [
          { setNumber: 1, weight: '90', reps: '5', unit: 'kg', performedAt: daysAgo(1) },
          { setNumber: 2, weight: '92.5', reps: '4', unit: 'kg' },
        ],
      },
    },
  }],
});
const replacedSets = replaced.exerciseLogs?.w1?.m1?.setEntries || [];
eq('an explicit replace does take the sheet value', replacedSets[0]?.weight, '90');
eq('but never rewrites when the set was performed', replacedSets[0]?.performedAt, daysAgo(20));
eq('and still keeps a time the sheet omitted', replacedSets[1]?.performedAt, daysAgo(20));

// Round trip beyond the fixture: three weeks, RPE/RIR columns, a gap in the middle.
const rt3 = plan({
  id: 'plan-rt3', title: 'Round trip three weeks', weeks: 3, createdAt: daysAgo(30),
  hasRpeColumn: true, hasRirColumn: true,
  exercises: [{ id: 'r2', name: 'Back Squat', day: 'Legs', sets: '3', reps: '5' }],
  exerciseLogs: {
    w1: {
      r2: {
        sets: '3', weight: '100', reps: '5', unit: 'kg', updatedAt: daysAgo(10),
        setEntries: [
          { setNumber: 1, weight: '100', reps: '5', unit: 'kg', rpe: '8', performedAt: daysAgo(10) },
          { setNumber: 2, weight: '', reps: '', unit: 'kg' },
          { setNumber: 3, weight: '105', reps: '5', unit: 'kg', rpe: '9', performedAt: daysAgo(10.02) },
        ],
      },
    },
    w3: {
      r2: {
        sets: '3', weight: '110', reps: '5', unit: 'kg', updatedAt: daysAgo(3),
        setEntries: [
          { setNumber: 1, weight: '110', reps: '5', unit: 'kg', rir: '2', performedAt: daysAgo(3) },
          { setNumber: 2, weight: '110', reps: '5', unit: 'kg', rir: '1', performedAt: daysAgo(3.01) },
          { setNumber: 3, weight: '110', reps: '4', unit: 'kg', rir: '0', performedAt: daysAgo(3.02) },
        ],
      },
    },
  },
});
const rt3Export = await exportWorkoutPlanToExcelBuffer(rt3);
const rt3Rows = await parseSheetFile(new File([rt3Export.buffer], rt3Export.filename));
const rt3Stamps: string[] = [];
const collect3 = (value: unknown) => {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) { value.forEach(collect3); return; }
  const record = value as Record<string, unknown>;
  if (typeof record.performedAt === 'string') rt3Stamps.push(record.performedAt);
  Object.values(record).forEach(collect3);
};
collect3(rt3Rows);
const expectedStamps = [daysAgo(10), daysAgo(10.02), daysAgo(3), daysAgo(3.01), daysAgo(3.02)].sort();
eq('three-week round trip keeps every stamp', rt3Stamps.slice().sort(), expectedStamps);
check('the empty set in the middle exports no time', !rt3Stamps.includes(''), rt3Stamps);

// ---------------------------------------------------------------- reference
const chestRef = buildMuscleReference(index, 'chest', resolveCatalogAccess({}));
eq('chest reference groups by region in vocabulary order', chestRef.regions.map((r) => r.region),
  ['chest-upper', 'chest-mid', 'chest-lower']);
check('every chest exercise appears exactly once',
  new Set(chestRef.regions.flatMap((r) => r.angles.flatMap((a) => a.exercises.map((e) => e.id)))).size === chestRef.totalExercises,
  chestRef.totalExercises);
check('angles are grouped and ordered', chestRef.regions.every((r) =>
  r.angles.every((a, i) => i === 0 || ANGLE_IDS.indexOf(r.angles[i - 1].angle) < ANGLE_IDS.indexOf(a.angle))), chestRef.regions);
check('a draft entry never reaches the reference',
  !chestRef.regions.some((r) => r.angles.some((a) => a.exercises.some((e) => e.id === 'ex.machine-chest-press'))), null);
const bicepsRef = buildMuscleReference(index, 'biceps', resolveCatalogAccess({}));
const rowInBiceps = bicepsRef.regions.flatMap((r) => r.angles.flatMap((a) => a.exercises))
  .find((e) => e.id === 'ex.barbell-row');
check('an assisting exercise appears under the muscle it assists', Boolean(rowInBiceps) && rowInBiceps!.primaryForMuscle === false, rowInBiceps);
const cappedRef = buildMuscleReference(index, 'chest', resolveCatalogAccess({ packageLimits: { regionsPerMuscle: 2, exercisesPerMuscle: 3 } }));
eq('a region cap hides the rest of the regions and says how many', cappedRef.regions.map((r) => r.region), ['chest-upper', 'chest-mid']);
check('the region cap reports the exercises it hid', cappedRef.hiddenByRegionCap >= 1, cappedRef.hiddenByRegionCap);
check('the exercise cap is reported too', cappedRef.totalExercises <= 3 && cappedRef.hiddenByExerciseCap >= 0, cappedRef);
eq('a capped reference still shows only reviewed entries',
  cappedRef.regions.flatMap((r) => r.angles.flatMap((a) => a.exercises)).every((e) => index.byId.get(e.id)!.review.status === 'reviewed'), true);
eq('videos are exposed as slots, not content', chestRef.regions[0].angles[0].exercises[0].videoSlots,
  resolveCatalogAccess({}).limits.videosPerExercise);
check('muscles with nothing reviewed are left out of the reference list',
  !musclesWithReference(index, resolveCatalogAccess({})).some((s) => s.muscle === 'neck'), null);

// ---------------------------------------------------------------- sample videos
const videoEntries = Object.entries(SAMPLE_VIDEOS);
check('every sample video points at a catalogue entry', videoEntries.every(([id]) => index.byId.has(id)),
  videoEntries.map(([id]) => id).filter((id) => !index.byId.has(id)));
check('every sample video is a youtube watch link', videoEntries.every(([, clips]) =>
  clips.every((clip) => /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{6,}$/.test(clip.url))), null);
check('sample videos are marked as samples and dated', videoEntries.every(([, clips]) =>
  clips.every((clip) => clip.sample === true && /^\d{4}-\d{2}-\d{2}$/.test(clip.checkedAt))), null);
check('sample videos only cover reviewed exercises', videoEntries.every(([id]) =>
  index.byId.get(id)!.review.status === 'reviewed'), null);

// ---------------------------------------------------------------- reference source seam
const requestedLimits = { regionsPerMuscle: 3, exercisesPerMuscle: 5, videosPerExercise: 2 };
const serverLimits = { regionsPerMuscle: 1, exercisesPerMuscle: 2, videosPerExercise: 1 };
eq('the applied limits win when they are tighter', displayLimits(requestedLimits, serverLimits), serverLimits);
eq('a looser applied limit is not widened by the request',
  displayLimits({ regionsPerMuscle: 1, exercisesPerMuscle: 2, videosPerExercise: 1 }, requestedLimits),
  { regionsPerMuscle: 1, exercisesPerMuscle: 2, videosPerExercise: 1 });
const localFor = () => localReferencePayload(index, resolveCatalogAccess({ packageLimits: serverLimits }));
const forbidden = referenceView({ entitlementEnabled: true, response: { status: 403 }, local: localFor });
eq('a 403 closes the surface', forbidden.status, 'closed');
eq('with the same closed reason shape the entitlement uses', forbidden.status === 'closed' ? forbidden.reason : '', 'forbidden');
const disabled = referenceView({ entitlementEnabled: false, response: null, local: localFor });
eq('a disabled entitlement closes it too', disabled.status === 'closed' ? disabled.reason : '', 'entitlement');
const failedFetch = referenceView({ entitlementEnabled: true, response: { status: 500 }, local: localFor });
eq('a failed request falls back to the local bundle', failedFetch.status === 'open' ? failedFetch.payload.source : '', 'local');
eq('and the fallback is cut by the same limits',
  failedFetch.status === 'open' ? failedFetch.payload.applied.limits : null, serverLimits);
const parsedBody = parseServerReference({
  success: true,
  muscle: 'chest',
  section: { muscle: 'chest', regions: [], totalExercises: 0, hiddenByRegionCap: 0, hiddenByExerciseCap: 0, capped: false, source: 'default' },
  applied: { limits: serverLimits, source: 'package' },
});
eq('a well-shaped body maps to the payload shape', parsedBody?.applied.limits, serverLimits);
eq('and keeps the source the server named', parsedBody?.applied.source, 'package');
eq('a server answer is used as it came', parsedBody?.source, 'server');
const served = referenceView({ entitlementEnabled: true, response: { status: 200, payload: parsedBody! }, local: () => localReferencePayload(index, resolveCatalogAccess({})) });
eq('and the view serves it, not the bundle', served.status === 'open' ? served.payload.source : '', 'server');
eq('an unknown body is not mistaken for a server answer', parseServerReference({ hello: 'world' }), null);
eq('a policy built from applied limits cuts locally to the same numbers',
  limitsFromPolicy(policyFromApplied(serverLimits)), serverLimits);

// The endpoint's captured bodies (docs/catalogue-api.md), bound to the adapter.
const capturedCapped = {
  success: true,
  muscle: 'chest',
  section: {
    muscle: 'chest',
    label: { en: 'Chest', ar: 'الصدر' },
    labelKey: 'catalog.muscle.chest',
    bodyView: 'front',
    regions: [{
      region: 'chest-upper',
      label: { en: 'Upper chest', ar: 'أعلى الصدر' },
      labelKey: 'catalog.region.chest-upper',
      angles: [{
        angle: 'incline',
        label: { en: 'Incline', ar: 'مائل لأعلى' },
        exercises: [{
          id: 'ex.incline-barbell-bench-press',
          name: { en: 'Incline Barbell Bench Press', ar: 'بنش برس مائل بالبار' },
          region: 'chest-upper', angle: 'incline', pattern: 'press', equipment: 'barbell',
          primaryForMuscle: true, videoSlots: 1,
        }],
      }],
      exerciseCount: 1,
    }],
    hiddenByRegionCap: 1,
    hiddenByExerciseCap: 3,
    totalExercises: 3,
    capped: true,
    source: 'package',
  },
  applied: {
    limits: { regionsPerMuscle: 2, exercisesPerMuscle: 3, videosPerExercise: 1 },
    source: 'package',
    packageId: 'capped',
  },
};
const capturedUncapped = {
  success: true,
  muscle: 'chest',
  section: {
    ...capturedCapped.section,
    hiddenByRegionCap: 0,
    hiddenByExerciseCap: 0,
    totalExercises: 7,
    capped: false,
    source: 'default',
  },
  applied: {
    limits: { regionsPerMuscle: null, exercisesPerMuscle: null, videosPerExercise: null },
    source: 'default',
    packageId: 'legacy_full',
  },
};

const parsedCapped = parseServerReference(capturedCapped);
eq('the captured capped body parses', Boolean(parsedCapped), true);
eq('applied limits come from the body', parsedCapped?.applied.limits, { regionsPerMuscle: 2, exercisesPerMuscle: 3, videosPerExercise: 1 });
eq('applied source and package come from the body', [parsedCapped?.applied.source, parsedCapped?.applied.packageId], ['package', 'capped']);
eq('the section keeps its muscle and counts',
  [parsedCapped?.sections[0].muscle, parsedCapped?.sections[0].totalExercises, parsedCapped?.sections[0].hiddenByExerciseCap],
  ['chest', 3, 3]);
eq('the row keeps its identity and video slots',
  parsedCapped?.sections[0].regions[0].angles[0].exercises[0],
  capturedCapped.section.regions[0].angles[0].exercises[0]);
eq('a section is addressable by muscle', sectionForMuscle(parsedCapped!, 'chest')?.muscle, 'chest');
eq('and is absent for another muscle', sectionForMuscle(parsedCapped!, 'back'), null);

const parsedUncapped = parseServerReference(capturedUncapped);
eq('an uncapped body reports null, never the request number', parsedUncapped?.applied.limits,
  { regionsPerMuscle: null, exercisesPerMuscle: null, videosPerExercise: null });
eq('and keeps the legacy package id', parsedUncapped?.applied.packageId, 'legacy_full');
eq('its rows are uncapped', parsedUncapped?.sections[0].regions[0].angles[0].exercises[0].videoSlots, 1);

eq('a 403 body parses to nothing', parseServerReference({ success: false, error: 'The exercise reference is not part of your package.', code: 'reference_closed' }), null);
eq('a 401 body parses to nothing', parseServerReference({ success: false, error: 'Unauthorized' }), null);
eq('a 400 body parses to nothing', parseServerReference({ success: false, error: 'Unknown muscle.', code: 'unknown_muscle' }), null);
const serverRequest = { regionsPerMuscle: 99, exercisesPerMuscle: 99, videosPerExercise: 99 };
eq('a screen asking for 99 still shows what the server applied',
  displayLimits(serverRequest, parsedCapped!.applied.limits), { regionsPerMuscle: 2, exercisesPerMuscle: 3, videosPerExercise: 1 });
const unauthorized = referenceView({ entitlementEnabled: true, response: { status: 401 }, local: localFor });
eq('a 401 falls back to the bundle rather than claiming the surface is closed',
  unauthorized.status === 'open' ? unauthorized.payload.source : '', 'local');
const unknownMuscle = referenceView({ entitlementEnabled: true, response: { status: 400 }, local: localFor });
eq('a 400 falls back too', unknownMuscle.status === 'open' ? unknownMuscle.payload.source : '', 'local');

// ---------------------------------------------------------------- package caps
const packagePolicy = resolveCatalogAccess({ packageId: 'silver', packageLimits: { regionsPerMuscle: 2, exercisesPerMuscle: 2, videosPerExercise: 1 } });
const overridePolicy = resolveCatalogAccess({
  packageId: 'silver',
  packageLimits: { regionsPerMuscle: 2, exercisesPerMuscle: 2 },
  memberOverride: { regionsPerMuscle: 3, exercisesPerMuscle: 5 },
  memberUsername: 'member',
});
const noPolicy = resolveCatalogAccess({});
const zeroPolicy = resolveCatalogAccess({ packageLimits: { regionsPerMuscle: 0, exercisesPerMuscle: 0 } });

eq('a cap of two regions shows two', selectRegionsForMuscle('chest', packagePolicy).map((r) => r.id),
  ['chest-upper', 'chest-mid']);
eq('the same cap shows the same regions on the next read',
  selectRegionsForMuscle('chest', packagePolicy).map((r) => r.id), ['chest-upper', 'chest-mid']);
eq('a cap of two exercises shows two, in catalogue order',
  selectExercisesForMuscle(index, 'chest', packagePolicy).map((e) => e.id),
  ['ex.barbell-bench-press', 'ex.incline-barbell-bench-press']);
eq('no package means everything', selectRegionsForMuscle('chest', noPolicy).length, 3);
eq('a cap of zero shows none', selectRegionsForMuscle('chest', zeroPolicy).length, 0);
eq('a member override replaces the package cap', selectRegionsForMuscle('chest', overridePolicy).length, 3);
eq('the policy says where it came from', [packagePolicy.source, overridePolicy.source, noPolicy.source],
  ['package', 'member-override', 'default']);
const view = muscleAccessView(index, 'chest', packagePolicy);
check('the view reports what the cap hides', view.capped && view.hiddenRegions === 1 && view.hiddenExercises >= 3, view);
check('caps never touch unreviewed entries',
  selectExercisesForMuscle(index, 'chest', noPolicy).every((e) => e.review.status === 'reviewed'), null);

// ---------------------------------------------------------------- artefacts
const summary = (s: typeof week) => ({
  windowDays: s.windowDays,
  totals: s.totals,
  coverage: s.coverage,
  muscles: s.muscles.map((m) => ({ muscle: m.muscle, direct: m.direct, assisted: m.assisted, estimated: m.estimated, share: m.share })),
  regions: s.regions.filter((r) => r.estimated > 0).map((r) => ({ region: r.region, estimated: r.estimated })),
  unmapped: s.unmapped,
});

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(resolve(OUT_DIR, 'report.json'), JSON.stringify({
  generatedAt: new Date().toISOString(),
  now: NOW,
  passed,
  failures,
  catalog: {
    entries: index.entries.length,
    reviewed: index.reviewed.length,
    drafts: index.entries.filter((e) => e.review.status !== 'reviewed').map((e) => e.id),
    issues: index.issues,
  },
  windows: { week: summary(week), month: summary(month) },
  access: { chestUnderSilver: { regions: view.regions.map((r) => r.id), exercises: view.exercises.map((e) => e.id), hiddenRegions: view.hiddenRegions, hiddenExercises: view.hiddenExercises } },
  reference: {
    chest: chestRef.regions.map((r) => ({ region: r.region, angles: r.angles.map((a) => ({ angle: a.angle, exercises: a.exercises.map((e) => e.id) })) })),
    cappedChest: { regions: cappedRef.regions.map((r) => r.region), hiddenByRegionCap: cappedRef.hiddenByRegionCap, hiddenByExerciseCap: cappedRef.hiddenByExerciseCap },
  },
}, null, 2));

const bar = (value: number, max: number) => {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return `<div class="track"><div class="fill" style="width:${pct}%"></div><span>${value}</span></div>`;
};
const rows = (s: typeof week) => {
  const max = Math.max(1, ...s.muscles.map((m) => m.estimated));
  return s.muscles.filter((m) => m.estimated > 0)
    .map((m) => `<tr><td>${m.label.en}<span class="ar">${m.label.ar}</span></td><td>${bar(m.estimated, max)}</td><td class="num">${m.direct}</td><td class="num">${m.assisted}</td></tr>`)
    .join('');
};

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Exercise catalogue proof</title>
<style>
:root{color-scheme:dark}
body{margin:0;background:#0b0b0c;color:#f2f2f2;font:14px/1.45 -apple-system,Segoe UI,Roboto,Arial,sans-serif;padding:24px}
h1{font-size:19px;margin:0 0 2px} h2{font-size:14px;margin:22px 0 8px;color:#9be7a8;text-transform:uppercase;letter-spacing:.06em}
.sub{color:#9a9a9a;font-size:12px;margin-bottom:14px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:18px}
@media (max-width:820px){.grid{grid-template-columns:1fr}}
.card{background:#141416;border:1px solid #26262a;border-radius:14px;padding:14px}
table{width:100%;border-collapse:collapse;font-size:12.5px} th{text-align:left;color:#8b8b8b;font-weight:600;padding:4px 6px;border-bottom:1px solid #26262a}
td{padding:5px 6px;border-bottom:1px solid #1d1d20;vertical-align:middle} .num{text-align:right;font-variant-numeric:tabular-nums;color:#c9c9c9}
.ar{display:block;color:#7d7d7d;font-size:11px;direction:rtl}
.track{position:relative;background:#1e1e22;border-radius:6px;height:16px;min-width:90px} .fill{position:absolute;inset:0 auto 0 0;background:linear-gradient(90deg,#2f8f4e,#68d391);border-radius:6px}
.track span{position:absolute;right:5px;top:0;font-size:11px;line-height:16px;color:#e6e6e6}
.badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;background:#3a2a12;color:#f0c27b;border:1px solid #5a411a}
.ok{background:#12301c;color:#8ce0a5;border-color:#1e4a2d}
.meta{display:flex;gap:8px;flex-wrap:wrap;margin:6px 0 0}
.kv{font-size:12px;color:#a9a9a9} .kv b{color:#fff;font-weight:600}
ul{margin:6px 0 0 16px;padding:0;font-size:12px;color:#b9b9b9} li{margin:2px 0}
code{background:#1e1e22;padding:1px 5px;border-radius:4px;font-size:11.5px}
</style></head><body>
<h1>Exercise catalogue and body map: verification harness</h1>
<div class="sub">Fixture data only, no member records. Not a product screen: the map UI is built on these functions separately. Now = ${NOW}</div>
<div class="meta">
  <span class="badge ${failures.length ? '' : 'ok'}">${failures.length ? `${failures.length} failing` : `${passed} checks passed`}</span>
  <span class="kv">catalogue: <b>${index.entries.length}</b> entries, <b>${index.reviewed.length}</b> reviewed, <b>${index.entries.length - index.reviewed.length}</b> draft</span>
  <span class="kv">drafts stay off the map: <code>machine-chest-press</code>, <code>cable-pullover</code></span>
</div>
<div class="grid" style="margin-top:16px">
  <div class="card"><h2 style="margin-top:0">Last 7 days</h2>
    <div class="kv">${week.totals.workingSets} working sets, ${week.totals.mappedSets} mapped, ${week.totals.undatedSets} undated, ${week.totals.unstructuredSets} exercise-level only</div>
    <div class="kv">dated from a session: <b>${week.totals.datedBySessionSets}</b> · from an edit: <b>${week.totals.datedByEditSets}</b> · edits capped at their week: <b>${week.totals.clampedSets}</b></div>
    <table><thead><tr><th>Muscle</th><th>Estimated sets</th><th>Direct</th><th>Assist</th></tr></thead><tbody>${rows(week)}</tbody></table>
    <div class="kv">${week.muscles.filter((m) => m.estimated === 0).length} muscles had no logged sets in this window and stay uncoloured.</div>
  </div>
  <div class="card"><h2 style="margin-top:0">Last 30 days</h2>
    <div class="kv">${month.totals.workingSets} working sets, ${month.totals.mappedSets} mapped, confidence <b>${month.coverage.confidence}</b></div>
    <div class="kv">dated from a session: <b>${month.totals.datedBySessionSets}</b> · from an edit: <b>${month.totals.datedByEditSets}</b> · edits capped at their week: <b>${month.totals.clampedSets}</b></div>
    <table><thead><tr><th>Muscle</th><th>Estimated sets</th><th>Direct</th><th>Assist</th></tr></thead><tbody>${rows(month)}</tbody></table>
    <div class="kv">${month.muscles.filter((m) => m.estimated === 0).length} muscles had no logged sets in this window and stay uncoloured.</div>
  </div>
</div>
<div class="grid">
  <div class="card"><h2 style="margin-top:0">Off the map, and why</h2>
    <table><thead><tr><th>Exercise</th><th>Sets</th><th>Reason</th></tr></thead><tbody>
    ${week.unmapped.map((u) => `<tr><td>${u.name}</td><td class="num">${u.sets}</td><td>${u.reason}</td></tr>`).join('')}
    </tbody></table>
    <ul><li>No name guessing: a name the catalogue has not reviewed is reported here and colours nothing.</li>
    <li>Assisting sets count ${week.inputs.secondaryWeight} of a set, a bookkeeping weight, not a measurement.</li></ul>
  </div>
  <div class="card"><h2 style="margin-top:0">Package caps (chest, cap of 2)</h2>
    <div class="kv">regions shown: ${view.regions.map((r) => r.id).join(', ')}</div>
    <div class="kv">regions hidden: <b>${view.hiddenRegions}</b>, exercises hidden: <b>${view.hiddenExercises}</b></div>
    <div class="kv">exercises shown: ${view.exercises.map((e) => e.name.en).join(' | ')}</div>
    <ul><li>The same cap always shows the same entries; opening or refreshing consumes nothing.</li>
    <li>Draft entries never appear, capped or not.</li></ul>
  </div>
</div>
<div class="card" style="margin-top:18px"><h2 style="margin-top:0">Reference: chest, by region then angle</h2>
<div class="kv">same reviewed catalogue, same caps. ${chestRef.totalExercises} exercises across ${chestRef.regions.length} regions.</div>
${chestRef.regions.map((r) => `<div style="margin-top:8px"><b>${r.label.en}</b> <span class="ar" style="display:inline;direction:rtl">${r.label.ar}</span>
<table><tbody>${r.angles.map((a) => `<tr><td style="width:120px">${a.label.en}</td><td>${a.exercises.map((e) => `${e.name.en}${e.primaryForMuscle ? '' : ' <span class="badge" style="font-size:10px">assists</span>'}`).join(', ')}</td></tr>`).join('')}</tbody></table></div>`).join('')}
<div class="kv" style="margin-top:8px">with a cap of 2 regions: ${cappedRef.regions.map((r) => r.region).join(', ')} · hidden regions: <b>${cappedRef.hiddenByRegionCap}</b> · hidden exercises: <b>${cappedRef.hiddenByExerciseCap}</b></div>
</div>
<div class="card" style="margin-top:18px"><h2 style="margin-top:0">Caveats that ship with the numbers</h2>
<ul>${week.caveats.map((c) => `<li><code>${c}</code></li>`).join('')}</ul></div>
</body></html>`;
writeFileSync(resolve(OUT_DIR, 'preview.html'), html);

console.log(`checks passed: ${passed}`);
if (failures.length) {
  console.log(`FAILURES (${failures.length}):`);
  failures.forEach((f) => console.log(` - ${f}`));
  process.exitCode = 1;
}
console.log(`artefacts: ${OUT_DIR}/report.json, ${OUT_DIR}/preview.html`);
