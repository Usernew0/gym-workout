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
assert.equal(automated.length, results.length, 'every automated case should carry a key');
const stale = automated.filter(c => !c.lastRun);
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

// 5. Cleanup left nothing behind.
const scratch = await db.collection('qaScratch').get();
assert.equal(scratch.size, 0, 'the scratch fixture must be removed');
console.log('cleanup: no scratch records left');
process.exit(0);
