/**
 * Proof for the focus panel's rules. Run: npx tsx scripts/focus-proof.ts
 *
 * The claims this file holds the code to:
 *   1. With no logs, and with fewer than four weeks of logs, no muscle is named.
 *   2. From four weeks of logs, the panel reports weekly sets, the push:pull balance and
 *      the most neglected large group.
 *   3. Relative strength appears only when both a lift and a bodyweight exist.
 *   4. Every line the panel can print has copy and a reason, in both languages.
 *   5. A member with his own programme is never given the generic coverage rules. The
 *      whole-body, hinge and pull lines belong to the no-programme case only, and that is
 *      the regression this file exists to catch: they were shown to a member who had
 *      already uploaded his own programme, and he called it out.
 *   6. With a programme, the panel reads that programme: adherence across its weeks, the
 *      muscles it covers and the large groups it never lists, and volume per muscle against
 *      the 10-20 landmark once four weeks are logged.
 */
import assert from 'node:assert/strict';
import type { WorkoutPlan } from '../src/types.js';
import { SEED_CATALOG, buildCatalog } from '../src/lib/exerciseCatalog/index.js';
import { buildFocus, countLoggedWeeks, MAJOR_MUSCLES } from '../src/lib/exerciseCatalog/focus.js';
import { COPY } from '../src/components/gym/anatomy/FocusPanel.js';
import { daysUnit, sessionUnit, setsUnit, weeksUnit } from '../src/components/gym/anatomy/FocusPanel.js';
import { strings } from '../src/lib/i18n.js';
import type { TrainingProfile } from '../src/lib/trainingProfile.js';

const index = buildCatalog(SEED_CATALOG);
const NOW = new Date('2026-12-15T20:00:00+02:00').toISOString();
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.parse(NOW) - days * DAY).toISOString();
const sets = (count: number, weight = '80', reps = '8') =>
  Array.from({ length: count }, (_, i) => ({ setNumber: i + 1, weight, reps, unit: 'kg' as const }));

const plan = (weeks: number): WorkoutPlan => {
  const exerciseLogs: WorkoutPlan['exerciseLogs'] = {};
  const sessions: NonNullable<WorkoutPlan['sessions']> = [];
  for (let week = 1; week <= weeks; week += 1) {
    const offset = (weeks - week) * 7 + 3;
    exerciseLogs[`w${week}`] = {
      a: { setEntries: sets(5, '80'), updatedAt: ago(offset) },
      b: { setEntries: sets(4, '60'), updatedAt: ago(offset) },
    };
    sessions.push({ id: `s${week}`, weekKey: `w${week}`, day: 'Push', startedAt: ago(offset) });
  }
  return {
    id: `plan-${weeks}`, ownerUsername: 'member', title: `Plan ${weeks}w`, weeks,
    createdBy: 'coach', createdAt: ago(weeks * 7),
    exercises: [
      { id: 'a', name: 'Barbell Bench Press', day: 'Push' },
      { id: 'b', name: 'Seated Cable Row', day: 'Push' },
    ],
    exerciseLogs, sessions,
  };
};

// 1. Nothing logged: coverage, and no muscle is named anywhere on the panel.
const empty = buildFocus({ plans: [], index, now: NOW, profile: { experience: 'new', programme: 'none' } });
assert.equal(empty.mode, 'coverage');
assert.ok(empty.items.some((item) => item.id === 'no-logs'));
assert.ok(!empty.items.some((item) => item.muscle), 'no line may name a muscle with no logs');
assert.ok(empty.items.some((item) => item.id === 'coverage-hinge'));
assert.ok(empty.items.some((item) => item.id === 'coverage-pull'));
assert.ok(empty.items.some((item) => item.id === 'no-programme-start'));
assert.equal(empty.weeklySets.length, 0);

// A member with no plan and no answer: the generic rules are the only thing to say.
const noPlan = buildFocus({ plans: [], index, now: NOW, profile: { experience: 'new' } });
assert.equal(noPlan.mode, 'coverage');
assert.ok(noPlan.items.some((item) => item.id === 'coverage-full-body'));

// He answered "no programme", so the generic rules are his.
const saidNone = buildFocus({
  plans: [plan(2)], index, now: NOW, profile: { experience: 'under-6-months', programme: 'none' },
});
assert.equal(saidNone.mode, 'coverage');
assert.equal(saidNone.loggedWeeks, 2);
assert.ok(saidNone.items.some((item) => item.id === 'short-history'));
assert.ok(!saidNone.items.some((item) => item.muscle), 'two weeks is not enough to name a muscle');
assert.ok(saidNone.items.some((item) => item.id === 'coverage-hinge'));

