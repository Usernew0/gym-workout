/**
 * workoutPlans, against a real Firestore emulator with the real rules file.
 *
 * The change under test: a member's own plan writes are fenced (ownerUsername and createdBy
 * pinned, a field allowlist, array and string caps), while the admin keeps the two writes the
 * panel actually makes (the rename cascade and the exercise-mapping rewrite).
 *
 * What a member can still do is as important as what they cannot: reading their own plan,
 * creating one, logging a set, saving a session and updating progress all have to pass, or the
 * app stops working for the person the rules are meant to protect.
 *
 * Run (the emulator must be listening; the config is in firebase.json, port 8090):
 *   npx firebase emulators:start --only firestore --project demo-rules &
 *   npx tsx scripts/workout-plans-rules-proof.ts
 *
 * With no emulator listening it says so and exits 0: it is a proof, not a gate.
 */
import fs from 'node:fs';
import path from 'node:path';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, arrayUnion, serverTimestamp } from 'firebase/firestore';

let passed = 0;
const failures: string[] = [];
const record = (label: string, ok: boolean, detail?: unknown) => {
  if (ok) {
    passed += 1;
    console.log(`  ok    ${label}`);
    return;
  }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
  console.log(`  FAIL  ${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};

const allowed = async (label: string, op: () => Promise<unknown>) => {
  try {
    await assertSucceeds(op());
    record(label, true);
  } catch (err: any) {
    record(label, false, String(err?.message || err).slice(0, 200));
  }
};

const refused = async (label: string, op: () => Promise<unknown>) => {
  try {
    await assertFails(op());
    record(label, true);
  } catch (err: any) {
    record(label, false, String(err?.message || err).slice(0, 200));
  }
};

const rules = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');

/** A plan document in the shape the app writes (src/types.ts WorkoutPlan). */
function planDoc(owner: string, overrides: Record<string, any> = {}) {
  return {
    id: `plan-${owner}`,
    ownerUsername: owner,
    title: 'Push Pull Legs',
    description: 'Three day split',
    instructions: 'Warm up first',
    sheetName: 'PPL',
    defaultWeightUnit: 'kg',
    weeks: 8,
    hasRpeColumn: false,
    hasRirColumn: false,
    exercises: [
      { id: 'ex1', day: 'DAY 1', name: 'Bench Press', sets: '4', reps: '6-8', notes: '', videoUrl: '' },
      { id: 'ex2', day: 'DAY 1', name: 'Row', sets: '3', reps: '8-12', notes: '', videoUrl: '' },
    ],
    sourceFileName: 'ppl.xlsx',
    createdBy: owner,
    assignedByAdmin: false,
    progress: { w1: ['ex1'] },
    sessions: [],
    exerciseLogs: { w1: { ex1: { sets: [{ weight: 60, reps: 8, done: true }] } } },
    previousLogs: {},
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

async function main() {
  const host = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8090';
  const [hostname, port] = host.split(':');
  let env: any;
  try {
    env = await initializeTestEnvironment({
      projectId: 'demo-rules',
      firestore: { rules, host: hostname, port: Number(port) },
    });
  } catch (err: any) {
    console.log(`no Firestore emulator on ${host} (${String(err?.message || err).slice(0, 120)})`);
    console.log('start one with: npx firebase emulators:start --only firestore --project demo-rules');
    process.exit(0);
  }

  // Seed: one plan for each member, written with rules bypassed so the seed itself is not a test.
  await env.withSecurityRulesDisabled(async (ctx: any) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'workoutPlans', 'plan-ebrahim'), planDoc('ebrahim'));
    await setDoc(doc(db, 'workoutPlans', 'plan-instinct'), planDoc('instinct'));
    await setDoc(doc(db, 'workoutPlans', 'plan-qa'), planDoc('ebrahim', { qaScratch: true, title: 'QA Scratch Sheet' }));
    // A plan saved before createdBy and title were written: the rules must not lock its owner out.
    const legacy: any = planDoc('ebrahim');
    delete legacy.createdBy;
    delete legacy.title;
    await setDoc(doc(db, 'workoutPlans', 'plan-legacy'), legacy);
  });

  const member = env.authenticatedContext('uid-ebrahim', { u: 'ebrahim', role: 'user' }).firestore();
  const other = env.authenticatedContext('uid-instinct', { u: 'instinct', role: 'user' }).firestore();
  const admin = env.authenticatedContext('uid-admin', { u: 'admin', role: 'admin' }).firestore();
  const anon = env.unauthenticatedContext().firestore();

  console.log('\nA member reading');
  await allowed('reads their own plan', () => getDoc(doc(member, 'workoutPlans', 'plan-ebrahim')));
  await refused("cannot read another member's plan", () => getDoc(doc(other, 'workoutPlans', 'plan-ebrahim')));
  await refused('a signed-out visitor reads nothing', () => getDoc(doc(anon, 'workoutPlans', 'plan-ebrahim')));

  console.log('\nA member creating');
  await allowed('creates a plan of their own', () =>
    setDoc(doc(member, 'workoutPlans', 'plan-new'), planDoc('ebrahim', { id: 'plan-new' }))
  );
  await refused('cannot create a plan owned by someone else', () =>
    setDoc(doc(member, 'workoutPlans', 'plan-sneaky'), planDoc('instinct', { id: 'plan-sneaky' }))
  );
  await refused('cannot create a plan with an unnamed field', () =>
    setDoc(doc(member, 'workoutPlans', 'plan-extra'), planDoc('ebrahim', { id: 'plan-extra', isAdminPlan: true }))
  );
  await refused('cannot create a plan over the exercise cap', () =>
    setDoc(
      doc(member, 'workoutPlans', 'plan-huge'),
      planDoc('ebrahim', { id: 'plan-huge', exercises: Array.from({ length: 401 }, (_, i) => ({ id: `ex${i}`, name: 'x', day: 'DAY 1', sets: '1', reps: '1', notes: '', videoUrl: '' })) })
    )
  );

  console.log('\nA member training (the writes the app actually makes)');
  await allowed('logs a set on their own plan', () =>
    updateDoc(doc(member, 'workoutPlans', 'plan-ebrahim'), {
      'exerciseLogs.w1.ex1': { sets: [{ weight: 62.5, reps: 8, done: true }] },
      updatedAt: '2026-12-21T10:00:00.000Z',
    })
  );
  await allowed('saves a session', () =>
    updateDoc(doc(member, 'workoutPlans', 'plan-ebrahim'), {
      sessions: arrayUnion({ id: 's1', startedAt: '2026-12-21T09:00:00.000Z', endedAt: '2026-12-21T10:00:00.000Z' }),
      updatedAt: '2026-12-21T10:00:00.000Z',
    })
  );
  await allowed('updates progress for a week', () =>
    updateDoc(doc(member, 'workoutPlans', 'plan-ebrahim'), {
      progress: { w1: ['ex1', 'ex2'] },
      updatedAt: '2026-12-21T10:05:00.000Z',
    })
  );
  await allowed('saves the whole plan document again (worksheet edit)', () =>
    setDoc(doc(member, 'workoutPlans', 'plan-ebrahim'), planDoc('ebrahim', { title: 'Push Pull Legs v2' }))
  );

  await allowed('saves a plan saved before createdBy and title existed', () =>
    updateDoc(doc(member, 'workoutPlans', 'plan-legacy'), {
      'exerciseLogs.w1.ex1': { sets: [{ weight: 40, reps: 10, done: true }] },
      updatedAt: '2026-12-21T10:06:00.000Z',
    })
  );
  await refused('still cannot rename the owner of that older plan', () =>
    updateDoc(doc(member, 'workoutPlans', 'plan-legacy'), { ownerUsername: 'instinct' })
  );

  console.log('\nA member fenced off');
  await refused('cannot hand their plan to another member', () =>
    updateDoc(doc(member, 'workoutPlans', 'plan-ebrahim'), { ownerUsername: 'instinct' })
  );
  await refused('cannot rewrite createdBy', () =>
    updateDoc(doc(member, 'workoutPlans', 'plan-ebrahim'), { createdBy: 'instinct' })
  );
  await refused('cannot write a field the app never writes', () =>
    updateDoc(doc(member, 'workoutPlans', 'plan-ebrahim'), { promoted: true })
  );
  await refused("cannot touch another member's plan", () =>
    updateDoc(doc(other, 'workoutPlans', 'plan-ebrahim'), { title: 'mine now' })
  );
  await refused("cannot delete another member's plan", () => deleteDoc(doc(other, 'workoutPlans', 'plan-ebrahim')));
  await refused('cannot push a title past the cap', () =>
    updateDoc(doc(member, 'workoutPlans', 'plan-ebrahim'), { title: 'x'.repeat(201) })
  );
  await refused('cannot grow progress past the week cap', () =>
    updateDoc(doc(member, 'workoutPlans', 'plan-ebrahim'), {
      progress: Object.fromEntries(Array.from({ length: 121 }, (_, i) => [`w${i + 1}`, []])),
    })
  );
  await refused('cannot delete a plan they do not own', () => deleteDoc(doc(other, 'workoutPlans', 'plan-ebrahim')));

  console.log('\nThe admin paths the panel uses');
  await allowed("reads any member's plan", () => getDoc(doc(admin, 'workoutPlans', 'plan-ebrahim')));
  await allowed('creates a plan for a member (the panel assigns one)', () =>
    setDoc(doc(admin, 'workoutPlans', 'plan-assigned'), planDoc('ebrahim', { id: 'plan-assigned', assignedByAdmin: true, createdBy: 'admin' }))
  );
  await allowed('reassigns a plan to another member', () =>
    updateDoc(doc(admin, 'workoutPlans', 'plan-assigned'), { ownerUsername: 'instinct', updatedAt: '2026-12-21T11:02:00.000Z' })
  );
  await allowed('edits any plan field', () =>
    updateDoc(doc(admin, 'workoutPlans', 'plan-instinct'), { title: 'Renamed by the admin', weeks: 12 })
  );
  await allowed('rewrites exercises (the mapping decision)', () =>
    updateDoc(doc(admin, 'workoutPlans', 'plan-instinct'), {
      exercises: [{ id: 'ex1', day: 'DAY 1', name: 'Barbell Bench Press', sets: '4', reps: '6-8', notes: '', videoUrl: '' }],
      updatedAt: '2026-12-21T11:00:00.000Z',
    })
  );
  await allowed('runs the username-rename cascade on a plan', () =>
    updateDoc(doc(admin, 'workoutPlans', 'plan-instinct'), {
      ownerUsername: 'instinct2',
      createdBy: 'instinct2',
      updatedAt: '2026-12-21T11:05:00.000Z',
    })
  );
  await allowed('deletes a plan', () => deleteDoc(doc(admin, 'workoutPlans', 'plan-qa')));

  console.log('\nUnchanged behaviour worth stating');
  // The admin branch on create is admin-only: a member naming someone else's ownerUsername is
  // still refused, and a member still cannot take over a plan by rewriting its owner.
  await refused('a member still cannot create a plan for another member', () =>
    setDoc(doc(other, 'workoutPlans', 'plan-other-assign'), planDoc('ebrahim', { id: 'plan-other-assign', assignedByAdmin: true }))
  );
  await refused('a member still cannot reassign a plan to themselves', () =>
    updateDoc(doc(other, 'workoutPlans', 'plan-ebrahim'), { ownerUsername: 'instinct' })
  );

  await env.cleanup();

  console.log(`\n${passed} checks passed, ${failures.length} failed`);
  if (failures.length) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
