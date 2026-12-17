/**
 * Proof for the progress tab's three cards and three lines. Run: npx tsx scripts/progress-proof.ts
 *
 * The claims this file holds the code to:
 *   1. The cards and the map read ONE summary: the card's sets are the map's working sets,
 *      from the same call, so they cannot disagree. A screen that counted for itself would
 *      fail this.
 *   2. Each card is compared with the equal period before it, and only with that: a 7-day
 *      window is compared with the 7 days before, never with a 30-day one.
 *   3. Volume is weight x reps over the counted sets, with pounds converted, and a set with
 *      no weight adds no volume while still counting as a set.
 *   4. With nothing in the previous window the change is null, so the screen prints "no
 *      earlier period to compare" instead of a fake 100%.
 *   5. There are always exactly three lines, in the order improved / neglected / focus next,
 *      and the muscle they name is the one the numbers support.
 */
import assert from 'node:assert/strict';
import type { WorkoutPlan } from '../src/types.js';
import { SEED_CATALOG, buildCatalog } from '../src/lib/exerciseCatalog/index.js';
import { aggregateMuscleFocus, changePercent } from '../src/lib/exerciseCatalog/aggregate.js';
import { buildFocus, buildProgressHeadlines, countLoggedWeeks } from '../src/lib/exerciseCatalog/focus.js';
import { strings } from '../src/lib/i18n.js';

const index = buildCatalog(SEED_CATALOG);
const NOW = new Date('2026-12-17T18:00:00+02:00').toISOString();
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.parse(NOW) - days * DAY).toISOString();

const sets = (count: number, weight: string, reps = '8', unit: 'kg' | 'lbs' = 'kg') =>
  Array.from({ length: count }, (_, i) => ({ setNumber: i + 1, weight, reps, unit }));

/** A plan that logs one exercise on one day, so the numbers are countable by hand. */
const planWith = (
  id: string,
  weekKey: string,
  daysAgo: number,
  entries: Record<string, { sets: number; weight: string; reps?: string; unit?: 'kg' | 'lbs' }>,
): WorkoutPlan => ({
  id,
  ownerUsername: 'member',
  title: id,
  weeks: 8,
  createdBy: 'coach',
  createdAt: ago(60),
  exercises: Object.keys(entries).map((exerciseId) => ({ id: exerciseId, name: 'Barbell Bench Press', day: 'Push' })),
  exerciseLogs: {
    [weekKey]: Object.fromEntries(
      Object.entries(entries).map(([exerciseId, spec]) => [
        exerciseId,
        { setEntries: sets(spec.sets, spec.weight, spec.reps ?? '8', spec.unit ?? 'kg'), updatedAt: ago(daysAgo) },
      ]),
    ),
  },
  sessions: [{ id: `s-${id}`, weekKey, day: 'Push', startedAt: ago(daysAgo), endedAt: ago(daysAgo) }],
});

// ---- 1. One summary behind the cards and the map ---------------------------
const thisWeek = planWith('this-week', 'w1', 2, { a: { sets: 4, weight: '80', reps: '8' } });
const summary = aggregateMuscleFocus([thisWeek], { now: NOW, windowDays: 7, index });

assert.equal(summary.period.current.sets, summary.totals.workingSets,
  'the card and the map read the same set count');
assert.equal(summary.period.current.sets, 4);
assert.equal(summary.period.current.workouts, 1);
// 4 sets x 80kg x 8 reps = 2,560kg.
assert.equal(summary.period.current.volumeKg, 2560);
// The map colours by the same sets: one exercise, all of it on the chest.
const chest = summary.muscles.find((row) => row.muscle === 'chest');
assert.equal(chest?.direct, 4);
assert.equal(summary.muscles.reduce((total, row) => total + row.direct, 0), 4,
  'every counted set is attributed exactly once as a primary');

