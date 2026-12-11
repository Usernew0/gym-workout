import { authFetch } from './authClient';

/**
 * Client side of the admin test-case checklist. Every call goes to the server; nothing here
 * reads or writes localStorage, so the list survives a browser reset and cannot be edited
 * by someone who only has the page.
 */

export type TestArea = 'auth' | 'member' | 'progress' | 'panel' | 'api' | 'security' | 'data';
export type TestPriority = 'high' | 'medium' | 'low';
export type TestStatus = 'untested' | 'pass' | 'fail' | 'blocked';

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
}

export interface TestSummary {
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

export async function fetchTestCases(): Promise<{ cases: TestCaseRow[]; summary: TestSummary }> {
  const data = await readJson(await authFetch('/api/seo?action=test-case-list', { cache: 'no-store' }));
  if (!Array.isArray(data.cases) || !data.summary || !['total', 'pass', 'fail', 'blocked', 'untested'].every(key => Number.isInteger(data.summary[key]))) {
    throw new Error('The server did not return a valid case list and counters');
  }
  return {
    cases: data.cases,
    summary: data.summary,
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
