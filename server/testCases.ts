/**
 * Test cases for the gym console: a manual checklist the owner keeps in the admin
 * panel, plus a mechanical quick check.
 *
 * Cases live in Firestore (`testCases`) and are reachable only through the server,
 * with an admin token. Nothing about them is stored in the browser, so two admins
 * on two devices see the same list.
 *
 * The seed below is not invented: every case names a flow that exists in the app as
 * it shipped, and the ones marked `verified` were walked by hand in a real browser
 * during the round-1 audit (2026-12-10). Cases that were not walked are seeded as
 * untested on purpose, so the list never claims more than was checked.
 */
import { randomUUID } from 'node:crypto';
import seeds from './testCaseSeeds.js';
import { CASE_COVERAGE, type CoverageEntry } from './caseCoverage.js';
import { getAdminDb } from './firestoreAdmin.js';
import { AUTOMATION_KEYS } from './caseRunner.js';

export const TEST_CASE_COLLECTION = 'testCases';

export const AREAS = ['auth', 'member', 'progress', 'panel', 'api', 'security', 'data'] as const;
export type Area = (typeof AREAS)[number];

export const PRIORITIES = ['high', 'medium', 'low'] as const;
export const STATUSES = ['untested', 'pass', 'fail', 'blocked'] as const;
export type Status = (typeof STATUSES)[number];

export interface TestCase {
  id: string;
  area: Area;
  title: string;
  steps: string;
  expected: string;
  titleAr?: string;
  stepsAr?: string;
  expectedAr?: string;
  activityActions?: string[];
  priority: (typeof PRIORITIES)[number];
  status: Status;
  note: string;
  updatedBy: string;
  updatedAt: string;
  createdAt: string;
  /** True when the flow was opened and seen working in a real browser, not written from memory. */
  verified?: boolean;
  /** Key of a reviewed check in server/caseRunner.ts. Absent means the case is manual. */
  automationKey?: string;
  /** Last automatic run that touched this case. */
  lastRun?: { runId: string; at: string; status: string; note: string };
  /** How this case can be exercised. Attached at read time from the coverage map. */
  coverage?: CoverageEntry;
}

const SEED = seeds as Array<Pick<TestCase, 'area' | 'title' | 'steps' | 'expected' | 'priority' | 'verified' | 'titleAr' | 'stepsAr' | 'expectedAr' | 'activityActions' | 'automationKey'>>;

async function ensureSeeded(db: NonNullable<Awaited<ReturnType<typeof getAdminDb>>>) {
  const cases = db.collection(TEST_CASE_COLLECTION);
  const marker = cases.doc('_seed_v1');
  if ((await marker.get()).exists) return;
  await db.runTransaction(async tx => {
    if ((await tx.get(marker)).exists) return;
    // A previously copied checklist is already initialized. Never overwrite its edits.
    const prior = await tx.get(cases.limit(1));
    if (prior.empty) {
      const createdAt = new Date().toISOString();
      SEED.forEach((seed, index) => {
        const id = `tc_${String(index + 1).padStart(3, '0')}`;
        tx.create(cases.doc(id), { ...seed, id, createdAt, status: 'untested', note: '', updatedBy: '', updatedAt: '' });
      });
    }
    tx.create(marker, { initialized: true });
  });
}

export interface TestCaseSummary {
  total: number;
  pass: number;
  fail: number;
  blocked: number;
  untested: number;
  /** Cases a reviewed check can execute. */
  automated: number;
  /** Automated cases that have not been run since they were added. */
  notRun: number;
}

export function summarize(cases: TestCase[]): TestCaseSummary {
  const summary: TestCaseSummary = { total: cases.length, pass: 0, fail: 0, blocked: 0, untested: 0, automated: 0, notRun: 0 };
  for (const item of cases) {
    summary[item.status] = (summary[item.status] || 0) + 1;
    if (item.automationKey) {
      summary.automated += 1;
      if (!item.lastRun) summary.notRun += 1;
    }
  }
  return summary;
}