// A workout is a session record, not an inference. With the session removed the sets have
// no training date left, so they leave the headline and are reported as edit-dated instead:
// the card and the map both go quiet together, which is the point of the single summary.
const noSessions = aggregateMuscleFocus([{ ...thisWeek, sessions: [] }], { now: NOW, windowDays: 7, index });
assert.equal(noSessions.period.current.workouts, 1, 'a day with logged sets is a training day, session or not');
assert.equal(noSessions.period.current.sets, 4, 'the sets are dated from the week they were logged in');
assert.equal(noSessions.totals.editDatedSets, 0, 'they are no longer reported as edit-dated');
assert.equal(noSessions.dateLink.planWeekSets, 4, 'and the link says where their date came from');
assert.equal(noSessions.muscles.reduce((total, row) => total + row.direct, 0), 4,
  'the map colours them too, from the same summary');

// His exact shape: rows written before performedAt existed, so every set carries an empty
// string, and five weeks were all logged on the same evening. The cards must count them.
const hisShape = (): WorkoutPlan => {
  const rows = Array.from({ length: 20 }, (_, i) => ({ setNumber: i + 1, weight: '40', reps: '10', unit: 'kg', performedAt: '' }));
  const weeks = ['w0', 'w1', 'w2', 'w3', 'w4'];
  return {
    id: 'plan_sheet',
    ownerUsername: 'member',
    title: 'Workout Sheet',
    weeks: 8,
    createdBy: 'coach',
    createdAt: ago(26),
    updatedAt: ago(8),
    exercises: [{ id: 'ex1', name: 'Barbell Bench Press', day: 'DAY 1' }],
    exerciseLogs: Object.fromEntries(weeks.map((week) => [week, { ex1: { setEntries: rows, updatedAt: ago(8) } }])),
    sessions: [],
  } as unknown as WorkoutPlan;
};
const hisPlan = hisShape();
const hisMonth = aggregateMuscleFocus([hisPlan], { now: NOW, windowDays: 30, index });
assert.equal(hisMonth.period.current.sets, 100, 'a hundred logged sets dated eight days ago are in the 30-day window');
assert.ok(hisMonth.period.current.volumeKg > 0, 'and they carry volume');
assert.ok((hisMonth.muscles.find((row) => row.muscle === 'chest')?.direct || 0) > 0, 'and they colour the map');
assert.equal(hisMonth.dateLink.planWeekSets, 100, 'every one of them is dated from the week, not dropped');

const hisWeek = aggregateMuscleFocus([hisPlan], { now: NOW, windowDays: 7, index });
assert.equal(hisWeek.period.current.sets, 0, 'the last seven days hold nothing');
assert.equal(hisWeek.period.previous.sets, 100, 'but the seven days before do, so the card shows a change');
assert.equal(hisWeek.period.hasPrevious, true);

// A workout is a day with work on it, not a session record and not a set. Two evenings of
// logged sets are two training days; a free session on one of those days is that same day.
const twoEvenings = (): WorkoutPlan => {
  const rows = () => Array.from({ length: 4 }, (_, i) => ({ setNumber: i + 1, weight: '40', reps: '10', unit: 'kg', performedAt: '' }));
  return {
    ...hisPlan,
    exerciseLogs: {
      w0: { ex1: { setEntries: rows(), updatedAt: '2026-12-09T21:30:00.000Z' } },
      w1: { ex1: { setEntries: rows(), updatedAt: '2026-12-10T20:15:00.000Z' } },
    },
  } as unknown as WorkoutPlan;
};
const days = aggregateMuscleFocus([twoEvenings()], { now: NOW, windowDays: 30, index, offsetMinutes: 120 });
assert.equal(days.period.current.workouts, 2, 'two evenings of logged sets are two training days');
assert.equal(days.period.current.sets, 8);

const withEmptySession = aggregateMuscleFocus(
  [{ ...twoEvenings(), sessions: [{ id: 's1', weekKey: 'w1', startedAt: ago(3), endedAt: ago(3) }] } as unknown as WorkoutPlan],
  { now: NOW, windowDays: 30, index, offsetMinutes: 120 },
);
assert.equal(withEmptySession.period.current.workouts, 2, 'an empty session adds no day');

