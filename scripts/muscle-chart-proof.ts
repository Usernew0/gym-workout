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
import { buildMuscleChartRows, muscleChartIsEmpty, unattributedSets } from '../src/lib/muscleChart';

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

const set = (setNumber: number, weight: string, reps: string) => ({ setNumber, weight, reps, unit: 'kg' as const });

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
eq('the busiest muscle comes first', rows[0]?.id, 'chest');
check('the chest row holds the bench work', (rows[0]?.sets || 0) >= 3, rows[0]);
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

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
