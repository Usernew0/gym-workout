// Runs the automatic test-case runner against a fresh loopback Firestore emulator.
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8090 npx tsx scripts/qa-case-runner-proof.ts
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes } from 'node:crypto';

assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8090', 'Start the Firestore emulator first');
for (const k of Object.keys(process.env)) if (/SUPABASE|FIREBASE|TELEGRAM|DB_COPY|VERCEL_|GOOGLE_APPLICATION_CREDENTIALS/.test(k)) delete process.env[k];
const key = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } }).privateKey;
const project = `qa-runner-${randomBytes(3).toString('hex')}`;
process.env.FIREBASE_PROJECT_ID = project;
process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({ project_id: project, client_email: 'fixture@example.invalid', private_key: key });
process.env.SESSION_SECRET = randomBytes(48).toString('hex');

const realFetch = globalThis.fetch;
globalThis.fetch = ((input: any, init: any) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url);
  if (url.hostname !== '127.0.0.1') throw new Error('Fixture prevents external network calls');
  return realFetch(input as any, init);
}) as any;

const { getAdminDb } = await import('../server/firestoreAdmin.ts');
const { signToken } = await import('../server/security.ts');
const { default: seo } = await import('../api/seo.ts');
const { default: auth } = await import('../api/auth-actions.ts');
const { CASE_CHECKS, runCaseChecks } = await import('../server/caseRunner.ts');

const db = await getAdminDb();
assert(db);
await db.collection('adminSettings').doc('adminAccounts').set({ id: 'adminAccounts', adminAccounts: [{ id: 'qa-admin', username: 'qa-admin', tokenVersion: 0 }] });
await db.collection('userAccounts').doc('qa-member').set({ id: 'qa-member', username: 'qa-member', role: 'user', tokenVersion: 0 });
const token = (role: 'admin' | 'user') => signToken({
  typ: 'session', role, sub: role === 'admin' ? 'qa-admin' : 'qa-member',
  u: role === 'admin' ? 'qa-admin' : 'qa-member', src: role === 'admin' ? 'adminAccount' : 'userAccount', tv: 0,
}, 300);

const callWith = (fn: any) => async (action: string, o: { role?: 'admin' | 'user' | 'none'; method?: string; body?: any } = {}) => {
  let status = 0; let payload: any;
  const role = o.role || 'none';
  const req: any = {
    method: o.method || (o.body ? 'POST' : 'GET'),
    query: { action }, body: o.body, url: `/api/${action}`,
    headers: role === 'none' ? {} : { authorization: `Bearer ${token(role)}` },
  };
  const res: any = { setHeader() {}, status(s: number) { status = s; return this; }, json(d: any) { status ||= 200; payload = d; return this; }, send(d: any) { status ||= 200; payload = d; return this; } };
  await fn(req, res);
  return { status, payload };
};

// 1. The real action, end to end: the panel's button path.
const run = await callWith(seo)('test-case-run', { role: 'admin', method: 'POST', body: {} });
assert.equal(run.status, 200, `test-case-run answered ${run.status}`);
const results: any[] = run.payload.results;
assert.equal(results.length, Object.keys(CASE_CHECKS).length);
const byStatus = (s: string) => results.filter(r => r.status === s);
console.log('run id', run.payload.runId, 'persisted', JSON.stringify(run.payload.persisted));
console.log(`results: ${byStatus('pass').length} pass, ${byStatus('fail').length} fail, ${byStatus('blocked').length} blocked`);
for (const r of results) console.log(` [${r.status}] ${r.key} — ${r.note.slice(0, 90)}`);
assert(byStatus('pass').length >= 8, 'expected the real checks to pass on a clean emulator');
assert.equal(byStatus('fail').length, 0, 'no real check should fail on a clean emulator');
assert(byStatus('blocked').length >= 4, 'the Telegram and Supabase checks must report blocked, not pass');

