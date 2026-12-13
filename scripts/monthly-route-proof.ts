/** Local check of the configured cron target. Does not invoke Vercel, Firestore or Telegram. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Imports are lazy so the app cannot use a project supplied by the shell.
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:1';
const { default: handler } = await import('../api/app.js');
const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const path: string = config.crons[0].path;
const url = new URL(path, 'http://localhost');
const invoke = async (requestUrl: string, query: Record<string, string>, authorization?: string) => {
  const result = { status: 0, body: undefined as unknown };
  const res = {
    status(code: number) { result.status = code; return this; },
    json(body: unknown) { result.body = body; return this; },
  };
  await handler({ method: 'GET', url: requestUrl, query, headers: { authorization } }, res);
  return result;
};

delete process.env.CRON_SECRET;
assert.deepEqual(await invoke(path, Object.fromEntries(url.searchParams)), {
  status: 503, body: { success: false, error: 'Scheduled sending is not configured.' },
});
assert.equal((await invoke(url.pathname, {})).status, 404,
  'Without the action, the shared API entry cannot infer this scheduled job');
process.env.CRON_SECRET = 'test-only-not-a-credential';
assert.deepEqual(await invoke(path, Object.fromEntries(url.searchParams)), {
  status: 401, body: { success: false, error: 'Unauthorized' },
});
console.log('checks passed: 3');
