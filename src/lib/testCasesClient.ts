import { authFetch } from './authClient';

/**
 * Client side of the admin test-case checklist. Every call goes to the server; nothing here
 * reads or writes localStorage, so the list survives a browser reset and cannot be edited
 * by someone who only has the page.
 */

export type TestArea = 'auth' | 'member' | 'progress' | 'panel' | 'api' | 'security' | 'data';
export type TestPriority = 'high' | 'medium' | 'low';
export type TestStatus = 'untested' | 'pass' | 'fail' | 'blocked';

export type CoverageTier = 'implemented' | 'server-later' | 'browser-later' | 'needs-fixture' | 'needs-device' | 'human-review';

export interface CaseRunRow {
  key: string;
  area: string;
  title: string;
  status: 'pass' | 'fail' | 'blocked';
  note: string;
  ms: number;
}

export interface TestCaseRow {
  id: string;
  area: TestArea;
  title: string;
  steps: string;
  expected: string;
  titleAr?: string;
  stepsAr?: string;
  expectedAr?: string;
  priority: TestPriority;
  status: TestStatus;
  note: string;
  updatedBy: string;
  updatedAt: string;
  createdAt: string;
  verified?: boolean;
  automationKey?: string;
  lastRun?: { runId: string; at: string; status: string; note: string };
  coverage?: { tier: CoverageTier; note: string };
}

export interface TestSummary {
  automated?: number;
  notRun?: number;
  total: number;
  pass: number;
  fail: number;
  blocked: number;
  untested: number;
}

async function readJson(res: Response): Promise<any> {
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) throw new Error(data?.error || `Request failed (${res.status})`);
  return data;
}

export interface RunProgress {
  available: boolean;
  run?: null | {
    status: 'running' | 'done' | 'failed' | 'stale' | 'unknown';
    startedAt: string | null;
    finishedAt: string | null;
    rows: null | { planned: number; pass: number; fail: number; blocked: number; remaining: number };
  };
}

export async function fetchRunProgress(signal?: AbortSignal): Promise<RunProgress> {
  const res = await authFetch('/api/seo?action=test-case-run-progress', { cache: 'no-store', signal });
  return (await readJson(res)).progress;
}

export async function fetchTestCases(): Promise<{ cases: TestCaseRow[]; summary: TestSummary; automationKeys: string[] }> {
  const data = await readJson(await authFetch('/api/seo?action=test-case-list', { cache: 'no-store' }));
  if (!Array.isArray(data.cases) || !data.summary || !['total', 'pass', 'fail', 'blocked', 'untested'].every(key => Number.isInteger(data.summary[key]))) {
    throw new Error('The server did not return a valid case list and counters');
  }
  return {
    cases: data.cases,
    summary: data.summary,
    automationKeys: Array.isArray(data.automationKeys) ? data.automationKeys : [],
  };
}

export async function saveTestCase(input: Partial<TestCaseRow>): Promise<TestCaseRow> {
  const res = await authFetch('/api/seo?action=test-case-save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ case: input }),
  });
  const data = await readJson(res);
  return data.item as TestCaseRow;
}

export async function deleteTestCase(id: string): Promise<void> {
  const res = await authFetch('/api/seo?action=test-case-delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
  });
  await readJson(res);
}


export interface CaseSuggestion { action: string; timestamp: string; actor: string; area: TestArea }

export async function fetchCaseSuggestions(): Promise<CaseSuggestion[]> {
  const data = await readJson(await authFetch('/api/seo?action=test-case-suggestions', { cache: 'no-store' }));
  if (!Array.isArray(data.suggestions)) throw new Error('No suggestion list returned');
  return data.suggestions;
}

export async function approveCaseSuggestion(actionKey: string, input: Partial<TestCaseRow>) {
  return readJson(await authFetch('/api/seo?action=test-case-approve-suggestion', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ actionKey, confirmed: true, case: input }),
  }));
}


/**
 * Runs the reviewed checks on the server and returns one outcome per key.
 * The server refuses this on any deployment that is not the isolated QA project.
 */
export async function runTestCases(): Promise<{ runId: string; results: CaseRunRow[]; persisted: { updated: number; skipped: number } }> {
  const res = await authFetch('/api/seo?action=test-case-run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  const data = await readJson(res);
  if (!Array.isArray(data.results)) throw new Error('The server did not return run results');
  return { runId: data.runId, results: data.results, persisted: data.persisted || { updated: 0, skipped: 0 } };
}
