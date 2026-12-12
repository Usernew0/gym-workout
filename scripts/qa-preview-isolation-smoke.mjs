// Offline proof for the preview data policy. Build first, then run from the repo root.
// The policy is a source allowlist: this build may only reach backends named in
// src/lib/previewPolicy.ts, and no environment variable can widen it.
import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';

assert.equal(Number(process.versions.node.split('.')[0]), 22, 'This check targets Node 22');
const root = process.cwd();
const fixture = await mkdtemp(path.join(os.tmpdir(), 'gym-preview-isolation-'));
try {
  await mkdir(path.join(fixture, 'dist'));
  await copyFile('dist/app-shell.html', path.join(fixture, 'dist', 'app-shell.html'));
  await symlink(path.join(root, 'node_modules'), path.join(fixture, 'node_modules'), 'dir');
  await build({
    entryPoints: ['api/seo.ts'], bundle: true, platform: 'node', target: 'node22',
    format: 'esm', packages: 'external', outfile: path.join(fixture, 'seo.mjs'),
  });
  await build({
    entryPoints: ['server/previewGuard.ts'], bundle: true, platform: 'node', target: 'node22',
    format: 'esm', packages: 'external', outfile: path.join(fixture, 'guard.mjs'),
  });
  await build({
    entryPoints: ['server/supabaseProxy.ts', 'server/telegramBotEngine.ts', 'server/telegramWebhookGuard.ts'],
    bundle: true, platform: 'node', target: 'node22', format: 'esm', packages: 'external',
    outdir: fixture,
  });

  const run = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    const guard = await import('./guard.mjs');
    const { getServerSupabaseClient } = await import('./supabaseProxy.js');
    const { sendTelegramText, sendTelegramDocument } = await import('./telegramBotEngine.js');
    const { resolveServerBotToken, guardTelegramWebhook } = await import('./telegramWebhookGuard.js');

    // 1. The mechanism itself, tested with a fake allowlist so nothing has to be
    //    added to the real one.
    assert.equal(guard.projectAllowed('qa-project', ['qa-project']), true);
    assert.equal(guard.projectAllowed('gym-workout-d621e', ['qa-project']), false);
    assert.equal(guard.projectAllowed('gym-workout-d621e'), false, 'production is not in the real allowlist');
    assert.equal(guard.projectAllowed(''), false);
    assert.equal(guard.supabaseAllowed('https://qa.supabase.co', ['https://qa.supabase.co']), true);
    assert.equal(guard.supabaseAllowed('https://production.supabase.co'), false);
    assert.equal(guard.telegramAllowed(true), true);
    assert.equal(guard.telegramAllowed(), false, 'telegram is off by default');
    console.log('policy: allowlist decides, defaults deny');

    // 2. No environment combination changes the answer, including no VERCEL_ENV.
    const ENV_KEYS = ['VERCEL_ENV', 'FIREBASE_PROJECT_ID', 'VITE_FIREBASE_PROJECT_ID', 'PREVIEW_DATA_LOCK',
      'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ANON_KEY', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'];
    const setEnv = (env) => {
      for (const key of ENV_KEYS) delete process.env[key];
      Object.assign(process.env, env);
    };
    const live = { SUPABASE_URL: 'https://production.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service-role-key', TELEGRAM_BOT_TOKEN: 'bot-token', TELEGRAM_CHAT_ID: '123' };
    const combos = [
      ['nothing set', {}],
      ['preview', { VERCEL_ENV: 'preview' }],
      ['production', { VERCEL_ENV: 'production' }],
      ['preview with the production id', { VERCEL_ENV: 'preview', FIREBASE_PROJECT_ID: 'gym-workout-d621e' }],
      ['production with the production id', { VERCEL_ENV: 'production', FIREBASE_PROJECT_ID: 'gym-workout-d621e' }],
      ['no VERCEL_ENV with an unlisted id', { FIREBASE_PROJECT_ID: 'some-other-live-project' }],
    ];
    for (const [label, env] of combos) {
      setEnv({ ...env, ...live });
      assert.equal(guard.previewDataLocked(), true, 'Firestore must stay locked: ' + label);
      assert.equal(getServerSupabaseClient().configured, false, 'Supabase must stay off: ' + label);
      assert.equal(await resolveServerBotToken(), '', 'bot token must stay empty: ' + label);
      assert.equal((await sendTelegramText('bot-token', '123', 'hi')).error, 'preview-locked', 'sendText: ' + label);
      assert.equal((await sendTelegramDocument('bot-token', '123', new Uint8Array([1]), 'a.txt', 'text/plain')).error, 'preview-locked', 'sendDocument: ' + label);
      assert.equal((await guardTelegramWebhook({ method: 'POST', headers: {}, body: {} })).ok, false, 'webhook: ' + label);
    }
    console.log('environment: no variable, and no missing VERCEL_ENV, opens anything');

    // 3. The packaged homepage still answers 200, without Firestore, and says it is locked.
    setEnv({ VERCEL_ENV: 'production' });
    const calls = [];
    globalThis.fetch = async (url) => { calls.push(String(url)); throw Error('network disabled for offline QA'); };
    const { default: handler } = await import('./seo.mjs');
    const res = { headers: {}, setHeader(name, value) { this.headers[name] = value; },
      status(value) { this.code = value; return this; }, send(body) { this.body = body; } };
    await handler({ method: 'GET', query: { action: 'html' }, headers: {} }, res);
    assert.equal(res.code, 200, 'the homepage shell must still render');
    assert.match(res.headers['Content-Type'], /^text\\/html/);
    assert.match(res.body, /<title>Gym Workout/);
    assert.match(res.body, /\\/assets\\/index-[a-zA-Z0-9_-]+\\.js/);
    assert.match(res.body, /<meta name="gym-data-lock" content="preview-hard-lock">/, 'the shell must say it is locked');
    assert.deepEqual(calls.filter(u => u.includes('firestore.googleapis.com')), [], 'no Firestore request may happen');
    console.log('homepage: 200, zero Firestore requests, lock marker present');
  `], { cwd: fixture, env: { PATH: process.env.PATH }, stdio: 'inherit' });
  assert.equal(run.status, 0, 'preview isolation check failed');
} finally {
  await rm(fixture, { recursive: true, force: true });
}
