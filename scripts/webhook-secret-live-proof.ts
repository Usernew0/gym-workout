/** Prove that webhook-secret registration survives a fresh process, using only the emulator. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getAdminDb } from '../server/firestoreAdmin.js';
import { armWebhookSecret, isWebhookSecretArmed } from '../server/telegramWebhookState.js';

const host = process.env.FIRESTORE_EMULATOR_HOST ?? '';
const project = process.env.GCLOUD_PROJECT ?? '';
assert.match(host, /^127\.0\.0\.1:\d+$/, 'This proof requires a loopback Firestore emulator');
assert.match(project, /^demo-[a-z0-9-]+$/, 'This proof requires a demo project');
let accountProject: string | undefined;
try {
  accountProject = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON ?? '').project_id;
} catch {
  throw new Error('This proof requires the test runner’s throwaway service account');
}
assert.equal(accountProject === project, true, 'Service account must belong to the demo project');

if (process.argv[2] === '--read-armed') {
  assert.equal(await isWebhookSecretArmed(), true, 'A fresh process must read the persisted flag');
} else {
  const db = await getAdminDb();
  assert.ok(db, 'The proof must use the Firestore backend');
  const ref = db.collection('telegramWebhookState').doc('state');
  assert.equal((await ref.get()).exists, false, 'Start with a clean emulator');
  assert.equal(await isWebhookSecretArmed(), false, 'A fresh registration starts disarmed');
  assert.equal(await armWebhookSecret(), true, 'Arming succeeds even after caching a disarmed read');
  assert.equal(await isWebhookSecretArmed(), true, 'The current process immediately sees the armed flag');
  const row = (await ref.get()).data();
  assert.equal(row?.secretConfirmed, true, 'The flag is stored in Firestore');
  assert.ok(row?.confirmedAt?.toMillis() > 0, 'Firestore records the confirmation timestamp');
  assert.equal(await armWebhookSecret(), true, 'Rearming an armed registration still succeeds');
  assert.equal((await ref.get()).data()?.confirmedAt.toMillis(), row?.confirmedAt.toMillis(),
    'A repeat call within the cache window does not rewrite the timestamp');
  execFileSync(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url), '--read-armed'],
    { stdio: 'inherit' });
  console.log('checks passed: 10');
}
