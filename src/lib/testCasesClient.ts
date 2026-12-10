import { authFetch } from './authClient';

/**
 * Client side of the admin test-case checklist. Every call goes to the server; nothing here
 * reads or writes localStorage, so the list survives a browser reset and cannot be edited
 * by someone who only has the page.
 */

export type TestArea = 'auth' | 'member' | 'progress' | 'panel' | 'security' | 'data';
export type TestPriority = 'high' | 'medium' | 'low';
export type TestStatus = 'untested' | 'pass' | 'fail' | 'blocked';

export interface TestCaseRow {
  id: string;
  area: TestArea;
  title: string;
  steps: string;
  expected: string;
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

export interface QuickCheckRow {
  name: string;
  ok: boolean;
  ms: number;
  detail: string;
}

async function readJson(res: Response): Promise<any> {
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) throw new Error(data?.error || `Request failed (${res.status})`);
  return data;
}

export async function fetchTestCases(): Promise<{ cases: TestCaseRow[]; summary: TestSummary }> {
  const data = await readJson(await authFetch('/api/seo?action=test-case-list'));
  return {
    cases: Array.isArray(data.cases) ? data.cases : [],
    summary: data.summary || { total: 0, pass: 0, fail: 0, blocked: 0, untested: 0 },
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

export async function runQuickCheck(): Promise<{ checks: QuickCheckRow[]; passed: number; total: number }> {
  const data = await readJson(await authFetch('/api/seo?action=test-case-quick-check', { method: 'POST' }));
  return {
    checks: Array.isArray(data.checks) ? data.checks : [],
    passed: Number(data.passed || 0),
    total: Number(data.total || 0),
  };
}
