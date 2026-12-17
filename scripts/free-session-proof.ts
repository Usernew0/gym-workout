/**
 * A workout outside the plan: the session model, and what it does and does not change.
 *
 * The case that matters is a member who records free work on a day their plan already covers, so
 * this proof pins the three places a session could leak into: the streak, the records, and the
 * muscle-set chart. Two of them are deliberately unchanged, and the proof says so out loud rather
 * than leaving it to be discovered.
 */
import {
  addSet, deleteSession, matchedExercise, mergeSession, newSession, removeSet,
  sessionDayContribution, sessionHasWork, sessionSignature, sessionsOn, summariseSession, unmatchedExercise,
  updateSet,
  type FreeSession,
} from '../src/lib/freeSession';
import { scanDays, streaks } from '../src/lib/streak';
import fs from 'node:fs';
import path from 'node:path';
import { checkSet, excludedSets, sortSessions } from '../src/lib/freeSession';
import { createSessionLoader, refreshAfterSave } from '../src/lib/freeSessionLoader';
import {
  FREE_SESSION_CAPS,
  FREE_SESSIONS_COLLECTION,
  sanitizeFreeSession,
  sessionsFromRecords,
  toSessionRecord,
} from '../src/lib/freeSessionRecord';
import { buildCatalog, buildRecords, SEED_CATALOG } from '../src/lib/exerciseCatalog/index.js';
import { aggregateMuscleFocus } from '../src/lib/exerciseCatalog/aggregate';
import type { ExerciseLogEntry, SetLogEntry, WorkoutPlan } from '../src/types';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) { passed += 1; return; }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};
const eq = (label: string, actual: unknown, expected: unknown) =>
  check(label, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });

const CAIRO = 120;
const DAY = '2026-12-13';

const set = (setNumber: number, weight: string, reps: string, extra: Partial<SetLogEntry> = {}): SetLogEntry =>
  ({ setNumber, weight, reps, unit: 'kg', ...extra });

/** A session with two exercises: bench (matched) and a machine the catalogue does not know. */
const session = (): FreeSession => {
  const base = newSession(DAY, 1765620000000, 'Push day');
  return {
    ...base,
    startedAt: '2026-12-13T17:00:00+02:00',
    endedAt: '2026-12-13T18:05:00+02:00',
    exercises: [
      { ...matchedExercise(1, { id: 'ex.barbell-bench-press', name: 'Bench Press' }),
        sets: [set(1, '40', '10', { setType: 'warmup' }), set(2, '80', '8'), set(3, '82.5', '6')] },
      { ...unmatchedExercise(2, 'Mystery Chest Machine'), sets: [set(1, '60', '12')] },
    ],
  };
};

// ---------------------------------------------------------------- what a session says about itself
const summary = summariseSession(session());
eq('the working sets are counted, warm-ups are not', [summary.workingSets, summary.warmupSets], [3, 1]);
eq('volume is the working sets only', summary.volumeKg, 80 * 8 + 82.5 * 6 + 60 * 12);
eq('the duration comes from the session\'s own start and end', summary.durationMinutes, 65);
eq('the exercises with work are counted', summary.exercises, 2);
eq('an exercise the catalogue does not know is reported, not folded in', summary.unmatched, ['Mystery Chest Machine']);

const noEnd = summariseSession({ ...session(), endedAt: undefined });
eq('no end means no duration', noEnd.durationMinutes, null);
eq('and it says which end is missing', noEnd.durationMissing, 'noEnd');
const noStart = summariseSession({ ...session(), startedAt: undefined });
eq('no start means no duration either', [noStart.durationMinutes, noStart.durationMissing], [null, 'noStart']);
const backwards = summariseSession({ ...session(), startedAt: '2026-12-13T18:05:00+02:00', endedAt: '2026-12-13T17:00:00+02:00' });
eq('an end before the start is refused rather than shown as negative', [backwards.durationMinutes, backwards.durationMissing], [null, 'outOfOrder']);

