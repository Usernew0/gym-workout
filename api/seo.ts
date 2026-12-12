import fs from 'node:fs';
import path from 'node:path';
import { publicError } from '../server/security.js';
import { getAdminDb } from '../server/firestoreAdmin.js';
import { previewDataLocked } from '../server/previewGuard.js';
import { requireLiveAuth } from '../server/sessionGuard.js';
import { enforceRateLimit } from '../server/apiRateLimit.js';
import { listActivityLogs, writeActivityLog } from '../server/activityLog.js';
import { bumpAccountTokenVersion, deleteUserAccountFields } from '../server/accountStore.js';
import { loadUserSecret, saveUserSecret } from '../server/secretStore.js';
import { AREAS as TEST_AREAS, PRIORITIES as TEST_PRIORITIES, STATUSES as TEST_STATUSES, acquireRunLock, approveSuggestion, deleteCase, finishRun, listCases, listSuggestions, planRunRows, readRunProgress, recordRunResult, releaseRunLock, saveCase, startRun, summarize } from '../server/testCases.js';
import { AUTOMATION_KEYS, runCaseChecks, runnerRefusal } from '../server/caseRunner.js';
import restTimerHandler from './rest-timer.js';
import { signToken } from '../server/security.js';
import { getServerSupabaseClient } from '../server/supabaseProxy.js';
import { randomUUID } from 'node:crypto';
import authHandler from './auth-actions.js';
import { runQuickCheck } from '../server/quickCheck.js';
import { listTargets, saveTarget, deleteTarget, testTarget, runDryRun, runCopyStep, listSnapshots, restoreSnapshotStep, cleanupCopyData, deleteRun, listRuns, createSnapshot, deleteSnapshot } from '../server/dbCopy.js';

/**
 * SEO settings and the HTML shell.
 *
 * `seo_settings/site` in Firestore holds the title, description, keywords, share
 * image, canonical URL and the robots toggle. The admin panel reads and writes it
 * through this endpoint (server-side, admin token only), and the same endpoint
 * serves `/` with those values written into the built index.html, so crawlers and
 * chat previews see the admin's values without running JavaScript.
 *
 * Actions: html (public), get / save / reset (admin).
 */

const COLLECTION = 'seo_settings';
const DOC_ID = 'site';

const DEFAULTS = {
  title: 'Gym Workout — train hard, track everything',
  description:
    'Upload your workout sheet, log every set and rep while you train, and watch your progress week by week.',
  ogImageUrl: 'https://e-gymworkout.vercel.app/og-image.png',
  keywords: 'gym workout, training plan, workout tracker, sets and reps, progress tracking',
  canonicalUrl: 'https://e-gymworkout.vercel.app/',
  robotsIndex: true,
};

type Seo = typeof DEFAULTS;


/** Fields a member may write on their own account document through the server. */
const MEMBER_WRITABLE_ACCOUNT_KEYS = [
  'displayName',
  'gender',
  'weightUnitPreference',
  'telegramUsername',
  'telegramChatId',
  'telegramNotificationsEnabled',
  'waterIntake',
  'bodyWeightHistory',
  'restTimerPrefs',
  'websiteBackground',
  'visibleTabs',
  'theme',
  'updatedAt',
];

/** The themes the member app knows about (src/lib/theme.tsx). */
const MEMBER_THEME_IDS = ['volt', 'calm', 'scoreboard', 'poster', 'current'];

/**
 * The per-user website background is a compressed image data URL that lives on the
 * member's own account document. It is the only member-writable field that can carry
 * a large blob, so it is validated here instead of being copied straight into the doc.
 * The size cap matches MAX_BG_DATA_URL_CHARS in the member app.
 */
const BACKGROUND_DATA_URL = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const BACKGROUND_MAX_CHARS = 420_000;

function sanitizeMemberBackground(
  value: unknown
): { imageUrl: string; dimPercent: number; updatedAt: string } | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const imageUrl = typeof raw.imageUrl === 'string' ? raw.imageUrl : '';
  if (imageUrl && (imageUrl.length > BACKGROUND_MAX_CHARS || !BACKGROUND_DATA_URL.test(imageUrl))) {
    return null;
  }
  const dim = Number(raw.dimPercent);
  const dimPercent = Number.isFinite(dim) ? Math.min(95, Math.max(20, Math.round(dim))) : 72;
  const updatedAt =
    typeof raw.updatedAt === 'string' && raw.updatedAt.trim()
      ? raw.updatedAt.trim().slice(0, 40)
      : new Date().toISOString();
  return { imageUrl, dimPercent, updatedAt };
}

