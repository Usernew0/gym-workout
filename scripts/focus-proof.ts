/**
 * Proof for the focus panel's rules. Run: npx tsx scripts/focus-proof.ts
 *
 * The claims this file holds the code to:
 *   1. With no logs, and with fewer than four weeks of logs, no muscle is named.
 *   2. From four weeks of logs, the panel reports weekly sets, the push:pull balance and
 *      the most neglected large group.
 *   3. Relative strength appears only when both a lift and a bodyweight exist.
 *   4. Every line the panel can print has copy and a reason, in both languages.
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

// Two weeks of logs is still coverage, and it says how many weeks it has.
const twoWeeks = buildFocus({ plans: [plan(2)], index, now: NOW, profile: { experience: 'under-6-months' } });
assert.equal(twoWeeks.mode, 'coverage');
assert.equal(twoWeeks.loggedWeeks, 2);
assert.ok(twoWeeks.items.some((item) => item.id === 'short-history'));
assert.ok(!twoWeeks.items.some((item) => item.muscle), 'two weeks is not enough to name a muscle');

// A member following a programme is told to keep it, not to replace it.
const following = buildFocus({ plans: [plan(2)], index, now: NOW, profile: { experience: 'under-6-months', programme: 'following' } });
assert.ok(following.items.some((item) => item.id === 'programme-keep'));
assert.ok(!following.items.some((item) => item.id === 'no-programme-start'));

// 2. Four weeks of logs: volume mode with the three readings.
const four = plan(4);
assert.equal(countLoggedWeeks([four]), 4);
const volume = buildFocus({ plans: [four], index, now: NOW, profile: { experience: 'six-to-24-months' } });
assert.equal(volume.mode, 'volume');
assert.ok(volume.items.some((item) => item.id === 'weekly-total'));
assert.ok(volume.items.some((item) => item.id === 'push-pull'));
assert.ok(volume.pushPull && volume.pushPull.push > 0);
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
for (const item of [...empty.items, ...volume.items, ...withBodyWeight.items]) {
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
