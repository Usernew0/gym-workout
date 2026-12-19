/**
 * Proof run for the superset flow (A5).
 *
 *   npx tsx scripts/superset-proof.ts
 *
 * It asserts the two rules that decide whether the strip is honest: which exercises count
 * as one group, and what rest applies between partners. Fixtures only, no network.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { WorkoutPlan } from '../src/types';
import {
  restAfterRound,
  restBetweenPartners,
  supersetGroup,
  supersetPosition,
} from '../src/lib/supersetFlow';

let passed = 0;
const failures: string[] = [];
function check(label: string, condition: boolean, detail?: unknown) {
  if (condition) { passed += 1; return; }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
}
const eq = (label: string, actual: unknown, expected: unknown) =>
  check(label, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });

const plan = (over: Partial<WorkoutPlan>): WorkoutPlan => ({
  id: 'plan-ss', ownerUsername: 'member', title: 'Superset Plan', weeks: 2,
  exercises: [], createdBy: 'coach', createdAt: '2026-12-13T09:00:00+02:00', ...over,
});

const labelled = plan({
  exercises: [
    { id: 'a', name: 'Cable Fly', day: 'Push', sets: '3', isSuperset: true, supersetGroup: 'SS1', restSeconds: 120 },
    { id: 'b', name: 'Incline Dumbbell Press', day: 'Push', sets: '2', isSuperset: true, supersetGroup: 'SS1', restSeconds: 60 },
    { id: 'c', name: 'Cable Lateral Raise', day: 'Push', sets: '3', isSuperset: true, supersetGroup: 'SS1' },
    { id: 'd', name: 'Face Pull', day: 'Push', sets: '3', isSuperset: true, supersetGroup: 'SS2' },
    { id: 'e', name: 'Barbell Row', day: 'Pull', sets: '3' },
  ],
});

// ---------------------------------------------------------------- one group
eq('a label groups exactly its own exercises',
  supersetGroup(labelled, 'a').map((ex) => ex.id), ['a', 'b', 'c']);
eq('another label is another group',
  supersetGroup(labelled, 'd').map((ex) => ex.id), ['d']);
eq('a plain exercise belongs to no superset', supersetGroup(labelled, 'e'), []);
eq('a group of one has no position', supersetPosition(labelled, 'd', {}), null);

const unlabelled = plan({
  exercises: [
    { id: 'u1', name: 'Leg Extension', day: 'Legs', sets: '3', isSuperset: true },
    { id: 'u2', name: 'Leg Curl', day: 'Legs', sets: '3', isSuperset: true },
    { id: 'u3', name: 'Calf Raise', day: 'Other', sets: '3', isSuperset: true },
  ],
});
eq('unlabeled supersets group only within their own day',
  supersetGroup(unlabelled, 'u1').map((ex) => ex.id), ['u1', 'u2']);

// ---------------------------------------------------------------- where the member is
const start = supersetPosition(labelled, 'a', {});
eq('the group label is reported', start?.group, 'SS1');
eq('three partners are counted', start?.partners, 3);
eq('the rounds come from the shortest partner', start?.rounds, 2);
eq('the first round is the round in progress', start?.round, 1);
eq('from the first partner, next is the second', start?.next, { exerciseId: 'b', name: 'Incline Dumbbell Press', setNumber: 1 });
eq('nothing is finished before a set is logged', start?.finished, false);

eq('from the last partner, next is the first partner of the next round',
  supersetPosition(labelled, 'c', {})?.next, { exerciseId: 'a', name: 'Cable Fly', setNumber: 2 });

const midway = supersetPosition(labelled, 'b', { a: 1, b: 1, c: 1 });
eq('a completed round moves the round on', midway?.round, 2);
eq('and points at the partner after this one', midway?.next, { exerciseId: 'c', name: 'Cable Lateral Raise', setNumber: 2 });

const done = supersetPosition(labelled, 'a', { a: 2, b: 2, c: 2 });
eq('the group reports itself finished', done?.finished, true);
eq('and points at nobody', done?.next, null);

// a partner that stops early ends the group: the shortest count decides
eq('a partner who stops early finishes the group',
  supersetPosition(labelled, 'a', { a: 3, b: 2, c: 3 })?.finished, true);

// ---------------------------------------------------------------- rest
eq('between partners the shorter rest wins',
  restBetweenPartners(120, 60, 90), { seconds: 60, basis: 'shorter' });
eq('with one rest set, that one is used', restBetweenPartners(undefined, 45, 90), { seconds: 45, basis: 'own' });
eq('with no rest anywhere, the Profile default is used, and it says so',
  restBetweenPartners(undefined, undefined, 90), { seconds: 90, basis: 'fallback' });
eq('a zero rest is not a rest', restBetweenPartners(0, 0, 90), { seconds: 90, basis: 'fallback' });
eq('after the round the exercise\'s own rest applies', restAfterRound(120, 90), { seconds: 120, basis: 'own' });
eq('after the round with no rest set, the default applies', restAfterRound(undefined, 90), { seconds: 90, basis: 'fallback' });

// ---------------------------------------------------------------- his sheet: one label, three days
/* His plan writes "SUPERSET (SUPERSET)" on every superset row: 5A/5B on DAY 1, 7A/7B on DAY 2,
   6A/6B on DAY 4. A label names a group inside one day, so that is three supersets of two. */