export async function listCases(): Promise<TestCase[]> {
  const db = await getAdminDb();
  if (!db) throw new Error('Database unavailable');
  await ensureSeeded(db);
  const snap = await db.collection(TEST_CASE_COLLECTION).get();
  const rows = snap.docs.filter(d => /^tc_[a-z0-9-]+$/.test(d.id))
    .map(d => ({ ...(d.data() || {}), id: d.id, coverage: CASE_COVERAGE[d.id] })) as TestCase[];
  const order = (value: string) => {
    const index = AREAS.indexOf(value as Area);
    return index === -1 ? AREAS.length : index;
  };
  return rows.sort((a, b) => order(a.area) - order(b.area) || String(a.id).localeCompare(String(b.id)));
}

const clean = (value: unknown, max: number) => String(value ?? '').trim().slice(0, max);

export async function saveCase(input: any, actor: string): Promise<{ ok: boolean; error?: string; item?: TestCase }> {
  const db = await getAdminDb();
  if (!db) return { ok: false, error: 'Database unavailable' };
  const id = clean(input?.id, 60) || `tc_${randomUUID()}`;
  if (!/^tc_[a-z0-9-]+$/.test(id)) return { ok: false, error: 'Invalid case ID' };
  await ensureSeeded(db);
  const area = clean(input?.area, 20) as Area;
  const title = clean(input?.title, 160);
  if (!AREAS.includes(area)) return { ok: false, error: 'Unknown area' };
  if (Math.max(title.length, clean(input?.titleAr, 160).length) < 3) return { ok: false, error: 'A title is required' };
  const priority = clean(input?.priority, 10) as TestCase['priority'];
  const status = clean(input?.status, 10) as Status;
  const doc = db.collection(TEST_CASE_COLLECTION).doc(id);
  const snap = await doc.get();
  const existing = snap.exists ? (snap.data() as any) : null;
  if (input?.id && !existing) return { ok: false, error: 'Case not found' };
  const now = new Date().toISOString();
  const payload: TestCase = {
    id,
    area,
    title,
    steps: clean(input?.steps, 2000),
    expected: clean(input?.expected, 2000),
    titleAr: clean(input?.titleAr ?? existing?.titleAr, 160),
    stepsAr: clean(input?.stepsAr ?? existing?.stepsAr, 2000),
    expectedAr: clean(input?.expectedAr ?? existing?.expectedAr, 2000),
    activityActions: existing?.activityActions || [],
    priority: PRIORITIES.includes(priority) ? priority : 'medium',
    // A row whose check exists takes its status from the runner. A manual mark must never
    // masquerade as an automatic result, so the stored status and note are kept as they are.
    status: existing?.automationKey && AUTOMATION_KEYS.includes(existing.automationKey)
      ? (existing.status as Status)
      : STATUSES.includes(status) ? status : (existing?.status as Status) || 'untested',
    note: existing?.automationKey && AUTOMATION_KEYS.includes(existing.automationKey)
      ? String(existing.note || '')
      : clean(input?.note, 1000),
    // The key and the run stamp belong to the runner; an edit must not drop either.
    ...(existing?.automationKey ? { automationKey: existing.automationKey } : {}),
    ...(existing?.lastRun ? { lastRun: existing.lastRun } : {}),
    updatedBy: clean(actor, 80),
    updatedAt: now,
    createdAt: existing?.createdAt || now,
    // The seed marks which flows were walked in the app; editing a case must not wipe that.
    verified: Boolean(existing?.verified),
  };
  await doc.set(payload, { merge: false });
  return { ok: true, item: payload };
}

export async function deleteCase(id: string): Promise<boolean> {
  const db = await getAdminDb();
  if (!db) return false;
  const cleanId = clean(id, 60);
  if (!/^tc_[a-z0-9-]+$/.test(cleanId)) return false;
  await db.collection(TEST_CASE_COLLECTION).doc(cleanId).delete();
  return true;
}


