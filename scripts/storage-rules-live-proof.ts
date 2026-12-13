/**
 * The storage rules, against the real Storage emulator.
 *
 * The rules key on the same custom-token claims the app issues — { u: username, role } — so this
 * proof mints real custom tokens for a member and an admin, exchanges them for ID tokens at the
 * auth emulator, and then talks to the Storage emulator's REST API as each of them. A rule that
 * looks right and a rule that behaves right are different things, and only the second one is
 * worth having.
 *
 * What it proves:
 *   1. a member uploads into their own folder and reads it back
 *   2. a member cannot upload into another member's folder, or read out of it
 *   3. an admin can read a member's file (support looks) but does not write into the folder
 *   4. catalogue media is readable by a member and writable only by an admin
 *   5. an anonymous caller gets nothing, and a path nothing matches is closed
 *
 * Run with the auth and storage emulators listening (scripts/live-proofs.sh starts them):
 *
 *   FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 STORAGE_EMULATOR_HOST=127.0.0.1:9199 \
 *     GCLOUD_PROJECT=demo-live-proofs FIREBASE_SERVICE_ACCOUNT_JSON="$(cat sa.json)" \
 *     npx tsx scripts/storage-rules-live-proof.ts
 *
 * The script exits explicitly, like the other live proofs.
 */
import admin from 'firebase-admin';

const PROJECT = process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || 'demo-live-proofs';
const BUCKET = `${PROJECT}.appspot.com`;
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST || '';
const STORAGE = process.env.STORAGE_EMULATOR_HOST || '';

let passed = 0;
const failures: string[] = [];
const check = (label: string, ok: boolean, detail?: string) => {
  if (ok) {
    passed += 1;
    console.log(`  ok   ${label}${detail ? ` — ${detail}` : ''}`);
    return;
  }
  failures.push(label);
  console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ''}`);
};

const upload = async (token: string | null, name: string, body = 'x') => {
  const headers: Record<string, string> = { 'content-type': 'application/octet-stream' };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`http://${STORAGE}/v0/b/${BUCKET}/o?name=${encodeURIComponent(name)}`, {
    method: 'POST',
    headers,
    body,
  });
  return res.status;
};

const download = async (token: string | null, name: string) => {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`http://${STORAGE}/v0/b/${BUCKET}/o/${encodeURIComponent(name)}?alt=media`, { headers });
  return res.status;
};

const idTokenFor = async (claims: Record<string, unknown>) => {
  const uid = `uid-${claims.u as string}`;
  const app = admin.app();
  await app.auth().createUser({ uid }).catch(() => undefined);
  await app.auth().setCustomUserClaims(uid, claims);
  const customToken = await app.auth().createCustomToken(uid, claims);
  const res = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake-key`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: customToken, returnSecureToken: true }),
  });
  const body: any = await res.json().catch(() => null);
  if (!body?.idToken) throw new Error(`no idToken: ${JSON.stringify(body).slice(0, 200)}`);
  return body.idToken as string;
};

const run = async () => {
  if (!AUTH || !STORAGE) {
    console.log('SKIPPED: no auth or storage emulator. Set FIREBASE_AUTH_EMULATOR_HOST and STORAGE_EMULATOR_HOST.');
    return 0;
  }
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    console.log('SKIPPED: FIREBASE_SERVICE_ACCOUNT_JSON is not set, so the admin SDK will not start.');
    return 0;
  }
  admin.initializeApp({
    credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)),
    projectId: PROJECT,
    storageBucket: BUCKET,
  });

  const member = await idTokenFor({ u: 'hassan', role: 'user' });
  const other = await idTokenFor({ u: 'mariem', role: 'user' });
  const boss = await idTokenFor({ u: 'ebrahim', role: 'admin' });

  console.log('\n1. A member owns their own folder');
  {
    check('a member uploads into their own folder', (await upload(member, 'members/hassan/progress/1.png')) === 200);
    check('and reads it back', (await download(member, 'members/hassan/progress/1.png')) === 200);
  }

  console.log('\n2. Another member reaches nothing of theirs');
  {
    check('a member cannot upload into another folder', (await upload(other, 'members/hassan/progress/2.png')) === 403, String(await upload(other, 'members/hassan/progress/2.png')));
    check('and cannot read out of it', (await download(other, 'members/hassan/progress/1.png')) === 403);
    check('their own folder still works', (await upload(other, 'members/mariem/1.png')) === 200);
  }

  console.log('\n3. An admin reads a member file but does not write into the folder');
  {
    check('an admin reads it', (await download(boss, 'members/hassan/progress/1.png')) === 200);
    check('an admin does not write into a member folder', (await upload(boss, 'members/hassan/progress/3.png')) === 403);
  }

  console.log('\n4. Catalogue media: members read, admins write');
  {
    check('a member cannot write catalogue media', (await upload(member, 'catalogue/exercises/bench.mp4')) === 403);
    check('an admin writes it', (await upload(boss, 'catalogue/exercises/bench.mp4')) === 200);
    check('a member reads it', (await download(member, 'catalogue/exercises/bench.mp4')) === 200);
    check('another member reads it too', (await download(other, 'catalogue/exercises/bench.mp4')) === 200);
  }

  console.log('\n5. Nothing else is open');
  {
    // The emulator answers a rules denial with 403 whether or not a token was sent; what matters is that nothing is served.
    check('an anonymous upload is refused', (await upload(null, 'members/hassan/anon.png')) === 403, String(await upload(null, 'members/hassan/anon.png')));
    check('an anonymous read of catalogue media is refused', (await download(null, 'catalogue/exercises/bench.mp4')) === 403);
    check('a path nothing matches is closed even for an admin', (await upload(boss, 'random/thing.png')) === 403);
    check('and the bucket root is closed', (await upload(member, 'root.png')) === 403);
  }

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