/** The member-safe subset of an adminSettings document, mirrored into publicSettings/app. */
const PUBLIC_SETTING_KEYS = [
  'favicon',
  'imageUrl',
  'dimPercent',
  'autoLogoutEnabled',
  'autoLogoutMinutes',
  'loginLockoutSeconds',
  'loginMaxAttempts',
  // The gym's default member theme. A member cannot read the adminSettings document
  // that holds it, so without this key the admin's pick never reached a member.
  'defaultTheme',
];

export function buildPublicSettings(setting: any): Record<string, any> {
  const out: Record<string, any> = { updatedAt: new Date().toISOString() };
  for (const key of PUBLIC_SETTING_KEYS) {
    const value = setting?.[key];
    if (value !== undefined) out[key] = value;
  }
  // Only the document that actually carries the bot config may speak for it. A theme or
  // SEO save used to reset these three flags to "not configured" in the member mirror.
  if (setting?.telegramConfig && typeof setting.telegramConfig === 'object') {
    const tg: any = setting.telegramConfig;
    out.telegramBotConfigured = Boolean(String(tg.botToken || '').trim());
    out.telegramEnabled = Boolean(tg.enabled);
    out.telegramNotifyWater = tg.notifyWater !== false;
  }
  return out;
}

function clean(value: unknown, max: number): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function normalize(raw: any): Seo {
  const source = raw || {};
  const image = clean(source.ogImageUrl, 500) || DEFAULTS.ogImageUrl;
  const canonical = clean(source.canonicalUrl, 300) || DEFAULTS.canonicalUrl;
  return {
    title: clean(source.title, 120) || DEFAULTS.title,
    description: clean(source.description, 320) || DEFAULTS.description,
    ogImageUrl: image,
    keywords: clean(source.keywords, 300) || DEFAULTS.keywords,
    canonicalUrl: canonical,
    robotsIndex: source.robotsIndex === undefined ? DEFAULTS.robotsIndex : Boolean(source.robotsIndex),
  };
}

async function readSeo(): Promise<{ seo: Seo; stored: boolean }> {
  try {
    const db = await getAdminDb();
    if (!db) return { seo: normalize(null), stored: false };
    const doc = await db.collection(COLLECTION).doc(DOC_ID).get();
    if (!doc.exists) return { seo: normalize(null), stored: false };
    return { seo: normalize(doc.data()), stored: true };
  } catch {
    return { seo: normalize(null), stored: false };
  }
}

/** The admin Favicon control stores its image in this settings document. */
const FAVICON_COLLECTION = 'adminSettings';
const FAVICON_DOC = 'websiteFavicon';

let faviconCache: { value: string | null; at: number } | null = null;