// Only known event labels are shown. Details can contain private content and are never sent.
// Coverage is by exact event key, not a fuzzy match on editable case titles.
const KNOWN_EVENTS: Record<string, Area> = {
  login: 'auth', logout: 'auth', logout_all: 'auth', auto_logout: 'auth',
  security_failed_login: 'auth', security_2fa_enabled: 'auth', security_2fa_disabled: 'auth',
  profile_updated: 'member', password_changed: 'auth', telegram_profile_updated: 'member',
  admin_favicon_updated: 'panel', admin_favicon_reset: 'panel', admin_theme_updated: 'panel',
  admin_security_updated: 'panel', admin_credentials_updated: 'panel', user_username_renamed: 'panel',
  user_synced: 'data', all_users_synced: 'data',
};

function isKnownEvent(action: string) { return Object.hasOwn(KNOWN_EVENTS, action); }

export async function listSuggestions(cases: TestCase[]) {
  const db = await getAdminDb();
  if (!db) throw new Error('Database unavailable');
  const covered = new Set(cases.flatMap(row => row.activityActions || []));
  const rows = await db.collection('activityLogs').orderBy('timestamp', 'desc').limit(200).get();
  const seen = new Set<string>();
  return rows.docs.flatMap(doc => {
    const { action, timestamp, username } = doc.data();
    if (typeof action !== 'string' || !isKnownEvent(action) || covered.has(action) || seen.has(action) || typeof timestamp !== 'string' || !Number.isFinite(Date.parse(timestamp))) return [];
    seen.add(action);
    // An audit username is a label, not proof that a flow succeeded. Do not echo arbitrary names.
    const actor = typeof username === 'string' && /^[\p{L}\p{N}_.-]{1,40}$/u.test(username) ? username : '';
    return [{ action, timestamp, actor, area: KNOWN_EVENTS[action] }];
  });
}

/** Approval is explicit, admin-only at the API, and cannot be repeated for the same event key. */
export async function approveSuggestion(action: string, input: any, actor: string) {
  if (!isKnownEvent(action)) return null;
  const db = await getAdminDb();
  if (!db) throw new Error('Database unavailable');
  const cases = await listCases();
  const suggestion = (await listSuggestions(cases)).find(row => row.action === action);
  if (!suggestion) return null;
  const title = clean(input?.title, 160);
  const titleAr = clean(input?.titleAr, 160);
  const steps = clean(input?.steps, 2000);
  const stepsAr = clean(input?.stepsAr, 2000);
  const expected = clean(input?.expected, 2000);
  const expectedAr = clean(input?.expectedAr, 2000);
  const area = AREAS.includes(input?.area) ? input.area as Area : suggestion.area;
  const priority = PRIORITIES.includes(input?.priority) ? input.priority as TestCase['priority'] : 'medium';
  if ((!title && !titleAr) || (!steps && !stepsAr) || (!expected && !expectedAr)) return null;
  const id = `tc_suggestion-${action.replaceAll('_', '-')}`;
  const item: TestCase = { id, area, title, titleAr, steps, stepsAr, expected, expectedAr, priority, activityActions: [action], status: 'untested', note: clean(input?.note, 1000), createdAt: new Date().toISOString(), updatedBy: clean(actor, 80), updatedAt: new Date().toISOString() };
  const ref = db.collection(TEST_CASE_COLLECTION).doc(id);
  return db.runTransaction(async tx => {
    if ((await tx.get(ref)).exists) return null;
    tx.create(ref, item);
    return item;
  });
}


/**
 * Writes the outcome of one automatic run onto the cases that carry the keys.
 *
 * Only status, note and the run stamp change: a run never edits the case text, and
 * a case with no automationKey is left exactly as it was.
 */
export const TEST_CASE_RUN_COLLECTION = 'testCaseRuns';
/** One lock document, held for the length of a run. Stale after RUN_LOCK_TTL_MS. */
export const RUN_LOCK_COLLECTION = 'adminSettings';
export const RUN_LOCK_DOC_ID = 'testCaseRunLock';
export const RUN_LOCK_TTL_MS = 10 * 60 * 1000;

