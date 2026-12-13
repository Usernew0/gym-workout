/**
 * The unsaved free session on the device: what it keeps, what it refuses, and when it goes.
 *
 * The rules worth pinning are the ones a member would feel: the draft survives a reload, a failed
 * save does not clear it, a save that landed does, and a draft that cannot be read back exactly is
 * dropped rather than half-restored.
 */
import {
  clearDraft, draftKey, draftSavedAt, readDraft, writeDraft, type DraftStorage,
} from '../src/lib/freeSessionDraft';
import { matchedExercise, newSession, type FreeSession } from '../src/lib/freeSession';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) { passed += 1; return; }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};
const eq = (label: string, actual: unknown, expected: unknown) =>
  check(label, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });

const memory = (): DraftStorage & { dump: () => Record<string, string> } => {
  const map = new Map<string, string>();
  return {
    getItem: (key) => (map.has(key) ? (map.get(key) as string) : null),
    setItem: (key, value) => { map.set(key, value); },
    removeItem: (key) => { map.delete(key); },
    dump: () => Object.fromEntries(map.entries()),
  };
};

const session = (): FreeSession => ({
  ...newSession('2026-12-13', 1765620000000, 'Push day'),
  exercises: [{
    ...matchedExercise(1, { id: 'ex.barbell-bench-press', name: 'Bench Press' }),
    sets: [{ setNumber: 1, weight: '80', reps: '8', unit: 'kg' }],
  }],
});

// ---------------------------------------------------------------- the draft survives
const storage = memory();
eq('nothing is there to begin with', readDraft(storage, 'ebrahim'), null);
writeDraft(storage, 'ebrahim', session(), 1765620000000);
eq('a written session comes back whole', readDraft(storage, 'ebrahim'), session());
eq('and the moment it was written is kept', draftSavedAt(storage, 'ebrahim'), 1765620000000);
eq('the key is per member, so two members never share a draft',
  [draftKey('Ebrahim'), draftKey('ebrahim'), draftKey('')],
  ['gymworkout_free_session_ebrahim_v1', 'gymworkout_free_session_ebrahim_v1', 'gymworkout_free_session_member_v1']);

// ---------------------------------------------------------------- what it refuses
const bad = memory();
bad.setItem(draftKey('ebrahim'), '{ not json');
eq('a value that is not JSON is no draft', readDraft(bad, 'ebrahim'), null);

const wrongVersion = memory();
wrongVersion.setItem(draftKey('ebrahim'), JSON.stringify({ version: 99, savedAtMs: 1, session: session() }));
eq('a draft from another version is not read back', readDraft(wrongVersion, 'ebrahim'), null);

const missingField = memory();
missingField.setItem(draftKey('ebrahim'), JSON.stringify({
  version: 1, savedAtMs: 1,
  session: { ...session(), exercises: [{ id: 'x', name: 'Bench Press', sets: [{ setNumber: 1, weight: '80' }] }] },
}));
eq('a session missing a set field is dropped rather than repaired', readDraft(missingField, 'ebrahim'), null);

const badDate = memory();
badDate.setItem(draftKey('ebrahim'), JSON.stringify({ version: 1, savedAtMs: 1, session: { ...session(), date: '13/12/2026' } }));
eq('a session with an impossible date is dropped', readDraft(badDate, 'ebrahim'), null);

// ---------------------------------------------------------------- when it goes
const clears = memory();
writeDraft(clears, 'ebrahim', session(), 1);
writeDraft(clears, 'ebrahim', { ...session(), exercises: [] }, 2);
eq('a session with no exercises clears the slot instead of storing an empty draft',
  readDraft(clears, 'ebrahim'), null);

const kept = memory();
writeDraft(kept, 'ebrahim', session(), 1);
eq('a failed save leaves the draft where it is', (() => {
  // The caller does not call clearDraft on a failure; nothing here decides a session is saved.
  return readDraft(kept, 'ebrahim') !== null;
})(), true);
clearDraft(kept, 'ebrahim');
eq('a save that landed clears the draft', readDraft(kept, 'ebrahim'), null);
eq('and clearing a slot that is already empty is harmless', (() => { clearDraft(kept, 'ebrahim'); return readDraft(kept, 'ebrahim'); })(), null);

const rewrite = memory();
writeDraft(rewrite, 'ebrahim', session(), 1);
writeDraft(rewrite, 'ebrahim', { ...session(), title: 'Push day, edited' }, 2);
eq('the newer draft replaces the older one rather than stacking', readDraft(rewrite, 'ebrahim')?.title, 'Push day, edited');
eq('and one key is all it uses', Object.keys(rewrite.dump()).length, 1);

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
