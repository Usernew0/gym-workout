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
    entryPoints: ['src/lib/previewPolicy.ts'], bundle: true, platform: 'node', target: 'node22',
    format: 'esm', packages: 'external', outfile: path.join(fixture, 'previewPolicy.mjs'),
  });
  await build({
    entryPoints: ['server/supabaseProxy.ts', 'server/telegramBotEngine.ts', 'server/telegramWebhookGuard.ts'],
    bundle: true, platform: 'node', target: 'node22', format: 'esm', packages: 'external',
    outdir: fixture,
  });

  const run = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    const guard = await import('./guard.mjs');
    const policy = await import('./previewPolicy.mjs');
    const { getServerSupabaseClient } = await import('./supabaseProxy.js');
    const { sendTelegramText, sendTelegramDocument } = await import('./telegramBotEngine.js');
    const { resolveServerBotToken, guardTelegramWebhook } = await import('./telegramWebhookGuard.js');

    // 1. The allowlist is the only thing that decides, and it is source-only.
    assert.equal(policy.isAllowedProject('backup-home-1f9c5'), true, 'the disposable project is allowlisted');
    assert.equal(policy.isAllowedProject('gym-workout-d621e'), false, 'production is not allowlisted');
    assert.equal(policy.isAllowedProject('some-other-project'), false);
    assert.equal(policy.isAllowedProject(''), false);
    assert.equal(policy.isAllowedSupabaseUrl('https://production.supabase.co'), false, 'no Supabase project is allowlisted');
    console.log('policy: only the allowlisted project is reachable');

    const ENV_KEYS = ['VERCEL_ENV', 'FIREBASE_PROJECT_ID', 'VITE_FIREBASE_PROJECT_ID', 'PREVIEW_DATA_LOCK',
      'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ANON_KEY', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'];
    const setEnv = (env) => {
      for (const key of ENV_KEYS) delete process.env[key];
      Object.assign(process.env, env);
    };
    const live = { SUPABASE_URL: 'https://production.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service-role-key', TELEGRAM_BOT_TOKEN: 'bot-token', TELEGRAM_CHAT_ID: '123' };

    // 2. The allowlisted project opens Firestore, and nothing else.
    setEnv({ ...live, FIREBASE_PROJECT_ID: 'backup-home-1f9c5' });
    assert.equal(guard.previewDataLocked(), false, 'the allowlisted project must be usable');
    assert.equal(getServerSupabaseClient().configured, false, 'Supabase stays off');
    assert.equal(await resolveServerBotToken(), '', 'Telegram stays off');
    assert.equal((await sendTelegramText('bot-token', '123', 'hi')).error, 'preview-locked');
    assert.equal((await guardTelegramWebhook({ method: 'POST', headers: {}, body: {} })).ok, false);
    console.log('allowlisted project: Firestore open, Supabase and Telegram still refused');

    // 3. Every other configuration stays locked, whatever the environment says.
    const lockedCombos = [
      ['nothing set', {}],
      ['preview', { VERCEL_ENV: 'preview' }],
      ['production', { VERCEL_ENV: 'production' }],
      ['the production project', { FIREBASE_PROJECT_ID: 'gym-workout-d621e' }],
      ['an unlisted project', { FIREBASE_PROJECT_ID: 'some-other-live-project' }],
      ['explicit lock with the allowlisted project', { FIREBASE_PROJECT_ID: 'backup-home-1f9c5', PREVIEW_DATA_LOCK: '1' }],
    ];
    for (const [label, env] of lockedCombos) {
      setEnv({ ...env, ...live });
      assert.equal(guard.previewDataLocked(), true, 'must stay locked: ' + label);
      assert.equal(getServerSupabaseClient().configured, false, 'Supabase must stay off: ' + label);
      assert.equal(await resolveServerBotToken(), '', 'bot token must stay empty: ' + label);
      assert.equal((await sendTelegramDocument('bot-token', '123', new Uint8Array([1]), 'a.txt', 'text/plain')).error, 'preview-locked', label);
    }
    console.log('every other configuration: locked');

    // 4. The homepage shell renders in both states, without any Firestore traffic.
    const calls = [];
    globalThis.fetch = async (url) => { calls.push(String(url)); throw Error('network disabled for offline QA'); };
    const { default: handler } = await import('./seo.mjs');
    const render = async () => {
      const res = { headers: {}, setHeader(name, value) { this.headers[name] = value; },
        status(value) { this.code = value; return this; }, send(body) { this.body = body; } };
      await handler({ method: 'GET', query: { action: 'html' }, headers: {} }, res);
      return res;
    };
    setEnv({ FIREBASE_PROJECT_ID: 'gym-workout-d621e' });
    const lockedRes = await render();
    assert.equal(lockedRes.code, 200);
    assert.match(lockedRes.headers['Content-Type'], /^text\\/html/);
    assert.match(lockedRes.body, /<title>Gym Workout/);
    assert.match(lockedRes.body, /\\/assets\\/index-[a-zA-Z0-9_-]+\\.js/);
    assert.match(lockedRes.body, /<meta name="gym-data-lock" content="preview-hard-lock">/, 'the locked shell must say so');

    setEnv({ FIREBASE_PROJECT_ID: 'backup-home-1f9c5' });
    const openRes = await render();
    assert.equal(openRes.code, 200);
    assert.doesNotMatch(openRes.body, /gym-data-lock/, 'the allowlisted shell must not claim to be locked');
    assert.deepEqual(calls.filter(u => u.includes('firestore.googleapis.com')), [], 'no Firestore request may happen offline');
    console.log('homepage: 200 locked and unlocked, zero Firestore requests');
  `], { cwd: fixture, env: { PATH: process.env.PATH }, stdio: 'inherit' });
  assert.equal(run.status, 0, 'preview isolation check failed');
} finally {
  await rm(fixture, { recursive: true, force: true });
}