export interface RunResultRow { key: string; status: 'pass' | 'fail' | 'blocked'; note: string }
export interface RunCounts { pass: number; fail: number; blocked: number }

const emptyCounts = (): RunCounts => ({ pass: 0, fail: 0, blocked: 0 });

/**
 * Takes the single-run lock. A second run started while one is live is refused,
 * so two runs cannot interleave their fixture writes. A lock older than
 * RUN_LOCK_TTL_MS is treated as abandoned, so a crashed run cannot wedge the panel.
 */
export async function acquireRunLock(runId: string, now = Date.now()): Promise<{ acquired: boolean; holder?: string; startedAt?: string }> {
  const db = await getAdminDb();
  if (!db) return { acquired: false, holder: 'database-unavailable' };
  const ref = db.collection(RUN_LOCK_COLLECTION).doc(RUN_LOCK_DOC_ID);
  return db.runTransaction(async (tx: any) => {
    const snap = await tx.get(ref);
    const held: any = snap.exists ? snap.data() : null;
    const heldAt = Number(held?.startedAtMs) || 0;
    if (held && now - heldAt < RUN_LOCK_TTL_MS) {
      return { acquired: false, holder: String(held.runId || ''), startedAt: String(held.startedAt || '') };
    }
    tx.set(ref, { runId, startedAtMs: now, startedAt: new Date(now).toISOString() });
    return { acquired: true };
  });
}

/** Releases the lock only when this run still holds it. */
export async function releaseRunLock(runId: string): Promise<boolean> {
  const db = await getAdminDb();
  if (!db) return false;
  const ref = db.collection(RUN_LOCK_COLLECTION).doc(RUN_LOCK_DOC_ID);
  return db.runTransaction(async (tx: any) => {
    const snap = await tx.get(ref);
    if (!snap.exists || String((snap.data() as any)?.runId || '') !== runId) return false;
    tx.delete(ref);
    return true;
  });
}

/** Snapshot the planned checklist rows without changing which checks or writes run. */
export async function planRunRows(db: NonNullable<Awaited<ReturnType<typeof getAdminDb>>>): Promise<Set<string>> {
  const snap = await db.collection(TEST_CASE_COLLECTION).select('automationKey').get();
  return new Set<string>(snap.docs.filter((doc: any) => /^tc_[a-z0-9-]+$/.test(doc.id) && AUTOMATION_KEYS.includes(doc.get('automationKey'))).map((doc: any) => doc.id));
}

/** Opens the run record before the first check, so an interrupted run is still visible. */
export async function startRun(runId: string, startedAt: string, plannedRows?: number): Promise<void> {
  const db = await getAdminDb();
  if (!db) return;
  await db.collection(TEST_CASE_RUN_COLLECTION).doc(runId).set({
    runId, status: 'running', startedAt, updatedAt: startedAt, counts: emptyCounts(), results: 0,
    ...(plannedRows === undefined ? {} : { plannedRows, committedRows: emptyCounts() }),
  }, { merge: true });
}

const countValue = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

/** Return a small allowlist, never the run document or per-check payload. */
export async function readRunProgress(now = Date.now()) {
  const db = await getAdminDb();
  if (!db) return { available: false as const };
  const snap = await db.collection(TEST_CASE_RUN_COLLECTION).orderBy('startedAt', 'desc').limit(1).get();
  if (snap.empty) return { available: true as const, run: null };
  const data = snap.docs[0].data();
  const started = Date.parse(data.startedAt);
  const finished = Date.parse(data.finishedAt);
  const status = data.status === 'running' && Number.isFinite(started) && now - started >= RUN_LOCK_TTL_MS
    ? 'stale' : ['running', 'done', 'failed'].includes(data.status) ? data.status : 'unknown';
  const rows = data.committedRows;
  const valid = countValue(data.plannedRows) && countValue(rows?.pass) && countValue(rows?.fail) && countValue(rows?.blocked)
    && rows.pass + rows.fail + rows.blocked <= data.plannedRows;
  return { available: true as const, run: {
    status,
    startedAt: Number.isFinite(started) ? new Date(started).toISOString() : null,
    finishedAt: Number.isFinite(finished) ? new Date(finished).toISOString() : null,
    rows: valid ? {
      planned: data.plannedRows, pass: rows.pass, fail: rows.fail, blocked: rows.blocked,
      remaining: data.plannedRows - rows.pass - rows.fail - rows.blocked,
    } : null,
  } };
}

