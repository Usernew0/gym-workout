// Offline check for preview data isolation. Build first, then run from the repo root.
// It proves two things without touching any network: a preview deployment is locked
// out of the production Firebase project, and the packaged homepage still answers 200
// under that lock with zero Firestore requests.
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
    const { previewDataLocked } = await import('./guard.mjs');

    const setEnv = (env) => {
      for (const key of ['VERCEL_ENV', 'FIREBASE_PROJECT_ID', 'VITE_FIREBASE_PROJECT_ID', 'PREVIEW_DATA_LOCK',
        'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ANON_KEY', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID']) {
        delete process.env[key];
      }
      Object.assign(process.env, env);
    };

    setEnv({ VERCEL_ENV: 'preview' });
    assert.equal(previewDataLocked(), true, 'a preview with no project override must be locked');

    setEnv({ VERCEL_ENV: 'preview', FIREBASE_PROJECT_ID: 'gym-workout-d621e' });
    assert.equal(previewDataLocked(), true, 'a preview pointed at production must be locked');

    setEnv({ VERCEL_ENV: 'preview', FIREBASE_PROJECT_ID: 'gym-workout-preview-test' });
    assert.equal(previewDataLocked(), false, 'a preview pointed at a disposable project is allowed');

    setEnv({ VERCEL_ENV: 'production' });
    assert.equal(previewDataLocked(), false, 'production is never locked');

    setEnv({ PREVIEW_DATA_LOCK: '1' });
    assert.equal(previewDataLocked(), true, 'the explicit lock wins everywhere');
    console.log('guard: preview lock matrix OK');

    // The packaged homepage must still answer 200 while locked, and must not
    // reach Firestore at all.
    setEnv({ VERCEL_ENV: 'preview' });
    const calls = [];
    globalThis.fetch = async (url) => { calls.push(String(url)); throw Error('network disabled for offline QA'); };
    const { default: handler } = await import('./seo.mjs');
    const res = { headers: {}, setHeader(name, value) { this.headers[name] = value; },
      status(value) { this.code = value; return this; }, send(body) { this.body = body; } };
    await handler({ method: 'GET', query: { action: 'html' }, headers: {} }, res);
    assert.equal(res.code, 200, 'the homepage shell must still render on a locked preview');
    assert.match(res.headers['Content-Type'], /^text\\/html/);
    assert.match(res.body, /<title>Gym Workout/);
    assert.match(res.body, /\\/assets\\/index-[a-zA-Z0-9_-]+\\.js/);
    assert.deepEqual(calls.filter(u => u.includes('firestore.googleapis.com')), [], 'a locked preview must make no Firestore request');
    console.log('homepage: 200 with zero Firestore requests while locked');

    // Inherited preview secrets must not reach live services.
    const { getServerSupabaseClient } = await import('./supabaseProxy.js');
    const { sendTelegramText, sendTelegramDocument } = await import('./telegramBotEngine.js');
    const { resolveServerBotToken, guardTelegramWebhook } = await import('./telegramWebhookGuard.js');

    setEnv({ VERCEL_ENV: 'preview', SUPABASE_URL: 'https://production.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service-role-key', TELEGRAM_BOT_TOKEN: 'bot-token', TELEGRAM_CHAT_ID: '123' });
    assert.equal(getServerSupabaseClient().configured, false, 'a locked preview must not use Supabase');
    assert.equal((await sendTelegramText('bot-token', '123', 'hi')).error, 'preview-locked');
    assert.equal((await sendTelegramDocument('bot-token', '123', new Uint8Array([1]), 'a.txt', 'text/plain')).error, 'preview-locked');
    assert.equal(await resolveServerBotToken(), '', 'a locked preview must not resolve a bot token');
    assert.equal((await guardTelegramWebhook({ method: 'POST', headers: {}, body: {} })).ok, false);
    console.log('external services: Supabase and Telegram refuse while locked');

    setEnv({ VERCEL_ENV: 'production', SUPABASE_URL: 'https://production.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service-role-key', TELEGRAM_BOT_TOKEN: 'bot-token' });
    assert.equal(getServerSupabaseClient().configured, true, 'production Supabase must keep working');
    assert.equal(await resolveServerBotToken(), 'bot-token', 'production must keep its bot token');
    console.log('production: Supabase and Telegram unaffected');
  `], { cwd: fixture, env: { PATH: process.env.PATH }, stdio: 'inherit' });
  assert.equal(run.status, 0, 'preview isolation check failed');
} finally {
  await rm(fixture, { recursive: true, force: true });
}