const empty = newSession(DAY, 1);
check('a session with no sets is not work', !sessionHasWork(empty));
eq('and it makes no day contribution', sessionDayContribution(empty), null);
const warmupOnly = { ...empty, exercises: [{ ...matchedExercise(1, { id: 'ex.barbell-bench-press', name: 'Bench Press' }), sets: [set(1, '40', '10', { setType: 'warmup' })] }] };
check('a session of warm-ups only is not work either', !sessionHasWork(warmupOnly));
eq('and contributes no day', sessionDayContribution(warmupOnly), null);

// ---------------------------------------------------------------- editing a session
const twoSets = { ...empty, exercises: [{ ...matchedExercise(1, { id: 'ex.barbell-bench-press', name: 'Bench Press' }), sets: [set(1, '80', '8'), set(2, '85', '6')] }] };
const withThree = { ...twoSets, exercises: [{ ...twoSets.exercises[0], sets: addSet(twoSets.exercises[0], 'kg').sets }] };
eq('a new set is numbered after the last one', withThree.exercises[0].sets.map((s) => s.setNumber), [1, 2, 3]);
const removed = removeSet(withThree, withThree.exercises[0].id, 2);
eq('removing a set renumbers the rest so there is no hole', removed.exercises[0].sets.map((s) => s.setNumber), [1, 2]);
eq('and the weights stay in order', removed.exercises[0].sets.map((s) => s.weight), ['80', '']);
const patched = updateSet(twoSets, twoSets.exercises[0].id, 2, { weight: '90', setType: 'drop' });
eq('a patch lands on the set it names', patched.exercises[0].sets[1], { setNumber: 2, weight: '90', reps: '6', unit: 'kg', setType: 'drop' });
eq('and leaves the other set alone', patched.exercises[0].sets[0].weight, '80');
eq('a warm-up patch changes what counts', summariseSession(updateSet(twoSets, twoSets.exercises[0].id, 1, { setType: 'warmup' })).workingSets, 1);

// ---------------------------------------------------------------- saving a session
const list = mergeSession(mergeSession([], session()), { ...newSession('2026-12-12', 2), exercises: [] });
eq('sessions are newest day first', list.map((s) => s.date), ['2026-12-13', '2026-12-12']);
const replaced = mergeSession(list, { ...session(), title: 'Push day, corrected' });
eq('saving the same session replaces it rather than adding a row', replaced.length, 2);
eq('and keeps the correction', replaced[0].title, 'Push day, corrected');
eq('deleting removes exactly one', deleteSession(replaced, replaced[0].id).length, 1);
eq('the sessions on a day are the ones dated that day', sessionsOn(replaced, DAY).length, 1);

// ---------------------------------------------------------------- the plan day it lands on
const planLogs: Record<string, Record<string, ExerciseLogEntry>> = {
  w1: {
    'plan-ex-1': {
      setEntries: [{
        setNumber: 1, weight: '100', reps: '5', unit: 'kg',
        performedAt: '2026-12-13T09:00:00+02:00', performedOffsetMinutes: CAIRO,
      }],
    },
  },
};
const contribution = sessionDayContribution(session())!;
const planOnly = scanDays(planLogs, CAIRO);
const withFree = scanDays(planLogs, CAIRO, 'kg', [contribution]);

eq('the plan day is one day either way', [planOnly.days.length, withFree.days.length], [1, 1]);
eq('the free session adds its sets to the same day rather than making a second one',
  withFree.days[0].sets, planOnly.days[0].sets + contribution.sets);
eq('and adds its volume to that day', withFree.days[0].volumeKg, Math.round((planOnly.days[0].volumeKg + contribution.volumeKg) * 10) / 10);
eq('the plan work is untouched by the free session', planOnly.days[0].sets, 1);
eq('the streak counts the same day once', [streaks(planOnly.days, DAY).current, streaks(withFree.days, DAY).current], [1, 1]);

// A free session on a day the plan does not cover is the other half of the same question.
const freeOnlyDay = { ...session(), date: '2026-12-14' };
const freeContribution = sessionDayContribution(freeOnlyDay)!;
const planWithoutThatDay = scanDays(planLogs, CAIRO);
const withFreeNextDay = scanDays(planLogs, CAIRO, 'kg', [freeContribution]);
eq('without counting free work, the day the plan misses is not a training day',
  planWithoutThatDay.days.map((d) => d.date), ['2026-12-13']);