async function readFavicon(): Promise<string | null> {
  try {
    const db = await getAdminDb();
    if (!db) return null;
    const doc = await db.collection(FAVICON_COLLECTION).doc(FAVICON_DOC).get();
    const value = String((doc.data() as any)?.favicon || '').trim();
    if (!value) return null;
    // Only a real URL or an inline image may go into the attribute.
    if (!/^https?:\/\//i.test(value) && !/^data:image\//i.test(value)) return null;
    return value.slice(0, 400_000);
  } catch {
    return null;
  }
}

/** A minute of caching keeps one Firestore read per page view rather than per request. */
async function readFaviconCached(): Promise<string | null> {
  if (faviconCache && Date.now() - faviconCache.at < 60_000) return faviconCache.value;
  const value = await readFavicon();
  faviconCache = { value, at: Date.now() };
  return value;
}

/** The admin's default member theme lives in this settings document. */
const THEME_COLLECTION = 'adminSettings';
const THEME_DOC = 'appTheme';

let defaultThemeCache: { value: string | null; at: number } | null = null;

async function readDefaultTheme(): Promise<string | null> {
  try {
    const db = await getAdminDb();
    if (!db) return null;
    const doc = await db.collection(THEME_COLLECTION).doc(THEME_DOC).get();
    const value = String((doc.data() as any)?.defaultTheme || '').trim();
    return MEMBER_THEME_IDS.includes(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * Keeps the member-readable mirror in step with the theme the admin picked.
 *
 * The mirror is rewritten whenever the admin saves a setting, so a default chosen before
 * the mirror carried `defaultTheme` would otherwise sit in adminSettings unseen by every
 * member. One cached read, and a merge only when the two differ, closes that gap without
 * asking the admin to save the same choice again.
 */
async function ensurePublicDefaultTheme(): Promise<void> {
  try {
    if (defaultThemeCache && Date.now() - defaultThemeCache.at < 60_000) return;
    const value = await readDefaultTheme();
    defaultThemeCache = { value, at: Date.now() };
    if (!value) return;
    const db = await getAdminDb();
    if (!db) return;
    const mirror = db.collection('publicSettings').doc('app');
    const snap = await mirror.get();
    if (String((snap.data() as any)?.defaultTheme || '') === value) return;
    await mirror.set({ defaultTheme: value, updatedAt: new Date().toISOString() }, { merge: true });
  } catch {
    // A member falls back to volt rather than to a broken page.
  }
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Remove every managed tag, then drop one freshly built block into <head>. */
function injectSeo(html: string, seo: Seo, favicon: string | null = null): string {
  const managed = [
    /<title>[\s\S]*?<\/title>/gi,
    /<meta[^>]+name=["']description["'][^>]*>/gi,
    /<meta[^>]+name=["']keywords["'][^>]*>/gi,
    /<meta[^>]+name=["']robots["'][^>]*>/gi,
    /<meta[^>]+property=["']og:[^"']+["'][^>]*>/gi,
    /<meta[^>]+name=["']twitter:[^"']+["'][^>]*>/gi,
    /<link[^>]+rel=["']canonical["'][^>]*>/gi,
  ];
  let out = html;
  for (const re of managed) out = out.replace(re, '');

  const title = escapeAttr(seo.title);
  const description = escapeAttr(seo.description);
  const image = escapeAttr(seo.ogImageUrl);
  const url = escapeAttr(seo.canonicalUrl);
  const keywords = escapeAttr(seo.keywords);
  const robots = seo.robotsIndex ? 'index, follow' : 'noindex, nofollow';

  const block = [
    `    <title>${title}</title>`,
    `    <meta name="description" content="${description}" />`,
    `    <meta name="keywords" content="${keywords}" />`,
    `    <meta name="robots" content="${robots}" />`,
    `    <link rel="canonical" href="${url}" />`,
    `    <meta property="og:type" content="website" />`,
    `    <meta property="og:site_name" content="Gym Workout" />`,
    `    <meta property="og:title" content="${title}" />`,
    `    <meta property="og:description" content="${description}" />`,
    `    <meta property="og:url" content="${url}" />`,
    `    <meta property="og:image" content="${image}" />`,
    `    <meta property="og:image:type" content="image/png" />`,
    `    <meta property="og:image:width" content="1200" />`,
    `    <meta property="og:image:height" content="630" />`,
    `    <meta name="twitter:card" content="summary_large_image" />`,
    `    <meta name="twitter:title" content="${title}" />`,
    `    <meta name="twitter:description" content="${description}" />`,
    `    <meta name="twitter:image" content="${image}" />`,
  ].join('\n');

  // Crawlers and link previews never run the app, so the uploaded favicon has to be in the
  // served head. The client keeps its own copy of this logic for live changes.
  let faviconTags = '';
  if (favicon) {
    const href = escapeAttr(favicon);
    for (const re of [/<link[^>]+rel=["']icon["'][^>]*>/gi, /<link[^>]+rel=["']shortcut icon["'][^>]*>/gi, /<link[^>]+rel=["']alternate icon["'][^>]*>/gi]) {
      out = out.replace(re, '');
    }
    faviconTags = `\n    <link rel="icon" href="${href}" />\n    <link rel="shortcut icon" href="${href}" />`;
  }

  if (!/<\/head>/i.test(out)) return out;
  return out.replace(/<\/head>/i, `${block}${faviconTags}\n  </head>`);
}

function readShell(): string | null {
  const candidates = [
    path.join(process.cwd(), 'dist', 'app-shell.html'),
    path.join(process.cwd(), 'app-shell.html'),
    path.join(process.cwd(), 'dist', 'index.html'),
    path.join(process.cwd(), 'index.html'),
  ];
  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
    } catch {
      // try the next location
    }
  }
  return null;
}

async function seoHandler(req: any, res: any) {
  const action = String(req.query?.action || req.body?.action || '').trim();

  if (action === 'html') {
    try {
      const { seo } = await readSeo();
      const shell = readShell();
      if (!shell) return res.status(500).send('<!doctype html><title>Gym Workout</title><p>App shell unavailable.</p>');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300');
      const [favicon] = await Promise.all([readFaviconCached(), ensurePublicDefaultTheme()]);
      const html = injectSeo(shell, seo, favicon);
      // A locked build says so in its own HTML, so the lock can be checked
      // from view-source without any dashboard access.
      const locked = previewDataLocked()
        ? html.replace('</head>', '<meta name="gym-data-lock" content="preview-hard-lock"></head>')
        : html;
      return res.status(200).send(locked);
    } catch (err: any) {
      const shell = readShell();
      if (shell) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.status(200).send(shell);
      }
      return res.status(500).send('<!doctype html><title>Gym Workout</title><p>App shell unavailable.</p>');
    }
  }

  try {
    const claims = await requireLiveAuth(req, res);
    if (!claims) return;
    (req as any).__claims = claims;
    if (!(await enforceRateLimit(req, res, 'admin', `user:${claims.sub}`))) return;

    // Actions a signed-in member may call on their own behalf. Everything else here
    // is the admin panel.
    const memberAllowed = new Set(['account-save', 'account-list', 'activity-log-create']);
    if (!memberAllowed.has(action) && claims.role !== 'admin') {
      return res.status(403).json({ success: false, error: 'Forbidden' });
    }

    // The audit trail: members may append their own entries, only admins may read it.
    if (action === 'activity-log-create') {
      const body = req.body || {};
      const username = claims.role === 'admin' ? String(body.username || claims.u) : claims.u;
      const entry = await writeActivityLog({
        username,
        action: String(body.action || 'event'),
        details: String(body.details || ''),
      });
      if (!entry) return res.status(503).json({ success: false, error: 'Database unavailable' });
      return res.status(200).json({ success: true, entry });
    }

    // ---- test cases: the manual checklist kept in the admin panel ----
    if (action === 'test-case-run-progress') {
      if (req.method !== 'GET') return res.status(405).json({ success: false, error: 'Use GET' });
      res.setHeader('Cache-Control', 'private, no-store');
      return res.status(200).json({ success: true, progress: await readRunProgress() });
    }

    if (action === 'test-case-list') {
      const cases = await listCases();
      return res.status(200).json({
        success: true,
        cases,
        summary: summarize(cases),
        automationKeys: AUTOMATION_KEYS,
        areas: TEST_AREAS,
        priorities: TEST_PRIORITIES,
        statuses: TEST_STATUSES,
      });
    }

    if (action === 'test-case-save') {
      if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Use POST' });
      const actor = String((req as any).__claims?.u || 'admin');
      const saved = await saveCase(req.body?.case || req.body || {}, actor);
      if (!saved.ok) return res.status(400).json({ success: false, error: saved.error });
      return res.status(200).json({ success: true, item: saved.item });
    }

    if (action === 'test-case-delete') {
      if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Use POST' });
      const ok = await deleteCase(String(req.body?.id || req.query?.id || ''));
      if (!ok) return res.status(400).json({ success: false, error: 'Could not delete that case' });
      return res.status(200).json({ success: true });
    }

    if (action === 'test-case-suggestions') {
      return res.status(200).json({ success: true, suggestions: await listSuggestions(await listCases()) });
    }

    if (action === 'test-case-approve-suggestion') {
      if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Use POST' });
      if (req.body?.confirmed !== true) return res.status(400).json({ success: false, error: 'Approval is required' });
      const item = await approveSuggestion(String(req.body?.actionKey || ''), req.body?.case, claims.u);
      if (!item) return res.status(409).json({ success: false, error: 'Suggestion no longer pending or case fields incomplete' });
      return res.status(200).json({ success: true, item });
    }

    if (action === 'test-case-quick-check') {
      if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Use POST' });
      return res.status(200).json({ success: true, checks: await runQuickCheck() });
    }

    // Runs the reviewed checks in server/caseRunner.ts and writes each outcome onto
    // the cases that carry the matching key. Refused wherever data access is locked,
    // which includes production, so a test run can never touch the live site.
    if (action === 'test-case-run') {
      if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Use POST' });
      // The runner refuses production on its own, before any policy module is consulted.
      const refusal = runnerRefusal();
      if (refusal.refused) {
        return res.status(503).json({ success: false, error: `Automatic test runs are refused here: ${refusal.reason}.` });
      }
      if (previewDataLocked()) {
        return res.status(503).json({ success: false, error: 'Automatic test runs are disabled on this deployment' });
      }
      const db = await getAdminDb();
      if (!db) return res.status(503).json({ success: false, error: 'Database unavailable' });
      const runId = `run_${randomUUID()}`;
      const startedAt = new Date().toISOString();
      const lock = await acquireRunLock(runId);
      if (!lock.acquired) {
        return res.status(409).json({
          success: false,
          error: 'Another test run is already in progress.',
          activeRunId: lock.holder || null,
          startedAt: lock.startedAt || null,
        });
      }
      const adminAuth = String(req.headers?.authorization || '');
      const fixtureUser = `qa_automation_${randomUUID().slice(0, 8)}`;
      const totals = { updated: 0, skipped: 0, fenced: 0 };
      try {
        // The checklist is seeded lazily on first read. Seed it before the run so the
        // first check's result has rows to land in, even if nobody has opened the panel.
        await listCases();
        const plannedRows = await planRunRows(db);
        await startRun(runId, startedAt, plannedRows.size);
        // A synthetic chat id lets the rest-timer case exercise the stored path; nothing is
        // sent anywhere, the id only satisfies the member-scope lookup.
        await db.collection('userAccounts').doc(fixtureUser).set({
          id: fixtureUser, username: fixtureUser, role: 'user', tokenVersion: 0, telegramChatId: 'qa-synthetic-chat',
        });
        const call = async (fn: any, target: string, options: { role?: 'admin' | 'user' | 'none'; method?: string; body?: any } = {}) => {
          let status = 0;
          let payload: any;
          const role = options.role || 'none';
          const headers: Record<string, string> = {};
          if (role === 'admin') headers.authorization = adminAuth;
          if (role === 'user') {
            headers.authorization = `Bearer ${signToken({ typ: 'session', sub: fixtureUser, u: fixtureUser, role: 'user', src: 'userAccount', tv: 0 }, 300)}`;
          }
          const fakeReq: any = {
            method: options.method || (options.body ? 'POST' : 'GET'),
            query: { action: target }, headers, body: options.body, url: `/api/seo?action=${target}`,
          };
          const fakeRes: any = {
            setHeader() {},
            status(code: number) { status = code; return this; },
            json(data: any) { status ||= 200; payload = data; return this; },
            send(data: any) { status ||= 200; payload = data; return this; },
          };
          await fn(fakeReq, fakeRes);
          return { status, payload };
        };
        const results = await runCaseChecks({
          db,
          adminUsername: String(claims.u || ''),
          memberUsername: fixtureUser,
          seo: (target, options) => call(seoHandler, target, options),
          auth: (target, options) => call(authHandler, target, options),
          restTimer: (target, options) => call(restTimerHandler, target, options),
          supabaseConfigured: Boolean(getServerSupabaseClient().configured),
          telegramConfigured: false,
        }, undefined, async (result) => {
          const wrote = await recordRunResult(runId, startedAt, result, plannedRows);
          totals.updated += wrote.written;
          totals.fenced += wrote.fenced;
          if (wrote.written === 0 && wrote.fenced === 0) totals.skipped += 1;
        });
        const counts = { pass: 0, fail: 0, blocked: 0 } as { pass: number; fail: number; blocked: number };
        for (const r of results) counts[r.status] += 1;
        await finishRun(runId, 'done', counts);
        return res.status(200).json({ success: true, runId, startedAt, results, counts, persisted: totals });
      } catch (err: any) {
        await finishRun(runId, 'failed', { pass: 0, fail: 0, blocked: 0 }).catch(() => {});
        throw err;
      } finally {
        await db.collection('userAccounts').doc(fixtureUser).delete().catch(() => {});
        await releaseRunLock(runId).catch(() => {});
      }
    }

    if (action === 'activity-log-list') {
      const limit = Number(req.body?.limit ?? req.query?.limit ?? 200);
      const logs = await listActivityLogs(limit);
      return res.status(200).json({ success: true, logs });
    }

    if (action === 'get') {
      const { seo, stored } = await readSeo();
      return res.status(200).json({ success: true, settings: seo, defaults: DEFAULTS, stored });
    }

    if (action === 'save') {
      const db = await getAdminDb();
      if (!db) return res.status(503).json({ success: false, error: 'Database unavailable' });
      const body = req.body || {};
      const seo = normalize(body);
      await db
        .collection(COLLECTION)
        .doc(DOC_ID)
        .set({ ...seo, updatedAt: new Date().toISOString(), updatedBy: claims.u }, { merge: true });
      return res.status(200).json({ success: true, settings: seo });
    }

    if (action === 'reset') {
      const db = await getAdminDb();
      if (!db) return res.status(503).json({ success: false, error: 'Database unavailable' });
      await db.collection(COLLECTION).doc(DOC_ID).delete();
      return res.status(200).json({ success: true, settings: normalize(null) });
    }

    if (action === 'account-list') {
      const db = await getAdminDb();
      if (!db) return res.status(503).json({ success: false, error: 'Database unavailable' });
      const snap = await db.collection('userAccounts').get();
      // The hash and the 2FA material belong to user_secrets. The panel does not need
      // them, so they never travel to the browser; it only learns whether a legacy copy
      // is still sitting in the document, which is how the owner sees who is left to
      // migrate.
      const accounts = snap.docs.map((d: any) => {
        const data = d.data() || {};
        const hasLegacyPassword = typeof data.password === 'string' && data.password.length > 0;
        const clean: Record<string, any> = { ...data, id: data.id || d.id, hasLegacyPassword };
        for (const key of ['password', 'twoFactorSecret', 'twoFactorBackupCodes']) delete clean[key];
        return clean;
      });
      if (claims.role === 'admin') {
        return res.status(200).json({ success: true, accounts });
      }
      // A member sees their own account and nothing else. This replaces the browser's
      // direct Firestore read, which the published rules refuse with permission-denied.
      const own = String(claims.u || '').trim().toLowerCase();
      const mine = accounts.filter((a: any) => String(a?.username || '').trim().toLowerCase() === own);
      return res.status(200).json({ success: true, accounts: mine });
    }

    // Cross-database copy targets. Credentials are encrypted at rest and never leave the
    // server: these actions return the label, the project/host identifier, the last four
    // characters of the key, and the last test result, nothing more.
    if (action === 'dbcopy-target-list') {
      const result = await listTargets();
      return res.status(result.status).json(result.json);
    }

    if (action === 'dbcopy-target-save') {
      const result = await saveTarget(req.body || {});
      return res.status(result.status).json(result.json);
    }

    if (action === 'dbcopy-target-delete') {
      const result = await deleteTarget(req.body || {});
      return res.status(result.status).json(result.json);
    }

    if (action === 'dbcopy-target-test') {
      const result = await testTarget(req.body || {});
      return res.status(result.status).json(result.json);
    }

    // Dry run: reports what a copy would write and writes nothing.
    if (action === 'dbcopy-dry-run') {
      const result = await runDryRun(req.body || {});
      return res.status(result.status).json(result.json);
    }

    // Chunked copy: one bounded batch per request, cursor saved between calls.
    if (action === 'dbcopy-run') {
      const result = await runCopyStep(req.body || {});
      return res.status(result.status).json(result.json);
    }

    if (action === 'dbcopy-run-list') {
      const result = await listRuns();
      return res.status(result.status).json(result.json);
    }

    if (action === 'dbcopy-run-delete') {
      const result = await deleteRun(req.body || {});
      return res.status(result.status).json(result.json);
    }

    if (action === 'dbcopy-snapshot-create') {
      const result = await createSnapshot(req.body || {});
      return res.status(result.status).json(result.json);
    }

    if (action === 'dbcopy-snapshot-list') {
      const result = await listSnapshots();
      return res.status(result.status).json(result.json);
    }

    // Delete one snapshot's stored documents. The five tables are not touched.
    if (action === 'dbcopy-snapshot-delete') {
      const result = await deleteSnapshot(req.body || {});
      return res.status(result.status).json(result.json);
    }

    // Restore a snapshot back into this database, one bounded batch per call.
    if (action === 'dbcopy-restore') {
      const result = await restoreSnapshotStep(req.body || {});
      return res.status(result.status).json(result.json);
    }

    // Deletes finished runs past retention and snapshot documents past their expiry.
    if (action === 'dbcopy-cleanup') {
      const result = await cleanupCopyData(req.body || {});
      return res.status(result.status).json(result.json);
    }

    // plan-repair: admin-only, rewrites a single workoutPlans document's `exercises`
    // array. It exists because a bad write turned one plan's exercises into a map and
    // the member's sheet could not render. Without `exercises` in the body it only
    // reports the current shape (array vs object, length, first keys) so it can be
    // used to diagnose before repairing. Reached through the admin dispatcher, which
    // rejects any caller whose session claim is not role=admin.
    // plan-scratch-create / plan-scratch-delete: admin-only test fixtures for the
    // worksheet editor. Created documents carry qaScratch:true, and the delete action
    // refuses any plan without that marker, so it can never remove a real plan.
    if (action === 'plan-scratch-create') {
      const db = await getAdminDb();
      if (!db) return res.status(503).json({ success: false, error: 'Database unavailable' });
      const owner = String(req.body?.ownerUsername || '').trim();
      if (!owner) return res.status(400).json({ success: false, error: 'ownerUsername required' });
      const stamp = Date.now();
      const planId = `plan_qa_${stamp}`;
      const exercises = [1, 2, 3, 4].map((n) => ({
        id: `ex_qa_${stamp}_${n}`,
        day: 'DAY 1 — QA',
        name: `${n}. QA Exercise ${n}`,
        sets: '3',
        reps: '5–12',
        notes: '',
        videoUrl: ''
      }));
      await db.collection('workoutPlans').doc(planId).set({
        id: planId,
        ownerUsername: owner,
        title: 'QA Scratch Sheet',
        description: 'Temporary plan used to test the worksheet editor.',
        instructions: '',
        weeks: 4,
        defaultWeightUnit: 'kg',
        sourceFileName: 'qa-scratch.xlsx',
        exercises,
        progress: {},
        exerciseLogs: {},
        createdBy: claims.u,
        assignedByAdmin: true,
        qaScratch: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      return res.status(200).json({ success: true, planId, exercises: exercises.length });
    }

    if (action === 'plan-scratch-delete') {
      const db = await getAdminDb();
      if (!db) return res.status(503).json({ success: false, error: 'Database unavailable' });
      const planId = String(req.body?.planId || '').trim();
      if (!planId) return res.status(400).json({ success: false, error: 'planId required' });
      const ref = db.collection('workoutPlans').doc(planId);
      const snap = await ref.get();
      if (!snap.exists) return res.status(404).json({ success: false, error: 'Plan not found' });
      if ((snap.data() as any)?.qaScratch !== true) {
        return res.status(403).json({ success: false, error: 'Refusing to delete a plan that is not a QA scratch plan' });
      }
      await ref.delete();
      return res.status(200).json({ success: true, deleted: planId });
    }

    if (action === 'plan-repair') {
      const db = await getAdminDb();
      if (!db) return res.status(503).json({ success: false, error: 'Database unavailable' });
      const planId = String(req.body?.planId || '').trim();
      if (!planId) return res.status(400).json({ success: false, error: 'planId required' });
      const ref = db.collection('workoutPlans').doc(planId);
      const snap = await ref.get();
      if (!snap.exists) return res.status(404).json({ success: false, error: 'Plan not found' });
      const data: any = snap.data() || {};
      const current = data.exercises;
      if (!Array.isArray(req.body?.exercises)) {
        return res.status(200).json({
          success: true,
          shape: Array.isArray(current) ? 'array' : typeof current,
          keys: current && !Array.isArray(current) ? Object.keys(current).slice(0, 10) : null,
          n: Array.isArray(current) ? current.length : null
        });
      }
      await ref.set({ exercises: req.body.exercises, updatedAt: new Date().toISOString() }, { merge: true });
      return res.status(200).json({ success: true, restored: req.body.exercises.length });
    }

    if (action === 'account-save') {
      const db = await getAdminDb();
      if (!db) return res.status(503).json({ success: false, error: 'Database unavailable' });
      const account = req.body?.account || {};
      const accountId = String(account.id || '').trim();
      const username = String(account.username || '').trim();
      if (!accountId || !username) {
        return res.status(400).json({ success: false, error: 'id and username are required' });
      }
      if (username.toLowerCase() === 'admin') {
        return res.status(400).json({ success: false, error: 'The admin login lives in adminSettings, not here.' });
      }
      const isAdmin = String((req as any).__claims?.role || '') === 'admin';
      if (!isAdmin) {
        // A member may only touch their own document, and never the fields the
        // rules used to guard: role, password and the 2FA material.
        const claimUsername = String((req as any).__claims?.u || '').trim().toLowerCase();
        if (!claimUsername || username.toLowerCase() !== claimUsername) {
          return res.status(403).json({ success: false, error: 'Forbidden' });
        }
        // The document id arrives from the client, so check the document it names is
        // really this member's before writing anything into it.
        const targetSnap = await db.collection('userAccounts').doc(accountId).get();
        const targetUsername = targetSnap?.exists
          ? String(targetSnap.data()?.username || '').trim().toLowerCase()
          : '';
        if (!targetUsername || targetUsername !== claimUsername) {
          return res.status(403).json({ success: false, error: 'Forbidden' });
        }
        const memberPayload: Record<string, unknown> = {};
        for (const key of MEMBER_WRITABLE_ACCOUNT_KEYS) {
          if (account[key] !== undefined) memberPayload[key] = account[key];
        }
        if (memberPayload.websiteBackground !== undefined) {
          const background = sanitizeMemberBackground(memberPayload.websiteBackground);
          if (!background) {
            return res.status(400).json({
              success: false,
              error: 'That background image is not a valid PNG, JPG, WEBP or GIF.',
            });
          }
          memberPayload.websiteBackground = background;
        }
        if (memberPayload.theme !== undefined) {
          const theme = String(memberPayload.theme || '').trim();
          if (!MEMBER_THEME_IDS.includes(theme)) {
            return res.status(400).json({ success: false, error: 'Unknown theme.' });
          }
          memberPayload.theme = theme;
        }
        await db.collection('userAccounts').doc(accountId).set(memberPayload, { merge: true });
        return res.status(200).json({ success: true, id: accountId });
      }
      // The admin path: secrets never go into the member-readable document. The
      // password hash (the panel sends sha256_v1, the server upgrades it to scrypt at
      // the next sign-in) goes to user_secrets when that table is in use, and a
      // password change kills every session the member has open.
      const incomingPassword = typeof account.password === 'string' ? account.password : '';
      const payload: Record<string, any> = { ...account, id: accountId };
      for (const key of ['password', 'twoFactorSecret', 'twoFactorBackupCodes']) delete payload[key];

      const existingSnap = await db.collection('userAccounts').doc(accountId).get();
      const existingSecret = await loadUserSecret(accountId, username).catch(() => null);
      const existingPassword =
        (existingSnap.exists ? String(existingSnap.data()?.password || '') : '') ||
        String(existingSecret?.passwordHash || '');
      if (incomingPassword && incomingPassword !== existingPassword) {
        const stored = await saveUserSecret(accountId, username, { passwordHash: incomingPassword });
        if (!stored) payload.password = incomingPassword;
        else await deleteUserAccountFields(accountId, ['password', 'twoFactorSecret', 'twoFactorBackupCodes']);
        await bumpAccountTokenVersion('userAccount', accountId);
      }

      await db.collection('userAccounts').doc(accountId).set(payload, { merge: true });
      return res.status(200).json({ success: true, id: accountId });
    }

    if (action === 'account-delete') {
      const db = await getAdminDb();
      if (!db) return res.status(503).json({ success: false, error: 'Database unavailable' });
      const accountId = String(req.body?.id || '').trim();
      if (!accountId) return res.status(400).json({ success: false, error: 'id is required' });
      await db.collection('userAccounts').doc(accountId).delete();
      return res.status(200).json({ success: true, deleted: accountId });
    }

    if (action === 'admin-setting-save') {
      const db = await getAdminDb();
      if (!db) return res.status(503).json({ success: false, error: 'Database unavailable' });
      const setting = req.body?.setting;
      const settingId = String(setting?.id || '').trim();
      if (!settingId || !/^[A-Za-z0-9_-]{1,128}$/.test(settingId)) {
        return res.status(400).json({ success: false, error: 'A valid setting id is required' });
      }
      // Admin logins keep their 2FA material in this document (it is server-only, no
      // member can read it). A changed admin password bumps that admin's token
      // version, so the same revocation rule applies to the panel.
      let toSave: any = { ...setting, id: settingId };
      if (settingId === 'adminAccounts' && Array.isArray(setting?.adminAccounts)) {
        const prevSnap = await db.collection('adminSettings').doc('adminAccounts').get();
        const prevList: any[] = (prevSnap.exists && prevSnap.data()?.adminAccounts) || [];
        const prevById = new Map(prevList.map((a) => [String(a?.id), a]));
        toSave.adminAccounts = setting.adminAccounts.map((a: any) => {
          const prev: any = prevById.get(String(a?.id));
          const prevVersion = Number(prev?.tokenVersion) || 0;
          const passwordChanged =
            Boolean(prev) && typeof a?.password === 'string' && a.password !== String(prev?.password || '');
          const version = passwordChanged
            ? prevVersion + 1
            : Math.max(prevVersion, Number(a?.tokenVersion) || 0);
          return { ...a, tokenVersion: version };
        });
      }

      await db.collection('adminSettings').doc(settingId).set(toSave, { merge: true });
      // Keep the member-readable mirror in step, the same way the client used to.
      await db.collection('publicSettings').doc('app').set(buildPublicSettings(toSave), { merge: true });
      return res.status(200).json({ success: true, id: settingId });
    }

    if (action === 'admin-setting-delete') {
      const db = await getAdminDb();
      if (!db) return res.status(503).json({ success: false, error: 'Database unavailable' });
      const settingId = String(req.body?.id || '').trim();
      if (!settingId) return res.status(400).json({ success: false, error: 'id is required' });
      await db.collection('adminSettings').doc(settingId).delete();
      return res.status(200).json({ success: true, deleted: settingId });
    }

    return res.status(400).json({ success: false, error: 'Unknown action' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: publicError(err, 'SEO settings error') });
  }
}

export default seoHandler;
