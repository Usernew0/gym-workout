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
 *   3. the progress tab totals    - planLoggedTotals: a set placed by its own time or its week's
 *                                   session, warm-ups left out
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

// The tab's numbers as they stood before the warm-up rule changed, so the difference is on record.
const BEFORE = { tabSets: 4, tabVolumeKg: 2215 };
// And before the undated rule, with the warm-up rule already in place.
const BEFORE_UNDATED = { tabSets: 3, tabVolumeKg: 1815 };

const rows = [
  { counter: 'streak (scanDays)', sets: streakSets, days: streakDays, volumeKg: streakVolume, note: 'dated working sets only' },
  { counter: 'muscle chart (aggregateMuscleFocus)', sets: chartSets, days: null, volumeKg: null, note: 'session-dated sets are in its window' },
  { counter: 'progress tab (planLoggedTotals)', sets: tab.sets, days: null, volumeKg: Math.round(tab.volumeKg), note: 'own time or its week\'s session; a warm-up is not work' },
];

console.log('the same plan, through each counter:');
for (const row of rows) {
  console.log(`  ${row.counter.padEnd(44)} sets ${String(row.sets).padStart(3)}   days ${String(row.days ?? '-').padStart(3)}   kg ${String(row.volumeKg ?? '-').padStart(5)}   ${row.note}`);
}

// The differences, stated as numbers rather than described.
console.log('');
console.log(`  the progress tab counts ${tab.sets} sets; the chart counts ${chartSets}; the streak counts ${streakSets}`);
console.log(`  before this change the tab counted ${BEFORE.tabSets} sets and ${BEFORE.tabVolumeKg} kg; it counts ${tab.sets} and ${Math.round(tab.volumeKg)} kg now`);
console.log(`  the warm-up that used to be counted is gone: ${BEFORE.tabVolumeKg - Math.round(tab.volumeKg)} kg of it`);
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
eq('the progress tab no longer counts the warm-up', tab.sets, 3);
eq('which is the chart\'s number, so the two agree about that set now', tab.sets - chartSets, 0);
eq('the warm-up\'s volume left with it', [BEFORE.tabVolumeKg - Math.round(tab.volumeKg)], [400]);
eq('the chart is still exactly one set above the streak, the session-dated one', chartSets - streakSets, 1);
// A plan holding nothing but warm-ups has no work at all, which is the case the old rule got wrong.
const warmupOnly: WorkoutPlan = {
  ...plan,
  exercises: [{ id: 'a', name: 'Barbell Bench Press', day: 'Push' }],
  exerciseLogs: { w1: { a: { setEntries: [
    { setNumber: 1, weight: '40', reps: '10', unit: 'kg', setType: 'warmup' },
    { setNumber: 2, weight: '50', reps: '8', unit: 'kg', setType: 'warmup' },
  ] } } },
};
eq('a plan of warm-ups alone has no sets and no volume on the tab', planLoggedTotals(warmupOnly), { volumeKg: 0, sets: 0 });

// A set with neither its own time nor a session for its week belongs to no period: every surface
// excludes it, and now the tab does too.
const orphanPlan: WorkoutPlan = {
  ...plan,
  exercises: [{ id: 'a', name: 'Barbell Bench Press', day: 'Push' }],
  exerciseLogs: { w1: { a: { setEntries: [{ setNumber: 1, weight: '75', reps: '9', unit: 'kg' }] } } },
  sessions: [],
};
eq('a set with no time and no session is not counted by the tab', planLoggedTotals(orphanPlan), { volumeKg: 0, sets: 0 });
eq('and the streak and the chart both refuse it too',
  [scanDays(orphanPlan.exerciseLogs, CAIRO, 'kg').days.length, aggregateMuscleFocus([orphanPlan], { now: NOW, windowDays: 30, index }).totals.workingSets],
  [0, 0]);

// The agreement this change was made for, pinned: the tab equals the chart, the gap is zero, and the
// streak-to-chart difference is still exactly one set and still the intended one.
eq('the tab and the chart agree on the same work', tab.sets - chartSets, 0);
eq('the streak is still exactly one set behind the chart, the session-dated set', chartSets - streakSets, 1);
eq('the undated set that used to be counted in an orphan week is gone from the tab',
  BEFORE_UNDATED.tabSets - tab.sets, 0);
// ---- the tab's weekly bars must add up to the tab's total
// They are the same rule over different spans: a warm-up and an unplaced set are out of both, and a
// drop set is in both. A week's bar and the plan's total disagreeing about one set is the defect
// this pins against.
import { buildWeeklyRows, planSetIsWork } from '../src/components/gym/ProgressTrends';

const weekly = buildWeeklyRows(plan, { weeks: Math.max(1, plan.weeks || 1), displayUnit: 'kg', rtl: false });
const weeklySets = weekly.reduce((total, row) => total + row.sets, 0);
const weeklyVolume = weekly.reduce((total, row) => total + row.volume, 0);
eq('the weekly bars add up to the plan total, in sets', weeklySets, tab.sets);
eq('and in volume, to within a rounding per week', Math.abs(weeklyVolume - Math.round(tab.volumeKg)) <= weekly.length, true);
eq('a warm-up is not work for the bars either', planSetIsWork({ setType: 'warmup', weight: '40', reps: '10', performedAt: 'x' }, true), false);
eq('a drop set is work for the bars', planSetIsWork({ setType: 'drop', weight: '60', reps: '12', performedAt: 'x' }, true), true);
eq('a set with no time and no session is not work for the bars', planSetIsWork({ weight: '75', reps: '9' }, false), false);
eq('and the same set is work when its week has a session', planSetIsWork({ weight: '75', reps: '9' }, true), true);
const orphanWeekly = buildWeeklyRows(orphanPlan, { weeks: 2, displayUnit: 'kg', rtl: false });
eq('the orphan week shows nothing on its bar', orphanWeekly.reduce((total, row) => total + row.sets, 0), 0);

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