const freeOnPlanDay = aggregateMuscleFocus([twoEvenings()], {
  now: NOW, windowDays: 30, index, offsetMinutes: 120,
  freeSessions: [{ id: 'fs-1', date: '2026-12-09', exercises: [{ id: 'e1', name: 'Row', sets: [{ setNumber: 1, weight: '50', reps: '10', unit: 'kg' }] }] } as never],
});
assert.equal(freeOnPlanDay.period.current.workouts, 2, 'a free session on a plan day is that same day');

const freeOnOwnDay = aggregateMuscleFocus([twoEvenings()], {
  now: NOW, windowDays: 30, index, offsetMinutes: 120,
  freeSessions: [{ id: 'fs-2', date: '2026-12-14', exercises: [{ id: 'e1', name: 'Row', sets: [{ setNumber: 1, weight: '50', reps: '10', unit: 'kg' }] }] } as never],
});
assert.equal(freeOnOwnDay.period.current.workouts, 3, 'a free session on its own day is one more training day');

// The panel and the cards must agree on the same 28 days: the panel reads the same summary.
const hisFocus = buildFocus({ plans: [hisPlan], index, now: NOW, profile: { programme: 'following' } as never });
assert.equal(hisFocus.basis.datedSets, 100, 'the panel counts the same dated sets the cards count');
assert.ok(hisFocus.loggedWeeks > 0, 'and it no longer reads a plan logged from a sheet as zero weeks of history');

// ---- 2. The comparison is the equal period before, and only that -----------
const previous = planWith('previous', 'w2', 10, { a: { sets: 2, weight: '80', reps: '8' } });
const both = aggregateMuscleFocus([thisWeek, previous], { now: NOW, windowDays: 7, index });
assert.equal(both.period.current.sets, 4);
assert.equal(both.period.previous.sets, 2);
assert.equal(both.period.hasPrevious, true);
assert.equal(changePercent(both.period.current.sets, both.period.previous.sets), 100);

// The same plans read over 30 days put both weeks inside the window and nothing before it.
const month = aggregateMuscleFocus([thisWeek, previous], { now: NOW, windowDays: 30, index });
assert.equal(month.period.current.sets, 6);
assert.equal(month.period.previous.sets, 0);
assert.equal(month.period.hasPrevious, false);
assert.equal(changePercent(month.period.current.sets, month.period.previous.sets), null,
  'no earlier period means no percentage');

// A set dated outside both windows is not in either number.
const old = planWith('old', 'w3', 45, { a: { sets: 3, weight: '80' } });
const withOld = aggregateMuscleFocus([thisWeek, previous, old], { now: NOW, windowDays: 7, index });
assert.equal(withOld.period.current.sets, 4);
assert.equal(withOld.period.previous.sets, 2);
assert.equal(withOld.totals.outsideWindowSets, 3);

// ---- 3. Volume, including the unit ----------------------------------------
const pounds = planWith('pounds', 'w1', 1, { a: { sets: 2, weight: '100', reps: '10', unit: 'lbs' } });
const poundSummary = aggregateMuscleFocus([pounds], { now: NOW, windowDays: 7, index });
// 2 x 100lb x 10 reps = 2000lb = 907.18kg, rounded to one decimal.
assert.equal(poundSummary.period.current.volumeKg, 907.2);

const bodyweightOnly = planWith('bodyweight', 'w1', 1, { a: { sets: 3, weight: '0', reps: '12' } });
const bodyweightSummary = aggregateMuscleFocus([bodyweightOnly], { now: NOW, windowDays: 7, index });
assert.equal(bodyweightSummary.period.current.volumeKg, 0, 'no weight, no volume');
assert.equal(bodyweightSummary.period.current.sets, 3, 'but the sets are still sets');
assert.equal(bodyweightSummary.totals.unloadedSets, 3);

