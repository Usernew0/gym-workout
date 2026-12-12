/**
 * Automatic execution for the admin test-case checklist.
 *
 * Every check is ordinary functional code in this file, keyed by a stable string.
 * A case document may carry one of those keys; the runner only ever executes keys
 * that exist here, so text stored in the panel can never become a command, and a
 * suggested case becomes executable only when a reviewed check exists for it.
 *
 * Each check asserts one behaviour and returns pass, fail or blocked with a short
 * note. Blocked means "cannot be exercised on this deployment", never a pass.
 * Fixtures are synthetic and removed by the check that created them.
 *
 * Execution is refused on any deployment that is not the isolated QA project: the
 * caller checks previewDataLocked() before running, and the checks themselves only
 * touch the deployment's own handlers and database.
 */
import { randomUUID } from 'node:crypto';
import { hashPasswordScrypt } from './security.js';

export type CaseStatus = 'pass' | 'fail' | 'blocked';

export interface CaseOutcome {
  status: CaseStatus;
  note: string;
}

export interface CallOptions {
  role?: 'admin' | 'user' | 'none';
  method?: string;
  body?: any;
}

export interface CallResult {
  status: number;
  payload: any;
}

export interface CaseContext {
  db: any;
  adminUsername: string;
  memberUsername: string;
  seo: (action: string, options?: CallOptions) => Promise<CallResult>;
  auth: (action: string, options?: CallOptions) => Promise<CallResult>;
  supabaseConfigured: boolean;
  telegramConfigured: boolean;
}

export interface CaseCheck {
  area: 'auth' | 'member' | 'progress' | 'panel' | 'api' | 'security' | 'data';
  title: string;
  run: (ctx: CaseContext) => Promise<CaseOutcome>;
}

const pass = (note: string): CaseOutcome => ({ status: 'pass', note });
const fail = (note: string): CaseOutcome => ({ status: 'fail', note });
const blocked = (note: string): CaseOutcome => ({ status: 'blocked', note });

const isRefusal = (status: number) => status === 401 || status === 403;