// 2. Persistence: what the panel shows after a reload.
const listed = await callWith(seo)('test-case-list', { role: 'admin' });
assert.equal(listed.status, 200);
const cases: any[] = listed.payload.cases;
const automated = cases.filter(c => c.automationKey);
const mappedKeys = new Set(automated.map(c => c.automationKey));
const unmapped = results.map(r => r.key).filter(k => !mappedKeys.has(k));
assert.equal(cases.length, 127, 'the seeded list must still hold 127 cases');
assert(mappedKeys.size <= results.length, 'no row may carry a key the runner did not execute');
assert.equal(unmapped.length, results.length - mappedKeys.size, 'unmapped checks must be reported, not hidden');
console.log(`coverage: ${results.length} checks executed, ${mappedKeys.size} of them carry rows (${automated.length} rows), ${unmapped.length} execute without a matching row: ${unmapped.join(', ')}`);
const stale = automated.filter(c => !c.lastRun);
console.log('stale rows:', stale.map(c => `${c.id} ${c.automationKey}`).join(' | '));
assert.equal(stale.length, 0, 'every automated case should carry the run stamp');
const statuses = automated.map(c => c.status);
assert(statuses.every(s => ['pass', 'fail', 'blocked'].includes(s)));
console.log(`after reload: ${automated.length} automated cases carry a result; summary ${JSON.stringify(listed.payload.summary)}`);
const sample = automated.slice(0, 3).map(c => `${c.id} ${c.automationKey} -> ${c.status} (${c.updatedBy})`);
for (const line of sample) console.log(' ', line);

// 3. A deliberate regression must fail, not pass.
const broken = await runCaseChecks({
  db, adminUsername: 'qa-admin', memberUsername: 'qa-member',
  seo: async (action) => (action === 'account-delete' ? { status: 200, payload: { success: true } } : { status: 403, payload: {} }),
  auth: async () => ({ status: 401, payload: {} }),
  supabaseConfigured: false, telegramConfigured: false,
}, ['api.account-delete-admin-only']);
assert.equal(broken[0].status, 'fail');
console.log('regression check:', broken[0].status, '-', broken[0].note);

// 4. The deployment guard that gates the action: production and any unlisted
//    project are locked, so test-case-run refuses there before doing anything.
const { previewDataLocked } = await import('../server/previewGuard.ts');
delete process.env.FIRESTORE_EMULATOR_HOST;
process.env.FIREBASE_PROJECT_ID = 'gym-workout-d621e';
assert.equal(previewDataLocked(), true, 'production must be locked');
process.env.FIREBASE_PROJECT_ID = 'some-other-project';
assert.equal(previewDataLocked(), true, 'an unlisted project must be locked');
process.env.FIREBASE_PROJECT_ID = 'backup-home-1f9c5';
assert.equal(previewDataLocked(), false, 'the allowlisted QA project is the only one allowed');
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8090';
console.log('deployment guard: production and unlisted projects locked, allowlisted project allowed');

// 5. The run record and the per-row stamps agree with the response.
const { acquireRunLock, releaseRunLock, startRun, recordRunResult, finishRun, RUN_LOCK_COLLECTION, RUN_LOCK_DOC_ID, TEST_CASE_RUN_COLLECTION } = await import('../server/testCases.ts');
const runDoc = await db.collection(TEST_CASE_RUN_COLLECTION).doc(run.payload.runId).get();
assert(runDoc.exists, 'the run record must exist');
assert.equal(runDoc.data()?.status, 'done');
assert.equal(runDoc.data()?.results, results.length);
assert.deepEqual(runDoc.data()?.counts, run.payload.counts);
console.log('run record:', JSON.stringify({ status: runDoc.data()?.status, results: runDoc.data()?.results, counts: runDoc.data()?.counts }));

// 6. One run at a time: a second run is refused while the lock is held.
const first = await acquireRunLock('run_proof_a');
assert.equal(first.acquired, true);
const second = await acquireRunLock('run_proof_b');
assert.equal(second.acquired, false, 'a second concurrent run must be refused');
assert.equal(second.holder, 'run_proof_a');
const blockedRun = await callWith(seo)('test-case-run', { role: 'admin', method: 'POST', body: {} });
assert.equal(blockedRun.status, 409, `a run started while another is live must answer 409, got ${blockedRun.status}`);
assert.equal(blockedRun.payload.activeRunId, 'run_proof_a');
assert.equal(await releaseRunLock('run_proof_a'), true, 'the holder can release');
assert.equal(await releaseRunLock('run_proof_b'), false, 'a non-holder cannot release');
const third = await acquireRunLock('run_proof_c');
assert.equal(third.acquired, true, 'the lock is free once released');
assert.equal(await releaseRunLock('run_proof_c'), true);
console.log('run lock: second run refused with 409, only the holder can release');

