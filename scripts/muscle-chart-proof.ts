/**
 * Proof run for the sets-per-muscle chart rows (B1).
 *
 *   npx tsx scripts/muscle-chart-proof.ts
 *
 * The chart must read muscles from the catalogue, sort by work, drop empty muscles rather
 * than draw zero bars, and report the sets it could not attribute instead of hiding them.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { WorkoutPlan } from '../src/types';
import { aggregateMuscleFocus, buildCatalog, SEED_CATALOG } from '../src/lib/exerciseCatalog/index.js';
import { matchExercise } from '../src/lib/exerciseCatalog/catalog.js';
import { musclesWithReference } from '../src/lib/exerciseCatalog/reference.js';
import { resolveCatalogAccess } from '../src/lib/exerciseCatalog/access.js';
import { MUSCLES } from '../src/lib/exerciseCatalog/taxonomy.js';
import { buildMuscleChartRows, chartConfidence, chartEvidence, chartValueLabel, muscleChartIsEmpty, unattributedSets, unmappedLines } from '../src/lib/muscleChart';
import { phraseForCount } from '../src/lib/counts';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) { passed += 1; return; }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};
const eq = (label: string, actual: unknown, expected: unknown) =>
  check(label, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });

const NOW = '2026-12-13T10:00:00+02:00';
const daysAgo = (days: number) => new Date(Date.parse(NOW) - days * 86400000).toISOString();
const index = buildCatalog(SEED_CATALOG);

const set = (setNumber: number, weight: string, reps: string, extra: Record<string, unknown> = {}) =>
  ({ setNumber, weight, reps, unit: 'kg' as const, ...extra });

const plan: WorkoutPlan = {
  id: 'plan-chart', ownerUsername: 'member', title: 'Upper', weeks: 2,
  exercises: [
    { id: 'a', name: 'Barbell Bench Press', day: 'Push' },
    { id: 'b', name: 'Cable Lateral Raise', day: 'Push' },
    { id: 'c', name: 'Exercise Nobody Reviewed', day: 'Push' },
  ],
  exerciseLogs: {
    w1: {
      a: { setEntries: [set(1, '80', '8'), set(2, '80', '8'), set(3, '80', '8')], updatedAt: daysAgo(6) },
      b: { setEntries: [set(1, '12', '15')], updatedAt: daysAgo(6) },
      c: { setEntries: [set(1, '50', '10'), set(2, '50', '10')], updatedAt: daysAgo(6) },
    },
  },
  sessions: [{ id: 's1', weekKey: 'w1', startedAt: daysAgo(6), day: 'Push' }],
  createdBy: 'coach', createdAt: daysAgo(30),
};

const summary = aggregateMuscleFocus([plan], { now: NOW, windowDays: 30, index });
const rows = buildMuscleChartRows(summary, 'en');
const rowsAr = buildMuscleChartRows(summary, 'ar');

check('the chart has rows', rows.length > 0, rows);
check('the rows are sorted by the work they hold, heaviest first',
  rows.every((row, i) => i === 0 || rows[i - 1].sets >= row.sets), rows.map((row) => [row.id, row.sets]));
const chestRow = rows.find((row) => row.id === 'chest');
check('the chest row holds the bench work', (chestRow?.sets || 0) >= 3, chestRow);
check('every label comes from the catalogue in the asked language',
  rowsAr.every((row, i) => row.id === rows[i].id && typeof row.label === 'string' && row.label.length > 0), rowsAr);
check('the Arabic labels are Arabic, not the English fallback',
  rowsAr.some((row) => /[\u0600-\u06FF]/.test(row.label)), rowsAr);
check('no row is drawn with zero sets', rows.every((row) => row.sets > 0), rows);
eq('the top cap is respected', buildMuscleChartRows(summary, 'en', 1).length, 1);
eq('sets the catalogue cannot attribute are counted separately', unattributedSets(summary), 2);
eq('an empty window draws no bars', buildMuscleChartRows(null, 'en'), []);
check('and it reports itself empty', muscleChartIsEmpty([]));
// The unknown exercise must not add anything to any muscle: the same plan without it must
// give exactly the same rows.
const withoutUnknown: WorkoutPlan = {
  ...plan,
  exercises: plan.exercises.filter((ex) => ex.id !== 'c'),
  exerciseLogs: { w1: { a: plan.exerciseLogs!.w1.a, b: plan.exerciseLogs!.w1.b } },
};
eq('an exercise the catalogue has never seen adds nothing to any muscle row',
  buildMuscleChartRows(aggregateMuscleFocus([withoutUnknown], { now: NOW, windowDays: 30, index }), 'en'), rows);

const OUT_DIR = resolve(process.cwd(), 'tmp/muscle-chart-proof');
mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(resolve(OUT_DIR, 'report.json'), JSON.stringify({ passed, failures, rows, rowsAr, unattributed: unattributedSets(summary) }, null, 2));


// ---------------------------------------------------------------- the evidence under the bars
// These lines describe how the sets were dated, not what counts as work: the rows above are the
// same either way. Each one appears only when it is true, so a clean window carries no lines.
const onePlan = (logs: WorkoutPlan['exerciseLogs'], sessions: WorkoutPlan['sessions']): WorkoutPlan => ({
  id: 'p-ev', ownerUsername: 'member', title: 'Upper', weeks: 2,
  exercises: [{ id: 'a', name: 'Barbell Bench Press', day: 'Push' }],
  exerciseLogs: logs, sessions, createdBy: 'coach', createdAt: daysAgo(30),
} as WorkoutPlan);
const evidenceOf = (plan: WorkoutPlan) => chartEvidence(aggregateMuscleFocus([plan], { now: NOW, windowDays: 30, index }));
const factKeys = (evidence: ReturnType<typeof chartEvidence>) => evidence.facts.map((fact) => fact.key);
const setsFor = (evidence: ReturnType<typeof chartEvidence>, key: string) =>
  evidence.facts.filter((fact) => fact.key === key).map((fact) => fact.sets);

// One set, one credit per muscle: an exercise whose helper is the same muscle as its primary
// (bench press lists chest-lower, and chest-lower is chest) must not count that muscle twice.
const benchOnly = aggregateMuscleFocus([onePlan(
  { w1: { a: { setEntries: [set(1, '80', '8'), set(2, '80', '8')], updatedAt: daysAgo(6) } } },
  [{ id: 's1', weekKey: 'w1', startedAt: daysAgo(6), day: 'Push' } as never],
)], { now: NOW, windowDays: 30, index });
const chestRowOnly = benchOnly.muscles.find((row) => row.muscle === 'chest');
eq('two bench sets credit the chest twice, not four times', [chestRowOnly?.direct, chestRowOnly?.assisted], [2, 0]);
check('and no muscle is both the primary and an assisting muscle for the same exercise',
  (chestRowOnly?.assisted || 0) === 0, chestRowOnly);


eq('nothing to summarise means no lines at all', chartEvidence(null), { facts: [], caveats: [] });

const sessionDated = evidenceOf(onePlan(
  { w1: { a: { setEntries: [set(1, '80', '8'), set(2, '80', '8')], updatedAt: daysAgo(6) } } },
  [{ id: 's1', weekKey: 'w1', startedAt: daysAgo(6), day: 'Push' } as never],
));
eq('a session-dated window counts its sets and says so', factKeys(sessionDated), ['counted', 'datedBySession']);
eq('the counted number is the sets the bars are drawn from', setsFor(sessionDated, 'counted'), [2]);
check('and it says a session link is an association, not a per-set time',
  sessionDated.caveats.includes('sessionLinkIsAnAssociation'), sessionDated.caveats);
check('a window with no late log does not claim one', !sessionDated.caveats.includes('lateLogsAreEstimates'), sessionDated.caveats);

const withWarmup = evidenceOf(onePlan(
  { w1: { a: { setEntries: [set(1, '40', '10', { setType: 'warmup' }), set(2, '80', '8')], updatedAt: daysAgo(6) } } },
  [{ id: 's1', weekKey: 'w1', startedAt: daysAgo(6), day: 'Push' } as never],
));
eq('a warm-up is named as left out and is not in the count',
  [setsFor(withWarmup, 'warmupLeftOut'), setsFor(withWarmup, 'counted')], [[1], [1]]);

const noSession = evidenceOf(onePlan(
  { w1: { a: { setEntries: [set(1, '80', '8')], updatedAt: daysAgo(6) } } },
  [],
));
eq('a set with only an edit time is named as having no training date',
  factKeys(noSession), ['noTrainingDate']);
check('and the card says only session-dated sets are counted above',
  noSession.caveats.includes('headlineIsSessionDatedOnly'), noSession.caveats);
check('and that an edit time is not a workout time',
  noSession.caveats.includes('editTimeIsNotWorkoutTime'), noSession.caveats);

const late = evidenceOf(onePlan(
  { w1: { a: { setEntries: [set(1, '80', '8')], updatedAt: daysAgo(3) } } },
  [{ id: 's1', weekKey: 'w1', startedAt: daysAgo(6), day: 'Push' } as never],
));
eq('a late log is named and is not in the count',
  [setsFor(late, 'lateLogged'), setsFor(late, 'counted')], [[1], []]);
check('and the card says a late log is an estimate',
  late.caveats.includes('lateLogsAreEstimates'), late.caveats);

// The dating split is over the sets that were counted: a late log is linked to a session too, and
// it is named on its own line rather than inflating the session total.
const twoEntries: WorkoutPlan = {
  ...onePlan({}, []),
  exercises: [{ id: 'a', name: 'Barbell Bench Press', day: 'Push' }, { id: 'b', name: 'Barbell Bench Press', day: 'Push' }],
  exerciseLogs: {
    w1: {
      a: { setEntries: [set(1, '80', '8'), set(2, '80', '8')], updatedAt: daysAgo(6) },
      b: { setEntries: [set(1, '80', '8')], updatedAt: daysAgo(3) },
    },
  },
  sessions: [{ id: 's1', weekKey: 'w1', startedAt: daysAgo(6), day: 'Push' } as never],
};
const sessionAndLate = evidenceOf(twoEntries);
eq('the session-dated line counts only the sets in the count, and the late one is named apart',
  [setsFor(sessionAndLate, 'counted'), setsFor(sessionAndLate, 'datedBySession'), setsFor(sessionAndLate, 'lateLogged')],
  [[2], [2], [1]]);

const performed = evidenceOf(onePlan(
  { w1: { a: { setEntries: [set(1, '80', '8', { performedAt: daysAgo(5), performedOffsetMinutes: 120 })], updatedAt: daysAgo(5) } } },
  [],
));
eq('a set carrying its own time is dated by that, not by a session',
  factKeys(performed), ['counted', 'datedByPerformed']);
check('so the association caveat is absent', !performed.caveats.includes('sessionLinkIsAnAssociation'), performed.caveats);

const outside = evidenceOf(onePlan(
  { w1: { a: { setEntries: [set(1, '80', '8')], updatedAt: daysAgo(90) } } },
  [{ id: 's0', weekKey: 'w1', startedAt: daysAgo(90), day: 'Push' } as never],
));
eq('a set dated outside the window is named and is not in the count',
  [setsFor(outside, 'outsideWindow'), setsFor(outside, 'counted')], [[1], []]);

const emptyPlan = evidenceOf(onePlan({}, []));
eq('a window with nothing logged carries no lines', { facts: emptyPlan.facts, caveats: emptyPlan.caveats }, { facts: [], caveats: [] });

// The number inside each line is the count helper's, so the language writes it its own way.
eq('the line reads as a count in Arabic, one, dual and many',
  [phraseForCount('ar', 'set', 1), phraseForCount('ar', 'set', 2), phraseForCount('ar', 'set', 3), phraseForCount('ar', 'set', 11)],
  ['مجموعة واحدة', 'مجموعتين', '3 مجموعات', '11 مجموعة']);
eq('and in English', [phraseForCount('en', 'set', 1), phraseForCount('en', 'set', 2)], ['1 set', '2 sets']);

// The number beside a bar is written by the same helper the lines under the bars use, so a bar
// that says two and a line that says two cannot disagree: one, the dual, three to ten and eleven.
eq('a bar writes its count the way the language does, English',
  [1, 2, 3, 11].map((n) => chartValueLabel('en', n)), ['1 set', '2 sets', '3 sets', '11 sets']);
eq('and Arabic, including the dual the prose uses',
  [1, 2, 3, 11].map((n) => chartValueLabel('ar', n)), ['مجموعة واحدة', 'مجموعتين', '3 مجموعات', '11 مجموعة']);
eq('a bar and the line under it agree for the same number',
  [1, 2, 3, 11].map((n) => [chartValueLabel('ar', n), phraseForCount('ar', 'set', n)]).filter(([a, b]) => a !== b), []);

// The sets the map could not place are named, not just counted, and the list says when it is cut.
const twoUnknown: WorkoutPlan = {
  ...onePlan({}, []),
  exercises: [
    { id: 'u1', name: 'Mystery Chest Machine', day: 'Push' },
    { id: 'u2', name: 'Exercise Nobody Reviewed', day: 'Push' },
  ],
  exerciseLogs: {
    w1: {
      u1: { setEntries: [set(1, '60', '12'), set(2, '60', '12'), set(3, '60', '12')], updatedAt: daysAgo(6) },
      u2: { setEntries: [set(1, '50', '10')], updatedAt: daysAgo(6) },
    },
  },
  sessions: [{ id: 'su', weekKey: 'w1', startedAt: daysAgo(6), day: 'Push' } as never],
};
const unknownSummary = aggregateMuscleFocus([twoUnknown], { now: NOW, windowDays: 30, index });
const named = unmappedLines(unknownSummary);
eq('the exercises the map could not place are named, heaviest first',
  named.lines.map((line) => [line.name, line.sets]), [['Mystery Chest Machine', 3], ['Exercise Nobody Reviewed', 1]]);
eq('and the count above them is the sum of the names', unattributedSets(unknownSummary), 4);
eq('a list that fits says nothing about more', named.more, 0);
eq('a cut list says how many were left off',
  [unmappedLines(unknownSummary, 1).lines.map((line) => line.name), unmappedLines(unknownSummary, 1).more],
  [['Mystery Chest Machine'], 1]);
eq('nothing unmapped means no lines', unmappedLines(null), { lines: [], more: 0 });

// The window's confidence travels with its reason, so the card cannot show a verdict without one.
const richPlan: WorkoutPlan = {
  ...onePlan({}, []),
  exercises: [{ id: 'a', name: 'Barbell Bench Press', day: 'Push' }],
  exerciseLogs: { w1: { a: { setEntries: [set(1, '80', '8'), set(2, '80', '8'), set(3, '80', '8'), set(4, '80', '8')], updatedAt: daysAgo(6) } } },
  sessions: [{ id: 'sr', weekKey: 'w1', startedAt: daysAgo(6), day: 'Push' } as never],
};
const richConfidence = chartConfidence(aggregateMuscleFocus([richPlan], { now: NOW, windowDays: 30, index }));
check('a well dated window reports a level', richConfidence !== null, richConfidence);
eq('a window whose dates are all session associations says so',
  richConfidence?.reasons.includes('dates-are-session-associations'), true);
eq('an empty window reports no confidence at all',
  chartConfidence(aggregateMuscleFocus([onePlan({}, [])], { now: NOW, windowDays: 30, index })), null);
eq('and no summary means no line', chartConfidence(null), null);
const unknownHeavy = aggregateMuscleFocus([twoUnknown], { now: NOW, windowDays: 30, index });
const unknownConfidence = chartConfidence(unknownHeavy);
eq('a window of exercises the catalogue does not know is low and says why',
  [unknownConfidence?.level, unknownConfidence?.reasons.includes('many-unmapped-exercises')], ['low', true]);
check('and it never carries more than two reasons', (unknownConfidence?.reasons.length || 0) <= 2, unknownConfidence);

// ---- the three fixes the member asked for on the live app -------------------

// 1. A legacy spelling resolves to the same entry as the catalogue's own name.
const shortSpelling = matchExercise(index, 'BB Bench Press');
const longSpelling = matchExercise(index, 'Barbell Bench Press');
eq('an abbreviated legacy name resolves to the catalogue entry',
  [shortSpelling.status, shortSpelling.status === 'matched' ? shortSpelling.entry.id : null],
  ['matched', longSpelling.status === 'matched' ? longSpelling.entry.id : null]);
eq('and a name the catalogue has never seen still stays unmapped',
  matchExercise(index, 'Zercher Sandbag Clean').status, 'unmapped');

// A history imported from a sheet is written in one go, so every set looks late.
// The dated map has nothing; the estimate basis keeps them and the card labels it.
const imported: WorkoutPlan = {
  ...onePlan({}, []),
  exercises: [{ id: 'a', name: 'Barbell Bench Press', day: 'Push' }],
  exerciseLogs: {
    w1: { a: { setEntries: [set(1, '80', '8'), set(2, '80', '8'), set(3, '80', '8')], updatedAt: daysAgo(20) } },
  },
  sessions: [{ id: 'si', weekKey: 'w1', startedAt: daysAgo(40), day: 'Push' } as never],
};
const importedDated = aggregateMuscleFocus([imported], { now: NOW, windowDays: 60, index });
const importedEstimate = aggregateMuscleFocus([imported], { now: NOW, windowDays: 60, index, lateLoggedPolicy: 'include' });
eq('an imported history has no set the app can date on its own', importedDated.totals.workingSets, 0);
check('and it says why, as late-written sets', importedDated.totals.lateLoggedSets > 0, importedDated.totals);
check('the estimate basis counts the same history', importedEstimate.totals.workingSets > 0, importedEstimate.totals);

// 2. The reference tab strip is the catalogue's order, and nothing the server sends
// can add, drop or reorder it, so the selected tab stays where it is between loads.
const tabsLocal = musclesWithReference(index, resolveCatalogAccess({})).map((s) => s.muscle);
const tabsAgain = musclesWithReference(index, resolveCatalogAccess({})).map((s) => s.muscle);
eq('the reference tabs follow the catalogue order and repeat exactly', tabsAgain, tabsLocal);
check('and the order is the vocabulary order, not the order rows arrive in',
  tabsLocal.every((muscle, i) => i === 0 || MUSCLES.findIndex((m) => m.id === tabsLocal[i - 1])
    < MUSCLES.findIndex((m) => m.id === muscle)), tabsLocal);

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
