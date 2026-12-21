/**
 * Two counters that were never the same question.
 *
 * The muscle chart reads every plan the member owns; the month card beside it reads the plan
 * the screen is showing. Neither said so, so a 7-day chart showing more work than the month
 * card read as one number disagreeing with itself. No number moved: each now states its scope,
 * and this holds the two rules still - the chart widens across plans, the month card does not.
 */
import fs from 'node:fs';
import path from 'node:path';
import { strings } from '../src/lib/i18n';
import { aggregateMuscleFocus } from '../src/lib/exerciseCatalog/aggregate';
import { buildCatalog } from '../src/lib/exerciseCatalog/catalog';
import { SEED_CATALOG } from '../src/lib/exerciseCatalog/catalog.seed';
import { scanDays, monthReport } from '../src/lib/streak';
import type { WorkoutPlan } from '../src/types';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};

const read = (relative: string) => fs.readFileSync(path.join(process.cwd(), relative), 'utf8');
const overview = read('src/components/gym/progress/ProgressOverview.tsx');
const monthCard = read('src/components/gym/StreakMonthCard.tsx');
const doc = read('docs/COUNTERS.md');

// ---------- each card says what it covers ----------
check('the map states its scope', overview.includes('data-testid="progress-map-scope"') && overview.includes("t('progress.scopeAllPlans')"));
check('the month card states its scope', monthCard.includes('data-testid="month-card-scope"') && monthCard.includes("t('streak.scopePlan')"));
for (const key of ['progress.scopeAllPlans', 'streak.scopePlan']) {
  check(`${key} is written in both languages`, Boolean(strings[key]?.en) && Boolean(strings[key]?.ar));
}
check('the counters doc records the scope', doc.includes('one plan') && doc.includes('every plan the member owns'));

// ---------- the two rules, on one fixture ----------
const NOW = new Date('2026-12-21T12:00:00.000Z');
const iso = (day: number, hour = 10) => `2026-12-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000Z`;

/** One plan with one dated working set on 20 Dec, in the shape the app writes. */
const plan = (id: string, owner: string, day: number): WorkoutPlan => ({
  id,
  ownerUsername: owner,
  title: id,
  weeks: 4,
  exercises: [{ id: 'ex-1', name: 'Incline Dumbbell Press', day: 'Day 1', week: 1, sets: '3', reps: '8-10', restSeconds: 90 } as any],
  exerciseLogs: {
    'week-1': {
      'ex-1': {
        sets: '1',
        setEntries: [{ weight: '60', reps: '10', unit: 'kg', performedAt: iso(day), setType: 'working' }],
      },
    },
  },
  sessions: [],
  createdAt: iso(1),
} as unknown as WorkoutPlan);

const plans = [plan('plan-a', 'ebrahim', 20), plan('plan-b', 'ebrahim', 18)];
const index = buildCatalog(SEED_CATALOG as any);

const chart = aggregateMuscleFocus(plans, { now: NOW, windowDays: 7, index });
const chartOnePlan = aggregateMuscleFocus([plans[0]], { now: NOW, windowDays: 7, index });

// The month card's own scan, for the plan the screen is showing.
const scan = scanDays(plans[0].exerciseLogs, 0, 'kg');
const month = monthReport(scan, '2026-12');

check('the chart counts both of the member\'s plans', chart.period.current.sets >= chartOnePlan.period.current.sets);
check('the chart sees work the single plan does not', chart.period.current.sets > chartOnePlan.period.current.sets, {
  chart: chart.period.current.sets,
  onePlan: chartOnePlan.period.current.sets,
});
check('the month card reads one plan', month.workingSets <= chart.period.current.sets, { month: month.workingSets, chart: chart.period.current.sets });
check('the month card counts the plan\'s own dated sets', month.workingSets === 1, month.workingSets);
check('the chart places the same set for the plan it is given', chartOnePlan.period.current.sets === 1, chartOnePlan.period.current.sets);

// ---------- the map is not silently reading someone else's plans ----------
const anatomy = read('src/components/gym/anatomy/AnatomyScreen.tsx');
const gymApp = read('src/components/gym/GymApp.tsx');
check('the member\'s plan list is scoped to the member before it is handed over', gymApp.includes('subscribeToWorkoutPlans(setPlans, { ownerUsername: currentUser })'));
check('the map is handed that scoped list', gymApp.includes('plans={plans}') && anatomy.includes('aggregateMuscleFocus(plans,'));

if (failures.length) {
  console.error(`progress-scope-proof: ${passed} passed, ${failures.length} failed`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log(`progress-scope-proof: ${passed} checks passed`);