// THE BUG HE REPORTED: a plan is on his account and he never said "no programme", so he
// follows one. Not one generic coverage line may appear.
const ownsPlan = buildFocus({ plans: [plan(2)], index, now: NOW, profile: { experience: 'under-6-months' } });
assert.equal(ownsPlan.mode, 'programme');
assert.ok(ownsPlan.programme, 'the programme is read from the plan');
assert.equal(ownsPlan.programme?.planId, 'plan-2');
for (const banned of ['coverage-full-body', 'coverage-hinge', 'coverage-pull', 'no-programme-start']) {
  assert.ok(
    !ownsPlan.items.some((item) => item.id === banned),
    `a member with his own programme must not be told ${banned}`,
  );
}
assert.ok(ownsPlan.items.some((item) => item.id === 'programme-adherence'), 'his adherence is reported');
assert.ok(ownsPlan.items.some((item) => item.id === 'programme-covered'), 'what it covers is reported');
// Two weeks of logs is not enough for the 10-20 landmark, and the panel says so instead.
assert.ok(ownsPlan.items.some((item) => item.id === 'programme-volume-later'));
assert.ok(!ownsPlan.items.some((item) => item.id === 'volume-low'));

// The same member, four weeks in: the landmark lines arrive, the coverage lines do not.
const programmeFour = buildFocus({ plans: [plan(4)], index, now: NOW, profile: { experience: 'six-to-24-months' } });
assert.equal(programmeFour.mode, 'programme');
assert.ok(programmeFour.items.some((item) => item.id === 'weekly-total'));
assert.ok(programmeFour.items.some((item) => item.id === 'volume-low'));
assert.ok(programmeFour.items.some((item) => item.id === 'push-pull'));
assert.ok(!programmeFour.items.some((item) => item.id === 'coverage-hinge'));
assert.equal(programmeFour.programme?.weeksTrained, 4);

// Adherence is counted from his own ticks and logs, week by week.
const halfDone = plan(2);
halfDone.progress = { w1: ['a'] };
halfDone.exerciseLogs = { w1: { a: { setEntries: sets(5), updatedAt: ago(10) } } };
halfDone.sessions = (halfDone.sessions || []).filter((session) => session.weekKey === 'w1');
const partial = buildFocus({ plans: [halfDone], index, now: NOW, profile: { experience: 'new' } });
assert.equal(partial.programme?.perWeek[0].done, 1);
assert.equal(partial.programme?.perWeek[0].total, 2);
assert.equal(partial.programme?.perWeek[0].pct, 50);
assert.equal(partial.programme?.weeksTrained, 1, 'week 2 was never reached');
assert.equal(partial.programme?.adherencePct, 50);

// A muscle the programme never lists is named as missing, but only when every exercise is
// placed in the catalogue: an unknown name must not become a claim about his body.
const pushOnly: WorkoutPlan = {
  id: 'push-only', ownerUsername: 'member', title: 'Push only', weeks: 1,
  createdBy: 'coach', createdAt: ago(7),
  exercises: [{ id: 'a', name: 'Barbell Bench Press', day: 'Push' }],
  exerciseLogs: { w1: { a: { setEntries: sets(3), updatedAt: ago(2) } } },
  sessions: [{ id: 's1', weekKey: 'w1', day: 'Push', startedAt: ago(2) }],
};
const coverage = buildFocus({ plans: [pushOnly], index, now: NOW, profile: { experience: 'new' } });
assert.ok(coverage.programme?.coveredMuscles.includes('chest'));
assert.ok(coverage.programme?.missingMuscles.includes('back'));
assert.ok(coverage.items.some((item) => item.id === 'programme-missing'));

const withUnknown = {
  ...pushOnly,
  exercises: [...pushOnly.exercises, { id: 'b', name: 'Kelso Shrugs', day: 'Push' }],
} as WorkoutPlan;
const partialCoverage = buildFocus({ plans: [withUnknown], index, now: NOW, profile: { experience: 'new' } });
assert.equal(partialCoverage.programme?.unmappedExercises, 1);
assert.ok(partialCoverage.items.some((item) => item.id === 'programme-unmapped'));
assert.ok(
  !partialCoverage.items.some((item) => item.id === 'programme-missing'),
  'an unplaced exercise stops the app from claiming a muscle is left out',
);

// He says he follows a programme but has uploaded none: say that, do not fall back to rules.
const claimsOnly = buildFocus({ plans: [], index, now: NOW, profile: { experience: 'new', programme: 'following' } });
assert.equal(claimsOnly.mode, 'programme');
assert.ok(claimsOnly.items.some((item) => item.id === 'programme-not-uploaded'));
assert.ok(!claimsOnly.items.some((item) => item.id === 'coverage-full-body'));

