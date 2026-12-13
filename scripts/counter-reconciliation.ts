/**
 * The same plan through all three counters, with the differences as numbers.
 *
 *   npx tsx scripts/counter-reconciliation.ts
 *
 * The app counts work in three places and they are allowed to disagree, but each disagreement has to
 * be one somebody chose. This puts one plan through all of them and prints the numbers side by side:
 *
 *   1. the streak and month card  - scanDays: dated working sets only
 *   2. the muscle chart           - aggregateMuscleFocus: a session-dated set is in its window
 *   3. the progress tab totals    - planLoggedTotals: raw entries, no date, no warm-up rule
 *
 * It changes nothing. The point is to see where 3 says more than the other two, and to keep the
 * intended difference between 1 and 2 from being mistaken for a fault.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { WorkoutPlan } from '../src/types';
import { aggregateMuscleFocus, buildCatalog, SEED_CATALOG } from '../src/lib/exerciseCatalog/index.js';
import { scanDays } from '../src/lib/streak';
import { planLoggedTotals } from '../src/components/gym/ProgressTrends';

const NOW = '2026-12-13T10:00:00+02:00';
const CAIRO = 120;
const daysAgo = (days: number) => new Date(Date.parse(NOW) - days * 86400000).toISOString();
const index = buildCatalog(SEED_CATALOG);

// One plan, deliberately carrying one of each kind of set.
const plan: WorkoutPlan = {
  id: 'plan-recon', ownerUsername: 'member', title: 'Upper', weeks: 2,
  exercises: [
    { id: 'a', name: 'Barbell Bench Press', day: 'Push' },
    { id: 'b', name: 'Exercise Nobody Reviewed', day: 'Push' },
  ],
  exerciseLogs: {
    w1: {
      a: {
        setEntries: [
          // dated, working: every counter should see this one
          { setNumber: 1, weight: '80', reps: '8', unit: 'kg', performedAt: new Date(`2026-12-10T18:00:00+02:00`).toISOString(), performedOffsetMinutes: CAIRO },
          // dated, warm-up: not work anywhere, but the progress tab has no warm-up rule
          { setNumber: 2, weight: '40', reps: '10', unit: 'kg', setType: 'warmup', performedAt: new Date(`2026-12-10T18:05:00+02:00`).toISOString(), performedOffsetMinutes: CAIRO },
          // undated: the progress tab counts it, the streak cannot place it
          { setNumber: 3, weight: '75', reps: '9', unit: 'kg' },
        ],
        updatedAt: daysAgo(3),
      },
      b: {
        // an exercise the catalogue does not know: off the chart, still work in the other two
        setEntries: [
          { setNumber: 1, weight: '50', reps: '10', unit: 'kg', performedAt: new Date(`2026-12-10T18:20:00+02:00`).toISOString(), performedOffsetMinutes: CAIRO },
        ],
        updatedAt: daysAgo(3),
      },
    },
  },
  sessions: [{ id: 's1', weekKey: 'w1', startedAt: daysAgo(3), day: 'Push' }],
  createdBy: 'coach', createdAt: daysAgo(30),
};

// 1. the streak
const scan = scanDays(plan.exerciseLogs, CAIRO, 'kg');
const streakDays = scan.days.length;
const streakSets = scan.days.reduce((total, day) => total + day.sets, 0);
const streakVolume = Math.round(scan.days.reduce((total, day) => total + day.volumeKg, 0));

// 2. the muscle chart
const chart = aggregateMuscleFocus([plan], { now: NOW, windowDays: 30, index });
const chartSets = chart.totals.workingSets;

// 3. the progress tab
const tab = planLoggedTotals(plan);

const rows = [
  { counter: 'streak (scanDays)', sets: streakSets, days: streakDays, volumeKg: streakVolume, note: 'dated working sets only' },
  { counter: 'muscle chart (aggregateMuscleFocus)', sets: chartSets, days: null, volumeKg: null, note: 'session-dated sets are in its window' },
  { counter: 'progress tab (planLoggedTotals)', sets: tab.sets, days: null, volumeKg: Math.round(tab.volumeKg), note: 'raw entries: no date rule, no warm-up rule' },
];

console.log('the same plan, through each counter:');
for (const row of rows) {
  console.log(`  ${row.counter.padEnd(44)} sets ${String(row.sets).padStart(3)}   days ${String(row.days ?? '-').padStart(3)}   kg ${String(row.volumeKg ?? '-').padStart(5)}   ${row.note}`);
}

// The differences, stated as numbers rather than described.
const warmupInTab = tab.sets - chartSets;
console.log('');
console.log(`  the progress tab counts ${tab.sets} sets; the chart counts ${chartSets}; the streak counts ${streakSets}`);
console.log(`  of the tab's ${tab.sets}, ${warmupInTab} are a warm-up and a set with no date, which neither of the other two counts as work`);
console.log(`  the chart counts ${chartSets - streakSets} more than the streak, because a session-dated set is in its window and not in a streak date (intended)`);
console.log(`  volume: the tab reports ${Math.round(tab.volumeKg)} kg, the streak reports ${streakVolume} kg over dated working sets only`);

// The numbers, asserted, so a change in any counter shows up here rather than on a screen.
let passed = 0;
const failures: string[] = [];
const eq = (label: string, actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) { passed += 1; return; }
  failures.push(`${label} :: actual ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
};
eq('the streak counts only the dated working sets', streakSets, 2);
eq('the chart counts the session-dated set as well', chartSets, 3);
eq('the progress tab counts every entry, warm-up and undated included', tab.sets, 4);
eq('the tab is exactly two sets above the streak, one warm-up and one undated',
  tab.sets - streakSets, 2);
eq('the chart is exactly one set above the streak, the session-dated one', chartSets - streakSets, 1);
eq('and the volume differs by more than rounding, so it is a different rule and not a different sum',
  Math.round(tab.volumeKg) > streakVolume * 1.5, true);
console.log(`\nchecks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}

const OUT = resolve(process.cwd(), 'tmp/counter-reconciliation');
mkdirSync(OUT, { recursive: true });
writeFileSync(resolve(OUT, 'report.json'), JSON.stringify({ rows, plan: plan.id }, null, 2));
console.log(`\nartefacts: ${OUT}/report.json`);
