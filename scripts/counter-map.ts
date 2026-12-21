/**
 * Every counter the app shows a member about their work, over one fixture.
 *
 *   npx tsx scripts/counter-map.ts
 *
 * The fixture carries one of every kind of set, so each counter's rule shows up as a number rather
 * than as a description: a dated working set, a dated warm-up, an undated set in a week that has a
 * session, a drop set, a set to failure, an exercise the catalogue does not know, and a workout
 * recorded outside the plan.
 *
 * Nothing here changes a counter. Where two numbers differ on purpose, the line says so and says why
 * a member would expect it; where they differ by accident, it says that instead.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { WorkoutPlan } from '../src/types';
import { aggregateMuscleFocus, buildCatalog, SEED_CATALOG } from '../src/lib/exerciseCatalog/index.js';
import { buildRecords, qualifiesForRecords } from '../src/lib/exerciseCatalog/records.js';
import { monthReport, scanDays, streaks } from '../src/lib/streak';
import { planLoggedTotals } from '../src/components/gym/ProgressTrends';
import { summariseSession, summaryLineParts, type FreeSession } from '../src/lib/freeSession';
import { freeDayScan } from '../src/lib/freeSessionMount';

const NOW = '2026-12-13T10:00:00+02:00';
const CAIRO = 120;
const at = (local: string) => new Date(`${local}+02:00`).toISOString();
const index = buildCatalog(SEED_CATALOG);

const plan: WorkoutPlan = {
  id: 'plan-map', ownerUsername: 'member', title: 'Upper', weeks: 2,
  exercises: [
    { id: 'a', name: 'Barbell Bench Press', day: 'Push' },
    { id: 'b', name: 'Exercise Nobody Reviewed', day: 'Push' },
  ],
  exerciseLogs: {
    w1: {
      a: {
        setEntries: [
          { setNumber: 1, weight: '80', reps: '8', unit: 'kg', performedAt: at('2026-12-10T18:00:00'), performedOffsetMinutes: CAIRO },
          { setNumber: 2, weight: '40', reps: '10', unit: 'kg', setType: 'warmup', performedAt: at('2026-12-10T18:05:00'), performedOffsetMinutes: CAIRO },
          { setNumber: 3, weight: '60', reps: '12', unit: 'kg', setType: 'drop', performedAt: at('2026-12-10T18:15:00'), performedOffsetMinutes: CAIRO },
          { setNumber: 4, weight: '85', reps: '5', unit: 'kg', setType: 'failure', performedAt: at('2026-12-10T18:25:00'), performedOffsetMinutes: CAIRO },
          { setNumber: 5, weight: '75', reps: '9', unit: 'kg' },
        ],
        updatedAt: at('2026-12-10T19:00:00'),
      },
      b: {
        setEntries: [
          { setNumber: 1, weight: '50', reps: '10', unit: 'kg', performedAt: at('2026-12-10T18:40:00'), performedOffsetMinutes: CAIRO },
        ],
        updatedAt: at('2026-12-10T19:00:00'),
      },
    },
  },
  sessions: [{ id: 's1', weekKey: 'w1', startedAt: at('2026-12-10T18:00:00'), day: 'Push' }],
  createdBy: 'coach', createdAt: at('2026-11-01T10:00:00'),
};

const freeSession: FreeSession = {
  id: 'f1', date: '2026-12-12',
  exercises: [{
    id: 'e1', name: 'Back Squat', catalogueId: 'ex.back-squat',
    sets: [
      { setNumber: 1, weight: '100', reps: '5', unit: 'kg' },
      { setNumber: 2, weight: '40', reps: '10', unit: 'kg', setType: 'warmup' },
    ],
  }],
};

// ---- the counters
const scan = scanDays(plan.exerciseLogs, CAIRO, 'kg', [], plan);
const planDays = scan.days.reduce((total, day) => total + day.sets, 0);
const streak = streaks(scan.days, '2026-12-13');
const month = monthReport(scan, '2026-12');
const chart = aggregateMuscleFocus([plan], { now: NOW, windowDays: 30, index });
const tab = planLoggedTotals(plan);
const book = buildRecords([plan], index);
const bench = book.byExercise.get('ex.barbell-bench-press');
const sessionSummary = summariseSession(freeSession, 'kg');
const sessionParts = summaryLineParts(sessionSummary, 'kg');
const withFree = freeDayScan([freeSession], { planLogs: plan.exerciseLogs, offsetMinutes: CAIRO, unit: 'kg', countsForStreak: true });

const rows = [
  { surface: 'streak (scanDays)', number: planDays, unit: 'sets', rule: 'dated working sets only', differs: 'reference' },
  { surface: 'month card (monthReport)', number: month.workingSets, unit: 'sets', rule: 'the same scan, restricted to one month', differs: 'same rule, narrower window' },
  { surface: 'muscle chart (aggregateMuscleFocus)', number: chart.totals.workingSets, unit: 'sets', rule: 'working sets a session or a time can place, inside its window', differs: 'intended: it counts the session-dated set the streak refuses' },
  { surface: 'progress tab (planLoggedTotals)', number: tab.sets, unit: 'sets', rule: 'working sets placed by their own time or their week\'s session', differs: 'intended: all time, not a window' },
  { surface: 'per-exercise records (buildRecords)', number: bench ? bench.sessions.length : 0, unit: 'sessions', rule: 'working sets with a load; no date needed', differs: 'intended: a record needs the set, not the day' },
  { surface: 'session card (summariseSession)', number: sessionSummary.workingSets, unit: 'sets', rule: 'working sets in that session', differs: 'same rule, one session' },
  { surface: 'day\'s list (same summary)', number: sessionParts.moved, unit: 'kg', rule: 'volume of the working sets', differs: 'same rule' },
  { surface: 'streak with the free session (freeDayScan)', number: withFree.days.reduce((total, day) => total + day.sets, 0), unit: 'sets', rule: 'plan sets plus the session\'s working sets', differs: 'intended: it is the same rule over two sources' },
];

console.log('one fixture, every counter:\n');
for (const row of rows) {
  console.log(`  ${row.surface.padEnd(42)} ${String(row.number).padStart(3)} ${row.unit.padEnd(8)} ${row.rule}`);
  console.log(`  ${''.padEnd(42)} ${''.padStart(3)} ${''.padEnd(8)} ${row.differs}`);
}
console.log('');
console.log(`  the streak sees ${planDays} sets from the plan; the chart sees ${chart.totals.workingSets}; the tab sees ${tab.sets}`);
console.log(`  the streak, the chart and the tab all place the session-dated set the same way now: one rule, in src/lib/setDates.ts`);
console.log(`  the warm-up is refused by all three, and named as left out by the chart and the day's list`);
console.log(`  a drop set and a set to failure count everywhere: qualifiesForRecords says ${qualifiesForRecords({ weight: 60, reps: 12, setType: 'drop' })} and ${qualifiesForRecords({ weight: 85, reps: 5, setType: 'failure' })}`);

const OUT = resolve(process.cwd(), 'tmp/counter-map');
mkdirSync(OUT, { recursive: true });
writeFileSync(resolve(OUT, 'report.json'), JSON.stringify({ rows, totals: { planDays, chart: chart.totals.workingSets, tab: tab.sets, month: month.workingSets } }, null, 2));
console.log(`\nartefacts: ${OUT}/report.json`);