// A warm-up set is not working-set volume and never colours the map.
const warmup = planWith('warmup', 'w1', 1, { a: { sets: 2, weight: '80' } });
warmup.exerciseLogs!.w1.a.setEntries = [
  { setNumber: 1, weight: '40', reps: '10', unit: 'kg', setType: 'warmup' },
  { setNumber: 2, weight: '80', reps: '8', unit: 'kg' },
];
const warmupSummary = aggregateMuscleFocus([warmup], { now: NOW, windowDays: 7, index });
assert.equal(warmupSummary.period.current.sets, 1);
assert.equal(warmupSummary.period.current.volumeKg, 640);
assert.equal(warmupSummary.totals.warmupSets, 1);

// ---- 4. A duplicated session is one workout ------------------------------
/* The workout card no longer counts session records at all, so a duplicated session cannot
   double it: a day is a day. */
const sameDayTwice = aggregateMuscleFocus(
  [{ ...thisWeek, sessions: [{ id: 's-1', weekKey: 'w1', day: 'Push', startedAt: ago(2), endedAt: ago(2) }] } as unknown as WorkoutPlan],
  { now: NOW, windowDays: 7, index },
);
assert.equal(sameDayTwice.period.current.workouts, 1, 'one day of work is one workout, however many records point at it');

// ---- 5. Exactly three lines, in order, saying what the numbers support ----
const lines = buildProgressHeadlines(both, countLoggedWeeks([thisWeek, previous]));
assert.equal(lines.length, 3);
assert.deepEqual(lines.map((line) => line.label), ['improved', 'neglected', 'focusNext']);
// Chest gained 2 sets on the previous week, so it is the one that improved.
assert.equal(lines[0].id, 'improved');
assert.equal(lines[0].muscle, 'chest');
assert.equal(lines[0].values.change, 2);
// Nothing else was trained, so a large group is named as neglected rather than invented.
assert.equal(lines[1].id, 'neglected');
assert.ok(lines[1].muscle);
assert.notEqual(lines[1].muscle, 'chest', 'the muscle that improved is not the neglected one');

// With no previous window there is nothing to call an improvement, and it says so.
const noBaseline = buildProgressHeadlines(summary, 1);
assert.equal(noBaseline[0].id, 'improved-nobaseline', 'a first week is not an improvement');
assert.equal(noBaseline.length, 3, 'the row is still there: three lines, always');

// An empty window says nothing about muscles at all.
const empty = aggregateMuscleFocus([], { now: NOW, windowDays: 7, index });
const emptyLines = buildProgressHeadlines(empty, 0);
assert.equal(emptyLines.length, 3);
assert.ok(!emptyLines.some((line) => line.muscle), 'no data, no muscle named');

// Every line's copy exists in both languages.
for (const line of [...lines, ...noBaseline, ...emptyLines]) {
  const key = {
    improved: 'progress.line.improved',
    'improved-none': 'progress.line.improvedNone',
    'improved-nobaseline': 'progress.line.improvedNoBaseline',
    neglected: 'progress.line.neglected',
    'neglected-none': 'progress.line.neglectedNone',
    'neglected-nodata': 'progress.line.neglectedNoData',
    'focus-next': 'progress.line.focusNext',
    'focus-next-early': 'progress.line.focusNextEarly',
    'focus-next-none': 'progress.line.focusNextNone',
  }[line.id];
  assert.ok(key, `no copy key for ${line.id}`);
  assert.ok(strings[key]?.en && strings[key]?.ar, `untranslated copy for ${line.id}`);
}
for (const key of ['progress.heading', 'progress.stat.workouts', 'progress.stat.volume',
  'progress.stat.sets', 'progress.vsPrev', 'progress.noPrev', 'progress.legend.low',
  'progress.legend.high', 'progress.mapTitle', 'progress.label.improved',
  'progress.label.neglected', 'progress.label.focusNext']) {
  assert.ok(strings[key]?.en && strings[key]?.ar, `untranslated key ${key}`);
}

console.log('progress proof: all assertions passed');
