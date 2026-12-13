/**
 * The catalogue admin write, against a real Firestore.
 *
 * The endpoint proof (`catalogue-admin-endpoint.ts`) runs the whole chain — HTTP, auth, policy,
 * append — but on an in-memory store. This runs the same chain on the store the app uses: real
 * transactions, real counter document, real rows.
 *
 * What it proves:
 *   1. an admin's video decision lands as one document, with the counter advanced by one
 *   2. a second decision takes the next sequence, and the rows read back in that order
 *   3. a client's own reviewer and timestamp are not what the document says
 *   4. an exercise decision advances its own counter and leaves the video counter alone
 *   5. a member's write is refused and the database is unchanged
 *
 * Run with a Firestore emulator listening and a throwaway service account (see
 * docs/FREE_SESSIONS.md for the emulator config that works):
 *
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8091 GCLOUD_PROJECT=demo-free \
 *     FIREBASE_SERVICE_ACCOUNT_JSON="$(cat /tmp/sa/sa.json)" \
 *     npx tsx scripts/catalogue-admin-live-proof.ts
 *
 * The script exits explicitly: the Firestore client keeps a long-polling connection open, so a
 * script that only returns from main never finishes.
 */
import express from 'express';
import { signToken } from '../server/security.js';
import {
  handleCatalogueAdminExercises,
  handleCatalogueAdminVideos,
} from '../server/catalogueAdminApi.js';
import {
  EXERCISE_ROWS_COLLECTION,
  SEQ_COUNTER_DOC,
  VIDEO_ROWS_COLLECTION,
  readCatalogueAdminRows,
} from '../server/catalogueAdminStore.js';
import { getAdminDb } from '../server/firestoreAdmin.js';
import { SEED_VIDEO_ROWS } from '../src/lib/exerciseCatalog/library/videos.js';
import { rowRef } from '../src/lib/exerciseCatalog/library/repository.js';

process.env.SESSION_SECRET = 'w'.repeat(48);

let passed = 0;
const failures: string[] = [];
const check = (name: string, ok: boolean, detail?: string) => {
  if (ok) {
    passed += 1;
    console.log(`  ok   ${name}${detail ? ` — ${detail}` : ''}`);
    return;
  }
  failures.push(name);
  console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
};

const seedFor = (exerciseId: string) => {
  const row = SEED_VIDEO_ROWS.find((candidate) => candidate.exerciseId === exerciseId);
  if (!row) throw new Error(`no seed video row for ${exerciseId}`);
  return row;
};

const adminToken = signToken({ typ: 'session', sub: 'acc-ebrahim', u: 'ebrahim', role: 'admin', src: 'adminAccount' });
const memberToken = signToken({ typ: 'session', sub: 'acc-hassan', u: 'hassan', role: 'user', src: 'userAccount' });