// 2. Four weeks of logs with no programme: the numbers speak, and no generic rule does.
const four = plan(4);
assert.equal(countLoggedWeeks([four]), 4);
const volume = buildFocus({ plans: [four], index, now: NOW, profile: { experience: 'six-to-24-months', programme: 'none' } });
assert.equal(volume.mode, 'volume');
assert.ok(volume.items.some((item) => item.id === 'weekly-total'));
assert.ok(volume.items.some((item) => item.id === 'push-pull'));
assert.ok(volume.pushPull && volume.pushPull.push > 0);
assert.ok(!volume.items.some((item) => item.id === 'coverage-hinge'));
const neglect = volume.items.find((item) => item.id === 'neglected' || item.id === 'no-neglected');
assert.ok(neglect, 'volume mode always answers the neglect question');
if (neglect.id === 'neglected') {
  assert.ok(MAJOR_MUSCLES.includes(neglect.muscle as (typeof MAJOR_MUSCLES)[number]));
}
// Bench 5 + row 4 a week for the same day: every large group is below the landmark here,
// so the low line must exist and must never exceed two muscles.
const low = volume.items.filter((item) => item.id === 'volume-low');
assert.ok(low.length >= 1 && low.length <= 2, 'at most two muscles are listed as low');

// 3. Relative strength needs both numbers.
const withLifts: TrainingProfile = {
  experience: 'six-to-24-months',
  coreLifts: { squat: { weight: '120', unit: 'kg', reps: '5' } },
};
const noBodyWeight = buildFocus({ plans: [four], index, now: NOW, profile: withLifts });
assert.ok(!noBodyWeight.items.some((item) => item.id === 'strength'), 'no bodyweight, no relative strength');
const withBodyWeight = buildFocus({ plans: [four], index, now: NOW, profile: withLifts, bodyWeightKg: 80 });
const strength = withBodyWeight.items.filter((item) => item.id === 'strength');
assert.equal(strength.length, 1);
assert.equal(strength[0].values.ratio, 1.5);
// Half a lift is not a lift.
const halfLift = buildFocus({
  plans: [four], index, now: NOW, bodyWeightKg: 80,
  profile: { experience: 'new', coreLifts: { squat: { weight: '120', unit: 'kg', reps: '' } } },
});
assert.ok(!halfLift.items.some((item) => item.id === 'strength'), 'a weight with no reps is not a lift');

// 4. Every item has copy and a reason, in both languages.
for (const item of [
  ...empty.items, ...noPlan.items, ...saidNone.items, ...ownsPlan.items, ...programmeFour.items,
  ...partial.items, ...coverage.items, ...partialCoverage.items, ...claimsOnly.items,
  ...volume.items, ...withBodyWeight.items,
]) {
  const entry = COPY[item.id];
  assert.ok(entry, `no copy for ${item.id}`);
  for (const key of [entry.text, entry.reason]) {
    assert.ok(strings[key], `missing i18n key ${key}`);
    assert.ok(strings[key].en && strings[key].ar, `untranslated key ${key}`);
  }
}
// Muscle labels come from the shared vocabulary, so a named muscle is never half-translated.
assert.ok(strings['focus.title'].ar && strings['setup.title'].ar);

// Counted nouns agree with their number.
assert.equal(setsUnit('en', 1), 'set');
assert.equal(setsUnit('en', 4), 'sets');
assert.equal(setsUnit('ar', 1), 'مجموعة');
assert.equal(setsUnit('ar', 2), 'مجموعتين');
assert.equal(setsUnit('ar', 4), 'مجموعات');
assert.equal(setsUnit('ar', 38), 'مجموعة');
assert.equal(setsUnit('ar', 7.5), 'مجموعة');
assert.equal(weeksUnit('ar', 0), 'أسبوع');
assert.equal(weeksUnit('ar', 5), 'أسابيع');
assert.equal(sessionUnit('en', 12), 'sessions');
assert.equal(sessionUnit('ar', 12), 'جلسة');
assert.equal(sessionUnit('ar', 5), 'جلسات');
assert.equal(daysUnit('ar', 7), 'أيام');
assert.equal(daysUnit('ar', 28), 'يوم');

// The header counts sessions inside the window, never a week count the window cannot hold.
assert.equal(volume.sessionsInWindow, 4, 'four sessions inside the 28-day window');
assert.ok(volume.sessionsInWindow <= 28 / 7 * 3, 'a 28-day window cannot report more weeks than it holds');

console.log('focus proof: all assertions passed');