eq('with free work counted, that day becomes a training day',
  withFreeNextDay.days.map((d) => d.date), ['2026-12-14', '2026-12-13']);
eq('and the streak runs across both days', streaks(withFreeNextDay.days, '2026-12-14').current, 2);

// ---------------------------------------------------------------- the two surfaces that do not move
// Both read plans, and a free session is not a plan, so neither can pick one up by accident. These
// are real calls into those modules rather than an assertion about intent.
const index = buildCatalog(SEED_CATALOG);

const plan: WorkoutPlan = {
  id: 'plan-a', ownerUsername: 'member', title: 'PPL', weeks: 2, defaultWeightUnit: 'kg',
  createdBy: 'admin', createdAt: '2026-12-01T10:00:00Z',
  exercises: [{ id: 'plan-ex-1', name: 'Bench Press', day: 'Day 1', sets: '1', reps: '5' }],
  exerciseLogs: planLogs,
};
const records = buildRecords([plan], index);
const planRecords = records.byExercise.get('ex.barbell-bench-press');
eq('records see the plan\'s own set and nothing from the free session', planRecords?.sets ?? null, 1);
eq('and no record exists for the free session\'s unmatched exercise',
  [...records.unmatched.keys()].length, 0);
const focus = aggregateMuscleFocus([plan], { now: new Date('2026-12-13T12:00:00+02:00'), windowDays: 30, index });
eq('the muscle chart counts the plan\'s one set, not the session\'s four', focus.totals.workingSets, 1);
check('a session is not a plan, so passing sessions where plans are expected is a type error rather than a silent merge',
  !('exerciseLogs' in session()));
check('a free session never writes into the plan\'s exerciseLogs',
  Object.keys(planLogs.w1).length === 1 && planLogs.w1['plan-ex-1'].setEntries?.length === 1);

// --------------------------------------------------- what the server stores ---
// Nothing on the server checks these numbers: the member writes straight to their own
// document. So the bounds are applied on the way in from the database, and anything that
// fails is named rather than quietly added up.

const stored = (extra: Partial<SetLogEntry> = {}, weight = '80', reps = '8'): FreeSession => {
  const base = newSession(DAY, 1765620000001, 'Push day');
  return {
    ...base,
    exercises: [{ id: 'fse-1', name: 'Bench Press', catalogueId: 'ex.barbell-bench-press', sets: [set(1, weight, reps, extra)] }],
  };
};

eq('a sound set passes', checkSet(set(1, '80', '8')), null);
eq('a zero weight cannot count', checkSet(set(1, '0', '8')), 'weight');
eq('a negative weight cannot count', checkSet(set(1, '-20', '8')), 'weight');
eq('more than a thousand reps cannot count', checkSet(set(1, '80', '1001')), 'reps');
eq('half a rep cannot count', checkSet(set(1, '80', '8.5')), 'reps');
eq('an rpe above ten cannot count', checkSet(set(1, '80', '8', { rpe: '12' })), 'rpe');
eq('a negative rir cannot count', checkSet(set(1, '80', '8', { rir: '-1' })), 'rir');
eq('a unit the app does not know cannot count', checkSet({ ...set(1, '80', '8'), unit: 'stone' as any }), 'unit');
eq('an empty row is not a failure, it is not a set', checkSet({ setNumber: 1, weight: '', reps: '', unit: 'kg' }), null);