/**
 * Writes one finished check into the rows that carry its key, immediately.
 * A run that times out or is cut short therefore keeps every row it finished.
 *
 * Fencing: a row remembers the start time of the run that last wrote it. An
 * older run arriving late never overwrites a row a newer run already wrote.
 */
export async function recordRunResult(
  runId: string,
  startedAt: string,
  result: RunResultRow,
  plannedRows?: ReadonlySet<string>
): Promise<{ written: number; fenced: number }> {
  const db = await getAdminDb();
  if (!db) return { written: 0, fenced: 0 };
  const cases = db.collection(TEST_CASE_COLLECTION);
  const snap = await cases.where('automationKey', '==', result.key).get();
  const at = new Date().toISOString();
  let written = 0;
  let fenced = 0;
  const runRef = db.collection(TEST_CASE_RUN_COLLECTION).doc(runId);
  const patch = { status: result.status, note: result.note, updatedBy: 'automation', updatedAt: at,
    lastRun: { runId, startedAt, at, status: result.status, note: result.note } };
  for (const doc of snap.docs) {
    if (!plannedRows?.has(doc.id)) {
      const previousStart = String(doc.data()?.lastRun?.startedAt || '');
      if (previousStart && previousStart > startedAt) { fenced += 1; continue; }
      await doc.ref.set(patch, { merge: true });
      written += 1;
      continue;
    }
    // The counted outcome and its checklist write commit together. Read the row again
    // in the transaction so a concurrent edit or newer result cannot invalidate the count.
    const outcome = await db.runTransaction(async (tx: any) => {
      const current = await tx.get(doc.ref);
      const last = current.data()?.lastRun;
      if (String(last?.startedAt || '') > startedAt) return 'fenced';
      const savedRun = await tx.get(runRef);
      const summary = savedRun.data()?.committedRows;
      if (last?.runId !== runId && summary) {
        tx.set(runRef, { committedRows: { ...summary, [result.status]: summary[result.status] + 1 } }, { merge: true });
      }
      tx.set(doc.ref, patch, { merge: true });
      return 'written';
    });
    if (outcome === 'written') written += 1;
    else if (outcome === 'fenced') fenced += 1;
  }
  await db.runTransaction(async (tx: any) => {
    const runSnap = await tx.get(runRef);
    const counts: RunCounts = { ...emptyCounts(), ...((runSnap.exists && (runSnap.data() as any)?.counts) || {}) };
    counts[result.status] = (Number(counts[result.status]) || 0) + 1;
    const results = (Number((runSnap.exists && (runSnap.data() as any)?.results) || 0) || 0) + 1;
    tx.set(runRef, { counts, results, updatedAt: at }, { merge: true });
  });
  return { written, fenced };
}

/** Closes the run record with its final state. */
export async function finishRun(runId: string, status: 'done' | 'failed', counts: RunCounts): Promise<void> {
  const db = await getAdminDb();
  if (!db) return;
  const at = new Date().toISOString();
  await db.collection(TEST_CASE_RUN_COLLECTION).doc(runId).set({ status, finishedAt: at, updatedAt: at, counts }, { merge: true });
}

/** Batch form, kept for callers that already hold the whole result list. */
export async function applyRunResults(
  results: RunResultRow[],
  runId: string,
  startedAt = new Date().toISOString()
): Promise<{ updated: number; skipped: number; fenced: number }> {
  let updated = 0;
  let skipped = 0;
  let fenced = 0;
  for (const result of results) {
    const { written, fenced: f } = await recordRunResult(runId, startedAt, result);
    if (written === 0 && f === 0) skipped += 1;
    updated += written;
    fenced += f;
  }
  return { updated, skipped, fenced };
}