const hisSheet = plan({
  exercises: [
    { id: 's5a', name: '5A. T-Bar Row (Superset A)', day: 'DAY 1 — TORSO A', sets: '3', isSuperset: true, supersetGroup: 'SUPERSET (SUPERSET)' },
    { id: 's5b', name: '5B. Kelso Shrugs (Superset A)', day: 'DAY 1 — TORSO A', sets: '3', isSuperset: true, supersetGroup: 'SUPERSET (SUPERSET)' },
    { id: 's7a', name: '7A. Preacher Curl (Superset A)', day: 'DAY 2 — LIMBS A', sets: '2', isSuperset: true, supersetGroup: 'SUPERSET (SUPERSET)' },
    { id: 's7b', name: '7B. Wrist Flexors (Superset A)', day: 'DAY 2 — LIMBS A', sets: '2', isSuperset: true, supersetGroup: 'SUPERSET (SUPERSET)' },
    { id: 's6a', name: '6A. Dead Hang (Superset A)', day: 'DAY 4 — LIMBS B', sets: '2', isSuperset: true, supersetGroup: 'SUPERSET (SUPERSET)' },
    { id: 's6b', name: '6B. Reverse Curl (Superset A)', day: 'DAY 4 — LIMBS B', sets: '2', isSuperset: true, supersetGroup: 'SUPERSET (SUPERSET)' },
  ],
});
eq('DAY 1 is its own group of two', supersetGroup(hisSheet, 's5a').map((ex) => ex.id), ['s5a', 's5b']);
eq('DAY 2 is its own group of two', supersetGroup(hisSheet, 's7a').map((ex) => ex.id), ['s7a', 's7b']);
eq('DAY 4 is its own group of two', supersetGroup(hisSheet, 's6b').map((ex) => ex.id), ['s6a', 's6b']);
eq('the last partner on DAY 1 points back at the first, not at another day',
  supersetPosition(hisSheet, 's5b', { s5a: 1, s5b: 1 })?.next?.exerciseId, 's5a');
/* Week 5 as he left it: 5A and 5B hold 3 sets each, the other days hold nothing. */
const hisWeek = { s5a: 3, s5b: 3, s7a: 0, s7b: 0, s6a: 0, s6b: 0 };
eq('DAY 1 runs three rounds, not two', supersetPosition(hisSheet, 's5a', hisWeek)?.rounds, 3);
eq('and DAY 1 reports itself finished', supersetPosition(hisSheet, 's5a', hisWeek)?.finished, true);
eq('DAY 2 is untouched by what DAY 1 logged', supersetPosition(hisSheet, 's7a', hisWeek)?.round, 1);
eq('DAY 2 is not finished', supersetPosition(hisSheet, 's7a', hisWeek)?.finished, false);
eq('two partners, never six', supersetPosition(hisSheet, 's5a', hisWeek)?.partners, 2);
/* A label used on one day still means one group, however many exercises carry it. */
eq('a label inside one day still groups all of them',
  supersetGroup(labelled, 'a').map((ex) => ex.id), ['a', 'b', 'c']);

// ---------------------------------------------------------------- report
const OUT_DIR = resolve(process.cwd(), 'tmp/superset-proof');
mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(resolve(OUT_DIR, 'report.json'), JSON.stringify({
  passed, failures,
  sample: {
    start: supersetPosition(labelled, 'a', {}),
    midway: supersetPosition(labelled, 'b', { a: 1, b: 1, c: 1 }),
    done: supersetPosition(labelled, 'a', { a: 2, b: 2, c: 2 }),
  },
}, null, 2));

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