const mixed = summariseSession({
  ...stored(),
  exercises: [
    { id: 'fse-1', name: 'Bench Press', catalogueId: 'ex.barbell-bench-press', sets: [set(1, '80', '8'), set(2, '0', '8')] },
    { id: 'fse-2', name: 'Row', sets: [set(1, '60', '8', { rpe: '12' })] },
  ],
});
eq('the bad set is out of the working count', mixed.workingSets, 1);
eq('and out of the volume', mixed.volumeKg, 640);
eq('it is named, with the exercise and the set', mixed.excluded.map((row) => `${row.exerciseName}#${row.setNumber}:${row.reason}`), ['Bench Press#2:weight', 'Row#1:rpe']);
eq('the exercise with only a bad set is not counted as an exercise', mixed.exercises, 1);
eq('the session-level list agrees', excludedSets({ ...stored(), exercises: [{ id: 'fse-2', name: 'Row', sets: [set(1, '60', '8', { rir: '30' })] }] }).map((row) => row.reason), ['rir']);
check('a session whose only set is bad holds no work', sessionHasWork(stored({}, '0', '8')) === false);
eq('and contributes nothing to the streak', sessionDayContribution(stored({}, '0', '8')), null);
check('a session with one sound set still counts', sessionHasWork(stored()) === true);

// The record: the shape the rules accept and the caps they enforce.
const many: FreeSession = {
  ...newSession(DAY, 1765620000002),
  title: 't'.repeat(300),
  note: 'n'.repeat(300),
  exercises: Array.from({ length: 70 }, (_, index) => ({
    id: `fse-${index}`,
    name: `Exercise ${index}`,
    sets: Array.from({ length: 40 }, (_, row) => set(row + 1, '40', '10')),
  })),
};
const record = toSessionRecord(many, '  Ebrahim ');
eq('the owner is stored lowercase and trimmed', record.ownerUsername, 'ebrahim');
eq('the title is capped', record.title?.length, FREE_SESSION_CAPS.title);
eq('the note is capped', record.note?.length, FREE_SESSION_CAPS.note);
eq('exercises are capped', record.exercises.length, FREE_SESSION_CAPS.exercises);
eq('sets per exercise are capped', record.exercises[0].sets.length, FREE_SESSION_CAPS.setsPerExercise);
check('the id is the model id, so saving twice replaces', record.id === many.id);
check('and the record carries both timestamps', Boolean(record.createdAt) && Boolean(record.updatedAt));
check('the collection is the one the rules name', FREE_SESSIONS_COLLECTION === 'freeSessions');

eq('a record with no local day is refused', sanitizeFreeSession({ id: 'fs-x', exercises: [] }), null);
eq('a record with no id is refused', sanitizeFreeSession({ date: DAY }, ''), null);
const back = sanitizeFreeSession(
  { ...record, exercises: [{ id: 'fse-1', name: 'Bench', sets: [{ setNumber: 1, weight: 80, reps: 8, unit: 'kg', setType: 'drop', rpe: 8 }] }] },
  'fs-fallback'
);
eq('the numbers come back as text, not numbers', back?.exercises[0].sets[0].weight, '80');
eq('a drop set keeps its type', back?.exercises[0].sets[0].setType, 'drop');
eq('an rpe that is not a string is dropped rather than coerced', back?.exercises[0].sets[0].rpe, undefined);
eq('the owner field is not carried into the model', (back as any)?.ownerUsername, undefined);
const listed = sessionsFromRecords([
  { id: 'a', data: { date: '2026-12-10', exercises: [] } },
  { id: 'b', data: { date: DAY, exercises: [] } },
  { id: 'c', data: { exercises: [] } },
]);
eq('the unreadable document is left out and the rest are newest first', listed.map((row) => row.id), ['b', 'a']);
eq('one order for every list', sortSessions(listed).map((row) => row.id), ['b', 'a']);
// Firestore applies a write to the local cache before the server accepts it, so a read can hand
// back a document that is not recorded anywhere. Only what the server holds is a session.
const withPending = sessionsFromRecords([
  { id: 'landed', data: { date: DAY, exercises: [] }, pending: false },
  { id: 'in-flight', data: { date: DAY, exercises: [] }, pending: true },
  { id: 'no-flag', data: { date: DAY, exercises: [] } },
]);
eq('a document the server has not accepted is not a recorded session',
  withPending.map((row) => row.id).sort(), ['landed', 'no-flag']);