const run = async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    console.log('SKIPPED: no emulator. Set FIRESTORE_EMULATOR_HOST and run again.');
    return 0;
  }
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    console.log('SKIPPED: FIREBASE_SERVICE_ACCOUNT_JSON is not set, so the admin SDK will not start.');
    return 0;
  }
  const db = await getAdminDb();
  if (!db) {
    console.log('SKIPPED: the admin SDK did not initialise against the emulator.');
    return 0;
  }

  // The session guard reads the account the token names, so both accounts have to exist for a
  // request to be live: an admin session is looked up in adminSettings/adminAccounts, a member
  // session in userAccounts. Without them every write is refused as an ended session, which is
  // the guard doing its job.
  await db.collection('adminSettings').doc('adminAccounts').set(
    { adminAccounts: [{ id: 'acc-ebrahim', username: 'ebrahim', tokenVersion: 0, disabled: false }] },
    { merge: true }
  );
  await db.collection('userAccounts').doc('acc-hassan').set(
    { username: 'hassan', tokenVersion: 0, disabled: false },
    { merge: true }
  );

  const app = express();
  app.use(express.json());
  app.all('/api/catalogue/admin/exercises', handleCatalogueAdminExercises);
  app.all('/api/catalogue/admin/videos', handleCatalogueAdminVideos);

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;

  const call = async (method: string, path: string, token: string | null, body?: any) => {
    const headers: Record<string, string> = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const parsed: any = await res.json().catch(() => null);
    return { status: res.status, body: parsed };
  };

  console.log('\n1. An admin approves a video, and the database says so');
  {
    const before = (await db.collection('adminSettings').doc(SEQ_COUNTER_DOC).get()).data() || {};
    const written = await call('POST', '/api/catalogue/admin/videos', adminToken, {
      exerciseId: 'ex.cable-fly',
      url: seedFor('ex.cable-fly').url,
      title: 'Cable Flye',
      status: 'approved',
      replaces: rowRef(seedFor('ex.cable-fly')),
      // A client writing its own audit trail: neither may reach the document.
      reviewedBy: 'intruder',
      checkedAt: '2000-01-01T00:00:00.000Z',
    });
    check('the decision answers 201', written.status === 201, `${written.status} ${JSON.stringify(written.body?.error || '')}`);
    const seq = written.body?.row?.seq;
    check('and is given the next sequence', seq === (Number(before.video) || 0) + 1, String(seq));

    const stored = (await db.collection(VIDEO_ROWS_COLLECTION).get()).docs.map((doc: any) => doc.data());
    check('one document is stored', stored.length === 1, String(stored.length));
    const row = stored[0] || {};
    check('with the decision the admin made', row.status === 'approved' && row.exerciseId === 'ex.cable-fly', JSON.stringify({ status: row.status, ex: row.exerciseId }));
    check('reviewed by the session, not the body', row.reviewedBy === 'ebrahim', String(row.reviewedBy));
    check('and stamped now, not by the body', typeof row.checkedAt === 'string' && !String(row.checkedAt).startsWith('2000'), String(row.checkedAt));
    const counter = (await db.collection('adminSettings').doc(SEQ_COUNTER_DOC).get()).data() || {};
    check('the counter document moved', Number(counter.video) === Number(seq), JSON.stringify(counter));
  }

  console.log('\n2. A second decision takes the next sequence, and the rows read in order');
  {
    const second = await call('POST', '/api/catalogue/admin/videos', adminToken, {
      exerciseId: 'ex.barbell-bench-press',
      url: seedFor('ex.barbell-bench-press').url,
      title: 'Bench Press',
      status: 'approved',
      replaces: rowRef(seedFor('ex.barbell-bench-press')),
    });
    check('the second decision answers 201', second.status === 201, String(second.status));
    check('with sequence two', second.body?.row?.seq === 2, String(second.body?.row?.seq));
    const rows = await readCatalogueAdminRows();
    check('both rows read back', rows.videos.length === 2, String(rows.videos.length));
    check('in sequence order', rows.videos.map((r: any) => r.seq).join(',') === '1,2', rows.videos.map((r: any) => r.seq).join(','));
  }

  console.log('\n3. An exercise decision advances its own counter only');
  {
    const before = (await db.collection('adminSettings').doc(SEQ_COUNTER_DOC).get()).data() || {};
    const moved = await call('POST', '/api/catalogue/admin/exercises', adminToken, {
      exerciseId: 'ex.cable-fly',
      muscle: 'back',
      region: 'back-lats',
      reviewed: true,
    });
    check('the move answers 201', moved.status === 201, `${moved.status} ${JSON.stringify(moved.body?.error || '')}`);
    const exercises = (await db.collection(EXERCISE_ROWS_COLLECTION).get()).docs.map((doc: any) => doc.data());
    check('one exercise document is stored', exercises.length === 1, String(exercises.length));
    check('with the new muscle', exercises[0]?.muscle === 'back', String(exercises[0]?.muscle));
    const counter = (await db.collection('adminSettings').doc(SEQ_COUNTER_DOC).get()).data() || {};
    check('the exercise counter moved', Number(counter.exercise) === 1, JSON.stringify(counter));
    check('and the video counter did not', Number(counter.video) === Number(before.video), JSON.stringify(counter));
  }

  console.log('\n4. A member cannot write, and nothing changes');
  {
    const beforeVideos = (await db.collection(VIDEO_ROWS_COLLECTION).get()).size;
    const beforeExercises = (await db.collection(EXERCISE_ROWS_COLLECTION).get()).size;
    const refused = await call('POST', '/api/catalogue/admin/videos', memberToken, {
      exerciseId: 'ex.cable-fly',
      url: seedFor('ex.cable-fly').url,
      status: 'rejected',
    });
    check('a member is refused', refused.status === 403, String(refused.status));
    const anonymous = await call('POST', '/api/catalogue/admin/videos', null, {
      exerciseId: 'ex.cable-fly',
      url: seedFor('ex.cable-fly').url,
      status: 'rejected',
    });
    check('and so is a request with no token', anonymous.status === 401, String(anonymous.status));
    const afterVideos = (await db.collection(VIDEO_ROWS_COLLECTION).get()).size;
    const afterExercises = (await db.collection(EXERCISE_ROWS_COLLECTION).get()).size;
    check('and the database is unchanged', afterVideos === beforeVideos && afterExercises === beforeExercises, `${beforeVideos}/${afterVideos} ${beforeExercises}/${afterExercises}`);
  }

  server.close();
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