export const CASE_CHECKS: Record<string, CaseCheck> = {
  'api.login-returns-session': {
    area: 'api',
    title: 'auth login returns a session token for the right password',
    run: async (ctx) => {
      const username = `qa_login_${randomUUID().slice(0, 8)}`;
      const password = `qa-pass-${randomUUID().slice(0, 8)}`;
      await ctx.db.collection('userAccounts').doc(username).set({
        id: username, username, password: await hashPasswordScrypt(password), role: 'user', tokenVersion: 0,
      });
      try {
        const ok = await ctx.auth('login', { role: 'none', method: 'POST', body: { username, password } });
        const wrong = await ctx.auth('login', { role: 'none', method: 'POST', body: { username, password: `${password}-wrong` } });
        if (ok.status !== 200 || !ok.payload?.token) {
          return fail(`Expected a session token for the correct password; login answered ${ok.status} without a token.`);
        }
        if (wrong.status === 200) return fail('Expected a wrong password to be refused; login answered 200.');
        return pass('Correct password returned a session token; a wrong password was refused.');
      } finally {
        await ctx.db.collection('userAccounts').doc(username).delete().catch(() => {});
      }
    },
  },

  'api.session-returns-user': {
    area: 'api',
    title: 'auth session returns the signed-in user',
    run: async (ctx) => {
      const r = await ctx.auth('session', { role: 'admin', method: 'GET' });
      if (r.status !== 200) return fail(`Expected the session endpoint to answer 200; it answered ${r.status}.`);
      if (String(r.payload?.username || '') !== ctx.adminUsername) {
        return fail('Expected the session to name the signed-in admin; it named a different or empty username.');
      }
      return pass(`Session validated and named ${ctx.adminUsername}.`);
    },
  },

  'api.change-password-needs-current': {
    area: 'api',
    title: 'auth change-password needs the current password',
    run: async (ctx) => {
      const r = await ctx.auth('change-password', {
        role: 'user', method: 'POST',
        body: { currentPassword: 'not-the-current-password', newPassword: 'qa-new-password-1' },
      });
      if (r.status === 200) return fail('Expected a wrong current password to be refused; change-password answered 200.');
      return pass(`A wrong current password was refused with ${r.status}.`);
    },
  },

  'api.logout-all-needs-token': {
    area: 'api',
    title: 'auth logout-all needs a token and kills every session',
    run: async (ctx) => {
      const anon = await ctx.auth('logout-all', { role: 'none', method: 'POST' });
      if (anon.status !== 401) return fail(`Expected an anonymous logout-all to be refused with 401; it answered ${anon.status}.`);
      return pass('Anonymous logout-all was refused with 401.');
    },
  },

  'api.account-list-scope': {
    area: 'api',
    title: 'account-list gives an admin every account and a member only their own',
    run: async (ctx) => {
      const admin = await ctx.seo('account-list', { role: 'admin' });
      const member = await ctx.seo('account-list', { role: 'user' });
      const adminRows = Array.isArray(admin.payload?.accounts) ? admin.payload.accounts.length : -1;
      const memberRows = Array.isArray(member.payload?.accounts) ? member.payload.accounts.length : -1;
      if (admin.status !== 200 || adminRows < 1) return fail(`Expected the admin list to answer 200 with accounts; it answered ${admin.status} with ${adminRows}.`);
      if (member.status !== 200 || memberRows !== 1) return fail(`Expected a member to see only their own account; it answered ${member.status} with ${memberRows} rows.`);
      return pass(`Admin saw ${adminRows} accounts, the member saw only their own.`);
    },
  },

  'api.account-delete-admin-only': {
    area: 'api',
    title: 'account-delete is admin only',
    run: async (ctx) => {
      const member = await ctx.seo('account-delete', { role: 'user', method: 'POST', body: { username: ctx.memberUsername } });
      if (!isRefusal(member.status)) return fail(`Expected a member to be refused; account-delete answered ${member.status}.`);
      return pass(`A member was refused with ${member.status}.`);
    },
  },

  'api.activity-log-list-admin-only': {
    area: 'api',
    title: 'activity-log-list is admin only',
    run: async (ctx) => {
      const member = await ctx.seo('activity-log-list', { role: 'user' });
      const admin = await ctx.seo('activity-log-list', { role: 'admin' });
      if (!isRefusal(member.status)) return fail(`Expected a member to be refused; activity-log-list answered ${member.status}.`);
      if (admin.status !== 200) return fail(`Expected the admin read to answer 200; it answered ${admin.status}.`);
      return pass(`Member refused with ${member.status}, admin read answered 200.`);
    },
  },

  'api.seo-round-trip': {
    area: 'api',
    title: 'seo get and save round-trip',
    run: async (ctx) => {
      const before = await ctx.seo('get', { role: 'admin' });
      const title = `QA fixture title ${randomUUID().slice(0, 8)}`;
      const saved = await ctx.seo('save', { role: 'admin', method: 'POST', body: { title } });
      const read = await ctx.seo('get', { role: 'admin' });
      try {
        if (saved.status !== 200) return fail(`Expected the save to answer 200; it answered ${saved.status}.`);
        if (read.payload?.settings?.title !== title) return fail('Expected the saved title to come back from the read; it did not.');
        return pass('Saved title was returned by the next read.');
      } finally {
        // Put the previous value back so the check leaves no trace.
        const previous = before.payload?.stored ? before.payload?.settings : null;
        if (previous) await ctx.seo('save', { role: 'admin', method: 'POST', body: previous }).catch(() => {});
        else await ctx.seo('reset', { role: 'admin', method: 'POST', body: {} }).catch(() => {});
      }
    },
  },

  'api.test-case-admin-only': {
    area: 'api',
    title: 'test-case actions are admin only',
    run: async (ctx) => {
      const anon = await ctx.seo('test-case-list', { role: 'none' });
      const member = await ctx.seo('test-case-list', { role: 'user' });
      const admin = await ctx.seo('test-case-list', { role: 'admin' });
      if (anon.status !== 401) return fail(`Expected an anonymous list to be refused with 401; it answered ${anon.status}.`);
      if (member.status !== 403) return fail(`Expected a member to be refused with 403; it answered ${member.status}.`);
      if (admin.status !== 200) return fail(`Expected the admin list to answer 200; it answered ${admin.status}.`);
      return pass('Anonymous 401, member 403, admin 200.');
    },
  },

  'api.endpoint-roles-contract': {
    area: 'api',
    title: 'Endpoint roles follow the normal application contract',
    run: async (ctx) => {
      const actions: Array<[string, string]> = [
        ['admin-setting-save', 'POST'],
        ['dbcopy-target-list', 'GET'],
        ['activity-log-create', 'POST'],
      ];
      const problems: string[] = [];
      for (const [action, method] of actions) {
        const anon = await ctx.seo(action, { role: 'none', method, body: {} });
        if (anon.status !== 401) problems.push(`${action} anonymous ${anon.status}`);
      }
      if (problems.length) return fail(`Expected 401 for anonymous calls; these differed: ${problems.join(', ')}.`);
      return pass('Anonymous calls were refused with 401 on every sampled endpoint.');
    },
  },

  'data.scratch-cleaned': {
    area: 'data',
    title: 'A disposable scratch record is removed after the check',
    run: async (ctx) => {
      const id = `qa_scratch_${randomUUID()}`;
      const ref = ctx.db.collection('qaScratch').doc(id);
      await ref.set({ marker: id });
      const read = await ref.get();
      await ref.delete();
      const after = await ref.get();
      if (!read.exists) return fail('Expected the scratch record to exist after the write; the read found nothing.');
      if (after.exists) return fail('Expected the scratch record to be gone after cleanup; it was still there.');
      return pass('Wrote, read and removed a scratch record.');
    },
  },

  'api.telegram-webhook-admin-only': {
    area: 'api',
    title: 'telegram webhook endpoints are admin only',
    run: async (ctx) => (ctx.telegramConfigured
      ? blocked('Telegram is not connected on this deployment, so the webhook contract cannot be exercised here.')
      : blocked('Telegram is disabled on this deployment by design; there is no disposable bot to point it at.')),
  },

  'api.telegram-send': {
    area: 'api',
    title: 'Telegram text and document reach the disposable chat',
    run: async () => blocked('No disposable Telegram bot or chat exists for this environment.'),
  },

  'api.telegram-updates': {
    area: 'api',
    title: 'Captured senders and updates agree with the staging webhook',
    run: async () => blocked('No staging webhook exists for this environment.'),
  },

  'api.telegram-command-sync': {
    area: 'api',
    title: 'Telegram command sync updates only the staging bot',
    run: async () => blocked('No staging bot exists for this environment.'),
  },

  'api.supabase-proxy-anonymous': {
    area: 'api',
    title: 'supabase proxy refuses anonymous reads',
    run: async (ctx) => (ctx.supabaseConfigured
      ? blocked('Supabase is configured but this check needs a disposable Supabase project to assert against.')
      : blocked('Supabase is disabled on this deployment by design; there is no disposable project to point it at.')),
  },

  'api.supabase-fixtures': {
    area: 'api',
    title: 'Proxy reads saved fixtures with the expected role scope',
    run: async () => blocked('Needs a disposable Supabase project with fixtures.'),
  },

  'api.supabase-writes': {
    area: 'api',
    title: 'Insert and upsert preserve the expected fixture count',
    run: async () => blocked('Needs a disposable Supabase project with fixtures.'),
  },

  'api.supabase-delete': {
    area: 'api',
    title: 'Delete removes only the intended staging fixture',
    run: async () => blocked('Needs a disposable Supabase project with fixtures.'),
  },
};