// The card says "saved" about one set of numbers. Change them and it must stop saying so.
const savedSession: FreeSession = {
  id: 'fs-99',
  date: DAY,
  exercises: [{ id: 'fse-1', name: 'Bench Press', catalogueId: 'ex.barbell-bench-press', sets: [{ setNumber: 1, weight: '80', reps: '8', unit: 'kg' }] }],
};
eq('the same session has the same signature twice', sessionSignature(savedSession), sessionSignature({ ...savedSession }));
check('a changed number is a different session',
  sessionSignature(savedSession) !== sessionSignature({ ...savedSession, exercises: [{ ...savedSession.exercises[0], sets: [{ setNumber: 1, weight: '85', reps: '8', unit: 'kg' }] }] }));
check('so is an added set',
  sessionSignature(savedSession) !== sessionSignature({ ...savedSession, exercises: [{ ...savedSession.exercises[0], sets: [...savedSession.exercises[0].sets, { setNumber: 2, weight: '80', reps: '6', unit: 'kg' }] }] }));
check('so is a start time pressed after the save',
  sessionSignature(savedSession) !== sessionSignature({ ...savedSession, startedAt: '2026-12-13T17:00:00+02:00' }));
eq('a timestamp stamped by the write is not a change the member made',
  sessionSignature(savedSession), sessionSignature({ ...savedSession, updatedAt: '2026-12-13T18:00:00.000Z' }));

// The rules are the other half of the contract, so they are read here rather than trusted.
const rulesText = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');
const rulesBlock = rulesText.slice(rulesText.indexOf('match /freeSessions/'), rulesText.indexOf('match /user_secrets/'));
check('the collection has its own rules block', rulesBlock.includes('match /freeSessions/{sessionId}'));
check(
  'the owner key is the username and nothing else',
  rulesBlock.includes('request.resource.data.ownerUsername.lower() == myUsername().lower()') && !rulesBlock.includes('ownerUid')
);
check('it is pinned on update', rulesBlock.includes('request.resource.data.ownerUsername == resource.data.ownerUsername'));
check('the day is pinned too, so the id cannot drift from its day', rulesBlock.includes('request.resource.data.date == resource.data.date'));
check('an admin may read', rulesBlock.includes('|| isAdmin()'));
check('and an admin may not write or delete', !/allow (create|update|delete)[^;]*isAdmin/.test(rulesBlock));
check('the caps are in the rules, not only in the client', rulesBlock.includes('title.size() <= 200') && rulesBlock.includes('exercises.size() <= 60'));
check('the rules say why an admin cannot delete', /destructive act on someone else's data/.test(rulesText));

// ------------------------------------------------- reading them back in ---
// The loader is the other half of the write: it must read once, keep the last good list when a
// read fails, and refresh only after a save that reported it landed.
const runLoader = async () => {
  let calls = 0;
  let fail = false;
  const read = async () => {
    calls += 1;
    if (fail) throw new Error('network down');
    return [stored()];
  };
  const loader = createSessionLoader(read, 'ebrahim');
  const seen: number[] = [];
  loader.subscribe((state) => seen.push(state.sessions.length));
  eq('nothing is read before the mount asks', calls, 0);
  const first = await loader.load();
  eq('the mount reads once', calls, 1);
  eq('and gets the sessions', first.length, 1);
  eq('with loading finished', loader.get().loading, false);
  check('the subscriber saw the list arrive', seen.includes(1), seen);

  fail = true;
  const afterFailure = await loader.load();
  eq('a failed read keeps the list it had', afterFailure.length, 1);
  eq('and reports why', loader.get().error, 'network down');
  eq('the list is still the one that worked', loader.get().sessions.length, 1);

  fail = false;
  let refreshes = 0;
  check('a save that landed asks for a refresh', refreshAfterSave({ ok: true }, () => { refreshes += 1; }) === true && refreshes === 1);
  check('a refused save does not', refreshAfterSave({ ok: false }, () => { refreshes += 1; }) === false && refreshes === 1);
  await loader.load();
  eq('a refresh reads again', calls, 3);
  eq('and the error is gone', loader.get().error, null);
};
await runLoader();

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