// 7. A stale lock from a crashed run expires instead of wedging the panel.
const staleAt = Date.now() - 11 * 60 * 1000;
await db.collection(RUN_LOCK_COLLECTION).doc(RUN_LOCK_DOC_ID).set({ runId: 'run_crashed', startedAtMs: staleAt, startedAt: new Date(staleAt).toISOString() });
const recovered = await acquireRunLock('run_after_crash');
assert.equal(recovered.acquired, true, 'a lock older than the TTL must be taken over');
assert.equal(await releaseRunLock('run_after_crash'), true);
console.log('run lock: a lock left by a crashed run expires after the TTL');

// 8. Durability: results land as each check finishes, so a run cut short keeps them.
const durableRun = 'run_proof_durable';
const durableStart = new Date().toISOString();
await startRun(durableRun, durableStart);
await recordRunResult(durableRun, durableStart, { key: 'api.login-throttle-locks', status: 'blocked', note: 'proof: partial run' });
const partialRows = await db.collection('testCases').where('lastRun.runId', '==', durableRun).get();
assert.equal(partialRows.size, 1, 'the finished check must already be persisted before the run ends');
const partialRun = await db.collection(TEST_CASE_RUN_COLLECTION).doc(durableRun).get();
assert.equal(partialRun.data()?.status, 'running');
assert.equal(partialRun.data()?.results, 1);
console.log('durability: an interrupted run keeps the rows it finished and shows as running');

// 9. Fencing: a late, older run cannot overwrite a row a newer run already wrote.
const newerStart = new Date(Date.now() + 60_000).toISOString();
const olderStart = new Date(Date.now() - 60_000).toISOString();
await recordRunResult('run_newer', newerStart, { key: 'api.login-throttle-locks', status: 'fail', note: 'proof: newer run' });
const lateWrite = await recordRunResult('run_older', olderStart, { key: 'api.login-throttle-locks', status: 'pass', note: 'proof: older run' });
assert.equal(lateWrite.written, 0, 'an older run must not write over a newer result');
assert.equal(lateWrite.fenced, 1);
const fencedRow = (await db.collection('testCases').where('automationKey', '==', 'api.login-throttle-locks').get()).docs[0].data();
assert.equal(fencedRow.lastRun.runId, 'run_newer');
assert.equal(fencedRow.status, 'fail');
console.log('fencing: an older run arriving late was refused; the newer result stands');

// 10. The runner refuses production on its own, before the policy module is consulted.
process.env.VERCEL_ENV = 'production';
const refused = await callWith(seo)('test-case-run', { role: 'admin', method: 'POST', body: {} });
assert.equal(refused.status, 503, `a production deployment must refuse the run, got ${refused.status}`);
assert(String(refused.payload.error).includes('refused'), 'the refusal must say why');
const untouched = (await db.collection('testCases').where('automationKey', '==', 'api.login-throttle-locks').get()).docs[0].data();
assert.equal(untouched.lastRun.runId, 'run_newer', 'a refused run must not write any row');
delete process.env.VERCEL_ENV;
process.env.FIREBASE_PROJECT_ID = 'gym-workout-d621e';
const refusedProject = await callWith(seo)('test-case-run', { role: 'admin', method: 'POST', body: {} });
assert.equal(refusedProject.status, 503, 'the production project id must be refused by the runner itself');
process.env.FIREBASE_PROJECT_ID = project;
console.log('production refusal: refused by environment and by project id, with no row written');

// 11. Cleanup left nothing behind.
const scratch = await db.collection('qaScratch').get();
assert.equal(scratch.size, 0, 'the scratch fixture must be removed');
const accounts = await db.collection('userAccounts').get();
assert.equal(accounts.size, 1, `only the seeded member should remain, found ${accounts.size}`);
const plans = await db.collection('workoutPlans').get();
assert.equal(plans.size, 0, 'no plan fixtures should be left');
const throttle = await db.collection('loginThrottle').get();
console.log('throttle docs left:', throttle.docs.map((d: any) => `${d.id} ${JSON.stringify(d.data()).slice(0, 120)}`).join(' || '));
assert.equal(throttle.size, 0, 'no throttle counters should be left');
const lockLeft = await db.collection(RUN_LOCK_COLLECTION).doc(RUN_LOCK_DOC_ID).get();
assert.equal(lockLeft.exists, false, 'the run lock must be released');
console.log('cleanup: no scratch records, fixture accounts, plans, throttle counters or lock left');
process.exit(0);
