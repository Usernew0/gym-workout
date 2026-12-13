/**
 * The free-session store against a real Firestore.
 *
 * Run with a Firestore emulator listening (docs/FREE_SESSIONS.md has the config that works):
 *
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8091 GCLOUD_PROJECT=demo-free \
 *     npx tsx scripts/free-session-live-proof.ts
 *
 * This is the code path the card and the list call, not a double: the same `db` handle, the same set
 * with merge, the same query. It asserts what the database did — the document lands under the
 * member's own name, a second save replaces rather than duplicates, another member's query sees
 * nothing, and a delete removes it.
 *
 * The process exits explicitly at the end: the Firestore client keeps a long-polling connection
 * open, so a script that only returns from main never finishes.
 */
import {
  deleteFreeSessionDoc,
  freeSessionWriterFor,
  loadFreeSessions,
  saveFreeSession,
} from '../src/lib/freeSessionStore.js';
import { addSet, matchedExercise, newSession, updateSet, type FreeSession } from '../src/lib/freeSession.js';

const DAY = '2026-12-13';
const OWNER = 'instinct-proof';
const OTHER = 'someone-else';

let passed = 0;
const failures: string[] = [];
const check = (label: string, ok: boolean, detail?: unknown) => {
  if (ok) {
    passed += 1;
    console.log(`  ok   ${label}`);
    return;
  }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
  console.log(`  FAIL ${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};

const build = (weight: string, idSeed: number): FreeSession => {
  const base = newSession(DAY, idSeed);
  const bench = matchedExercise(idSeed, { id: 'ex.barbell-bench-press', name: 'Bench Press' });
  const two = addSet(addSet(bench, 'kg'), 'kg');
  return updateSet(
    updateSet({ ...base, exercises: [two] }, two.id, 1, { weight, reps: '8' }),
    two.id,
    2,
    { weight, reps: '6', setType: 'warmup' }
  );
};

const run = async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    console.log('no emulator listening: set FIRESTORE_EMULATOR_HOST and run again');
    return 0;
  }

  const first = build('80', 1765620000010);
  const record = await saveFreeSession(first, OWNER);
  check('the document is written under the member\'s own name', record.ownerUsername === OWNER, record.ownerUsername);
  check('and under the id the model made', record.id === first.id, record.id);
  check('with a timestamp of its own', Boolean(record.updatedAt));

  const mine = await loadFreeSessions(OWNER);
  check('it reads back as one session', mine.length === 1, mine.length);
  const stored = mine[0];
  check('with both sets', stored?.exercises[0]?.sets.length === 2, stored?.exercises[0]?.sets.length);
  check('and the numbers as typed', stored?.exercises[0]?.sets[0]?.weight === '80' && stored?.exercises[0]?.sets[0]?.reps === '8');
  check('and the warm-up still marked', stored?.exercises[0]?.sets[1]?.setType === 'warmup');
  check('and the owner field is not carried into the model', (stored as unknown as { ownerUsername?: string })?.ownerUsername === undefined);

  const second = { ...build('85', 1765620000011), id: first.id };
  await saveFreeSession(second, OWNER);
  const afterSecond = await loadFreeSessions(OWNER);
  check('saving the same session twice replaces it', afterSecond.length === 1, afterSecond.length);
  check('and the second save is what is stored', afterSecond[0]?.exercises[0]?.sets[0]?.weight === '85', afterSecond[0]?.exercises[0]?.sets[0]?.weight);

  const theirs = await loadFreeSessions(OTHER);
  check('another member\'s query sees nothing', theirs.length === 0, theirs.length);

  const writer = freeSessionWriterFor(OWNER);
  const extra = { ...build('60', 1765620000012), id: `${first.id}-w` };
  const result = await writer.save(extra);
  check('the writer the card uses reports that it landed', result.ok === true, result);
  check('and the second document reads back too', (await loadFreeSessions(OWNER)).length === 2);

  await deleteFreeSessionDoc(first.id);
  await deleteFreeSessionDoc(extra.id);
  const gone = await loadFreeSessions(OWNER);
  check('and a delete removes it', gone.length === 0, gone.length);

  return failures.length;
};

run()
  .then((failed) => {
    console.log(`\n${passed} checks passed, ${typeof failed === 'number' ? failed : 0} failed`);
    process.exit(failed ? 1 : 0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
