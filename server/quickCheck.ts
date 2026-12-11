import { randomUUID } from 'node:crypto';
import { getAdminDb } from './firestoreAdmin.js';
import { getServerSupabaseClient } from './supabaseProxy.js';
import { signToken, verifyToken } from './security.js';
import { writeActivityLog } from './activityLog.js';

export const SERVER_CHECKS = ['database_write_read', 'supabase_schema', 'activity_log', 'auth_session', 'telegram_config', 'live_bundle'] as const;
type Outcome = { status: 'passed' | 'warning' | 'failed'; message: string };
const pass = (message: string): Outcome => ({ status: 'passed', message });
const warn = (message: string): Outcome => ({ status: 'warning', message });
const fail = (message: string): Outcome => ({ status: 'failed', message });
const productionOrigin = 'https://e-gymworkout.vercel.app';
const appTables = ['user_accounts', 'profiles', 'activity_logs', 'admin_settings', 'workout_plans', 'user_secrets'];

export async function runQuickCheck() {
  const run = async (name: typeof SERVER_CHECKS[number], expected: string, check: () => Promise<Outcome>) => {
    const started = performance.now();
    let outcome: Outcome;
    try { outcome = await check(); }
    catch { outcome = fail(`Expected ${expected}; the service returned an error before verification completed.`); }
    return { name, ...outcome, ms: Math.round(performance.now() - started) };
  };
  return Promise.all([
    run('database_write_read', 'a Firestore scratch write, matching read, and cleanup', async () => {
      const db = await getAdminDb();
      if (!db) return warn('Expected a Firestore scratch write; no server database connection was configured.');
      const marker = randomUUID();
      const ref = db.collection('qaScratch').doc(marker);
      let matches = false;
      try {
        await ref.create({ marker });
        const read = await ref.get();
        matches = read.exists && read.get('marker') === marker;
      } finally {
        await ref.delete();
      }
      return matches ? pass('Wrote and read the same disposable Firestore value, then deleted it.')
        : fail('Expected the disposable Firestore value just written; the read was missing or different.');
    }),
    run('supabase_schema', 'a successful metadata-only query for each required table', async () => {
      const { client } = getServerSupabaseClient();
      if (!client) return warn('Expected six Supabase tables to answer; the server has no Supabase connection configured.');
      const results = await Promise.all(appTables.map(async (table) => {
        const key = table === 'user_secrets' ? 'user_id' : 'id';
        const { error, status } = await client.from(table).select(key, { head: true }).abortSignal(AbortSignal.timeout(5000));
        return error || status < 200 || status >= 300 ? `${table} (HTTP ${status || 'unavailable'})` : '';
      }));
      const issues = results.filter(Boolean);
      return issues.length ? fail(`Expected all six Supabase tables to answer; these did not: ${issues.join(', ')}.`)
        : pass('All six Supabase tables, including user_secrets, answered fresh metadata-only queries. No rows were returned.');
    }),
    run('activity_log', 'the exact fresh QA activity entry and its cleanup', async () => {
      const db = await getAdminDb();
      if (!db) return warn('Expected a QA activity entry; no server database connection was configured.');
      const marker = randomUUID();
      const entry = await writeActivityLog({ username: 'quick_check', action: 'quick_check', details: marker });
      if (!entry) return fail('Expected a freshly stored QA activity entry; the writer returned no entry.');
      const ref = db.collection('activityLogs').doc(entry.id);
      try {
        const row = await ref.get();
        return row.exists && row.get('details') === marker && row.get('action') === 'quick_check' && row.get('timestamp') === entry.timestamp
          ? pass('Read back the exact new QA activity entry and removed it.')
          : fail('Expected the exact new QA activity entry; it was missing or did not match.');
      } finally { await ref.delete(); }
    }),
    run('auth_session', 'a signed fixture whose claims match after verification', async () => {
      const id = `qa_${randomUUID()}`;
      const token = signToken({ typ: 'session', sub: id, u: id, role: 'user', src: 'userAccount', tv: 0 }, 30);
      const claims = verifyToken(token, 'session');
      return claims?.sub === id && claims.u === id && claims.role === 'user' && claims.src === 'userAccount' && claims.tv === 0
        ? pass('Signed and verified the same claims for a synthetic account. No login or account lookup was performed.')
        : fail('Expected the same synthetic claims after signing and verifying; verification returned no claims or different claims.');
    }),
    run('telegram_config', 'a readable Telegram config with a bot token and chat', async () => {
      const db = await getAdminDb();
      if (!db) return warn('Expected to read Telegram configuration; no server database connection was configured.');
      const config = (await db.collection('adminSettings').doc('telegramConfig').get()).get('telegramConfig');
      const tokenPresent = typeof config?.botToken === 'string' && Boolean(config.botToken.trim());
      const chatPresent = typeof config?.chatId === 'string' && Boolean(config.chatId.trim());
      if (!tokenPresent || !chatPresent) return warn(`Expected a bot token and chat in the saved config; ${!tokenPresent && !chatPresent ? 'both were missing' : !tokenPresent ? 'the token was missing' : 'the chat was missing'}.`);
      if (config.autoSyncProfiles !== false) return warn('Token and chat are set. Expected profile auto-sync to be explicitly off; it is on or unset. No delivery was attempted.');
      return pass('Token and chat are set, and profile auto-sync is off. This checks saved settings, not Telegram delivery or access enforcement.');
    }),
    run('live_bundle', 'a deployment homepage and a non-empty JavaScript entry bundle', async () => {
      const previewHost = process.env.VERCEL_URL || '';
      const liveOrigin = process.env.VERCEL_ENV === 'production' ? productionOrigin
        : process.env.VERCEL_ENV === 'preview' && /^[a-z0-9-]+\.vercel\.app$/i.test(previewHost) ? `https://${previewHost}` : '';
      if (!liveOrigin) return warn('No deployed app URL is configured for this runtime. This local check did not contact production.');
      const options = { signal: AbortSignal.timeout(8000), redirect: 'error' as const };
      const html = await fetch(liveOrigin, options);
      if (!html.ok || !html.headers.get('content-type')?.includes('text/html')) {
        await html.body?.cancel();
        return fail(`Expected the deployed homepage as HTML; it returned HTTP ${html.status} with ${html.headers.get('content-type') || 'no content type'}.`);
      }
      const bundle = (await html.text()).match(/<script\b[^>]*\bsrc=["'](\/assets\/index-[A-Za-z0-9_-]+\.js)["'][^>]*>/i)?.[1];
      if (!bundle) return fail('Expected a JavaScript entry script in the deployed homepage; the page did not reference one.');
      const js = await fetch(new URL(bundle, liveOrigin), options);
      const mime = js.headers.get('content-type') || '';
      if (!js.ok || !/javascript|ecmascript/i.test(mime)) {
        await js.body?.cancel();
        return fail(`Expected the entry asset as JavaScript; it returned HTTP ${js.status} with ${mime || 'no content type'}.`);
      }
      const source = (await js.text()).trim();
      if (!source || source.startsWith('<')) return fail('Expected a JavaScript body; the entry response was empty or contained markup.');
      return pass('The deployed homepage referenced an entry asset that returned non-empty JavaScript.');
    }),
  ]);
}
