// Offline proof for the preview hard data lock. Build first, then run from the repo root.
// It asserts that NO environment combination unlocks anything: the lock is a source
// constant compiled into the client bundle and the server functions.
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
  await copyFile('dist/app-shell.html', path.join(fixture, 'dist/app-shell.html'));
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
    const { previewDataLocked, PREVIEW_HARD_LOCK } = await import('./guard.mjs');
    const { getServerSupabaseClient } = await import('./supabaseProxy.js');
    const { sendTelegramText, sendTelegramDocument } = await import('./telegramBotEngine.js');
    const { resolveServerBotToken, guardTelegramWebhook } = await import('./telegramWebhookGuard.js');

    const ENV_KEYS = ['VERCEL_ENV', 'FIREBASE_PROJECT_ID', 'VITE_FIREBASE_PROJECT_ID', 'PREVIEW_DATA_LOCK',
      'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ANON_KEY', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'];
    const setEnv = (env) => {
      for (const key of ENV_KEYS) delete process.env[key];
      Object.assign(process.env, env);
    };

    assert.equal(PREVIEW_HARD_LOCK, true, 'the lock must be a source constant');

    const combos = [
      ['nothing set', {}],
      ['preview, no ids', { VERCEL_ENV: 'preview' }],
      ['preview pointed at production', { VERCEL_ENV: 'preview', FIREBASE_PROJECT_ID: 'gym-workout-d621e' }],
      ['preview pointed at a disposable project', { VERCEL_ENV: 'preview', FIREBASE_PROJECT_ID: 'gym-workout-preview-test' }],
      ['production with a disposable project', { VERCEL_ENV: 'production', FIREBASE_PROJECT_ID: 'gym-workout-preview-test' }],
      ['production with the production project', { VERCEL_ENV: 'production', FIREBASE_PROJECT_ID: 'gym-workout-d621e' }],
      ['lock env removed but production ids present', { VITE_FIREBASE_PROJECT_ID: 'gym-workout-d621e' }],
    ];
    for (const [label, env] of combos) {
      setEnv({ ...env, SUPABASE_URL: 'https://production.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service-role-key', TELEGRAM_BOT_TOKEN: 'bot-token', TELEGRAM_CHAT_ID: '123' });
      assert.equal(previewDataLocked(), true, 'guard must stay locked: ' + label);
      assert.equal(getServerSupabaseClient().configured, false, 'Supabase must stay off: ' + label);
      assert.equal(await resolveServerBotToken(), '', 'bot token must stay empty: ' + label);
      assert.equal((await sendTelegramText('bot-token', '123', 'hi')).error, 'preview-locked', 'sendText: ' + label);
      assert.equal((await sendTelegramDocument('bot-token', '123', new Uint8Array([1]), 'a.txt', 'text/plain')).error, 'preview-locked', 'sendDocument: ' + label);
      assert.equal((await guardTelegramWebhook({ method: 'POST', headers: {}, body: {} })).ok, false, 'webhook: ' + label);
    }
    console.log('guard: no environment combination unlocks Firebase, Supabase or Telegram');

    // The packaged homepage must still answer 200 while locked, must not reach
    // Firestore, and must say it is locked.
    setEnv({ VERCEL_ENV: 'production' });
    const calls = [];
    globalThis.fetch = async (url) => { calls.push(String(url)); throw Error('network disabled for offline QA'); };
    const { default: handler } = await import('./seo.mjs');
    const res = { headers: {}, setHeader(name, value) { this.headers[name] = value; },
      status(value) { this.code = value; return this; }, send(body) { this.body = body; } };
    await handler({ method: 'GET', query: { action: 'html' }, headers: {} }, res);
    assert.equal(res.code, 200, 'the homepage shell must still render while locked');
    assert.match(res.headers['Content-Type'], /^text\\/html/);
    assert.match(res.body, /<title>Gym Workout/);
    assert.match(res.body, /\\/assets\\/index-[a-zA-Z0-9_-]+\\.js/);
    assert.match(res.body, /<meta name="gym-data-lock" content="preview-hard-lock">/, 'the locked shell must say so');
    assert.deepEqual(calls.filter(u => u.includes('firestore.googleapis.com')), [], 'a locked build must make no Firestore request');
    console.log('homepage: 200, zero Firestore requests, lock marker present');
  `], { cwd: fixture, env: { PATH: process.env.PATH }, stdio: 'inherit' });
  assert.equal(run.status, 0, 'preview isolation check failed');
} finally {
  await rm(fixture, { recursive: true, force: true });
}