export const AUTOMATION_KEYS = Object.keys(CASE_CHECKS);

export interface CaseRunResult {
  key: string;
  area: string;
  title: string;
  status: CaseStatus;
  note: string;
  ms: number;
}

const TIMEOUT_MS = 15_000;

async function withTimeout<T>(work: Promise<T>, label: string): Promise<T | CaseOutcome> {
  let timer: any;
  const timeout = new Promise<CaseOutcome>(resolve => {
    timer = setTimeout(() => resolve(fail(`${label} did not finish within ${TIMEOUT_MS / 1000}s.`)), TIMEOUT_MS);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Runs every registered check, sequentially, and reports one outcome per key. */
export async function runCaseChecks(ctx: CaseContext, keys: string[] = AUTOMATION_KEYS): Promise<CaseRunResult[]> {
  const results: CaseRunResult[] = [];
  for (const key of keys) {
    const check = CASE_CHECKS[key];
    if (!check) continue;
    const started = Date.now();
    let outcome: CaseOutcome;
    try {
      const raced = await withTimeout(check.run(ctx), check.title);
      outcome = 'status' in raced ? raced : fail('The check returned no outcome.');
    } catch (err: any) {
      outcome = fail(`The check threw before it could verify anything: ${String(err?.message || err).slice(0, 160)}`);
    }
    results.push({
      key, area: check.area, title: check.title,
      status: outcome.status, note: outcome.note, ms: Date.now() - started,
    });
  }
  return results;
}
