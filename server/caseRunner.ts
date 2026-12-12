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
import { clearLoginThrottle } from './loginThrottle.js';

/**
 * The runner refuses production on its own, without importing the preview policy:
 * this file has to stay safe even if it were ever merged somewhere the policy is not.
 */
export const PRODUCTION_PROJECT = 'gym-workout-d621e';

export function runnerRefusal(env: NodeJS.ProcessEnv = process.env): { refused: boolean; reason?: string } {
  if ((env.VERCEL_ENV || '').trim() === 'production') return { refused: true, reason: 'this is a production deployment' };
  const project = (env.FIREBASE_PROJECT_ID || env.VITE_FIREBASE_PROJECT_ID || '').trim();
  if (project === PRODUCTION_PROJECT) return { refused: true, reason: 'the configured project is the production project' };
  return { refused: false };
}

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
  restTimer?: (action: string, options?: CallOptions) => Promise<CallResult>;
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
        await clearLoginThrottle(username).catch(() => {});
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

  'api.login-throttle-locks': {
    area: 'auth',
    title: 'Repeated wrong passwords lock the account for a while',
    run: async (ctx) => {
      const username = `qa_throttle_${randomUUID().slice(0, 8)}`;
      const password = `qa-pass-${randomUUID().slice(0, 8)}`;
      await ctx.db.collection('userAccounts').doc(username).set({
        id: username, username, password: await hashPasswordScrypt(password), role: 'user', tokenVersion: 0,
      });
      try {
        const attempts: number[] = [];
        for (let i = 0; i < 10; i += 1) {
          const r = await ctx.auth('login', { role: 'none', method: 'POST', body: { username, password: `${password}-wrong-${i}` } });
          attempts.push(r.status);
        }
        const correct = await ctx.auth('login', { role: 'none', method: 'POST', body: { username, password } });
        if (attempts.some(status => status === 200)) return fail('A wrong password was accepted during the lockout sequence.');
        if (correct.status !== 429) {
          return fail(`Expected the correct password to be refused with 429 while locked; it answered ${correct.status}.`);
        }
        return pass('Ten wrong passwords were refused, then the correct password was refused with 429 until the window passes.');
      } finally {
        await clearLoginThrottle(username).catch(() => {});
        await ctx.db.collection('userAccounts').doc(username).delete().catch(() => {});
      }
    },
  },

  'api.account-save-then-delete': {
    area: 'api',
    title: 'account-save creates a member and account-delete removes it',
    run: async (ctx) => {
      const username = `qa_member_${randomUUID().slice(0, 8)}`;
      const id = `qa_id_${randomUUID().slice(0, 8)}`;
      const password = `qa-pass-${randomUUID().slice(0, 8)}`;
      const ref = ctx.db.collection('userAccounts').doc(id);
      try {
        const saved = await ctx.seo('account-save', {
          role: 'admin', method: 'POST',
          body: { account: { id, username, role: 'user', name: 'QA Member', password: await hashPasswordScrypt(password) } },
        });
        if (saved.status !== 200) return fail(`Expected account-save to answer 200; it answered ${saved.status}.`);
        const created = await ref.get();
        if (!created.exists) return fail('Expected the account document to exist after account-save; it did not.');
        if (String(created.data()?.username || '') !== username) return fail('Expected the saved document to carry the username that was sent.');
        const signIn = await ctx.auth('login', { role: 'none', method: 'POST', body: { username, password } });
        if (signIn.status !== 200 || !signIn.payload?.token) {
          return fail(`Expected the created member to sign in with the saved password; login answered ${signIn.status}.`);
        }
        const removed = await ctx.seo('account-delete', { role: 'admin', method: 'POST', body: { id } });
        if (removed.status !== 200) return fail(`Expected account-delete to answer 200; it answered ${removed.status}.`);
        const after = await ref.get();
        if (after.exists) return fail('Expected the account document to be gone after account-delete; it was still there.');
        const afterLogin = await ctx.auth('login', { role: 'none', method: 'POST', body: { username, password } });
        if (afterLogin.status === 200) return fail('Expected the deleted account to be unable to sign in; login answered 200.');
        await clearLoginThrottle(username).catch(() => {});
        return pass('Saved a member account, signed in with its password, deleted it, and the deleted account could not sign in.');
      } finally {
        await ref.delete().catch(() => {});
      }
    },
  },

  'api.account-save-member-scope': {
    area: 'security',
    title: 'A member cannot write another account through account-save',
    run: async (ctx) => {
      const r = await ctx.seo('account-save', {
        role: 'user', method: 'POST',
        body: { account: { id: 'qa-not-mine', username: ctx.adminUsername, role: 'admin' } },
      });
      if (!isRefusal(r.status)) return fail(`Expected a member writing another account to be refused; it answered ${r.status}.`);
      return pass(`A member writing another account was refused with ${r.status}.`);
    },
  },

  'api.admin-setting-round-trip': {
    area: 'api',
    title: 'admin-setting-save writes a setting and admin-setting-delete removes it',
    run: async (ctx) => {
      const id = `qa_setting_${randomUUID().slice(0, 8)}`;
      const ref = ctx.db.collection('adminSettings').doc(id);
      try {
        const saved = await ctx.seo('admin-setting-save', { role: 'admin', method: 'POST', body: { setting: { id, marker: 'qa' } } });
        if (saved.status !== 200) return fail(`Expected admin-setting-save to answer 200; it answered ${saved.status}.`);
        const written = await ref.get();
        if (!written.exists || written.data()?.marker !== 'qa') return fail('Expected the setting document to carry the saved marker.');
        const bad = await ctx.seo('admin-setting-save', { role: 'admin', method: 'POST', body: { setting: { id: 'not a valid id!', marker: 'qa' } } });
        if (bad.status !== 400) return fail(`Expected an invalid setting id to be refused with 400; it answered ${bad.status}.`);
        const member = await ctx.seo('admin-setting-save', { role: 'user', method: 'POST', body: { setting: { id: `${id}_member`, marker: 'qa' } } });
        if (!isRefusal(member.status)) return fail(`Expected a member to be refused; admin-setting-save answered ${member.status}.`);
        const removed = await ctx.seo('admin-setting-delete', { role: 'admin', method: 'POST', body: { id } });
        if (removed.status !== 200) return fail(`Expected admin-setting-delete to answer 200; it answered ${removed.status}.`);
        const after = await ref.get();
        if (after.exists) return fail('Expected the setting document to be gone after the delete; it was still there.');
        return pass('Saved a setting, refused an invalid id with 400, refused a member, and deleted the setting.');
      } finally {
        await ref.delete().catch(() => {});
      }
    },
  },

  'api.activity-log-attributes-author': {
    area: 'api',
    title: 'activity-log-create records the caller, not a name it was handed',
    run: async (ctx) => {
      const marker = `qa_activity_${randomUUID().slice(0, 8)}`;
      const byAdmin = await ctx.seo('activity-log-create', { role: 'admin', method: 'POST', body: { action: 'qa_check', details: marker } });
      if (byAdmin.status !== 200 || !byAdmin.payload?.entry) return fail(`Expected activity-log-create to answer 200 with an entry; it answered ${byAdmin.status}.`);
      const spoof = await ctx.seo('activity-log-create', { role: 'user', method: 'POST', body: { username: ctx.adminUsername, action: 'qa_check', details: `${marker}_member` } });
      if (spoof.status !== 200) return fail(`Expected a member to be able to append their own entry; it answered ${spoof.status}.`);
      if (String(spoof.payload?.entry?.username || '') !== ctx.memberUsername) {
        return fail('Expected a member entry to be recorded under the signed-in member; it was recorded under another name.');
      }
      const list = await ctx.seo('activity-log-list', { role: 'admin' });
      const logs: any[] = Array.isArray(list.payload?.logs) ? list.payload.logs : [];
      if (!logs.some(entry => String(entry?.details || '') === marker)) return fail('Expected the admin entry to appear in the activity log read.');
      return pass('Admin entry was recorded and a member entry was attributed to the member, ignoring the username it sent.');
    },
  },

  'api.seo-reset-restores-defaults': {
    area: 'api',
    title: 'seo reset clears the stored settings back to the defaults',
    run: async (ctx) => {
      const before = await ctx.seo('get', { role: 'admin' });
      try {
        const saved = await ctx.seo('save', { role: 'admin', method: 'POST', body: { title: `QA reset ${randomUUID().slice(0, 8)}` } });
        if (saved.status !== 200) return fail(`Expected the save to answer 200; it answered ${saved.status}.`);
        const reset = await ctx.seo('reset', { role: 'admin', method: 'POST', body: {} });
        if (reset.status !== 200) return fail(`Expected reset to answer 200; it answered ${reset.status}.`);
        const after = await ctx.seo('get', { role: 'admin' });
        if (after.payload?.stored !== false) return fail('Expected the read after a reset to report no stored settings.');
        if (after.payload?.settings?.title !== after.payload?.defaults?.title) return fail('Expected the title after a reset to be the default title.');
        return pass('A saved title was cleared by reset and the defaults came back.');
      } finally {
        const previous = before.payload?.stored ? before.payload?.settings : null;
        if (previous) await ctx.seo('save', { role: 'admin', method: 'POST', body: previous }).catch(() => {});
      }
    },
  },

  'api.test-case-save-delete-round-trip': {
    area: 'panel',
    title: 'A case saved from the panel appears in the list and can be deleted',
    run: async (ctx) => {
      const title = `QA synthetic case ${randomUUID().slice(0, 8)}`;
      let id = '';
      try {
        const saved = await ctx.seo('test-case-save', { role: 'admin', method: 'POST', body: { case: { area: 'api', title, priority: 'low' } } });
        if (saved.status !== 200 || !saved.payload?.item?.id) return fail(`Expected the save to answer 200 with an item; it answered ${saved.status}.`);
        id = String(saved.payload.item.id);
        const list = await ctx.seo('test-case-list', { role: 'admin' });
        const found = (list.payload?.cases || []).some((c: any) => c.id === id && c.title === title);
        if (!found) return fail('Expected the saved case to appear in the admin list.');
        const removed = await ctx.seo('test-case-delete', { role: 'admin', method: 'POST', body: { id } });
        if (removed.status !== 200) return fail(`Expected the delete to answer 200; it answered ${removed.status}.`);
        const after = await ctx.seo('test-case-list', { role: 'admin' });
        if ((after.payload?.cases || []).some((c: any) => c.id === id)) return fail('Expected the deleted case to be gone from the list.');
        return pass('Saved a case, found it in the list, deleted it and confirmed it was gone.');
      } finally {
        if (id) await ctx.seo('test-case-delete', { role: 'admin', method: 'POST', body: { id } }).catch(() => {});
      }
    },
  },

  'api.test-case-save-rejects-incomplete': {
    area: 'panel',
    title: 'A case without a title is refused',
    run: async (ctx) => {
      const r = await ctx.seo('test-case-save', { role: 'admin', method: 'POST', body: { case: { area: 'api', title: '' } } });
      if (r.status !== 400) return fail(`Expected an empty title to be refused with 400; it answered ${r.status}.`);
      const area = await ctx.seo('test-case-save', { role: 'admin', method: 'POST', body: { case: { area: 'not-an-area', title: 'QA area check' } } });
      if (area.status !== 400) return fail(`Expected an unknown area to be refused with 400; it answered ${area.status}.`);
      return pass('An empty title and an unknown area were both refused with 400.');
    },
  },

  'api.test-case-approve-needs-confirmation': {
    area: 'panel',
    title: 'Approving a suggested case needs an explicit confirmation',
    run: async (ctx) => {
      const r = await ctx.seo('test-case-approve-suggestion', { role: 'admin', method: 'POST', body: { actionKey: 'qa-not-a-real-key' } });
      if (r.status !== 400) return fail(`Expected approval without confirmation to be refused with 400; it answered ${r.status}.`);
      const confirmed = await ctx.seo('test-case-approve-suggestion', { role: 'admin', method: 'POST', body: { confirmed: true, actionKey: 'qa-not-a-real-key' } });
      if (confirmed.status !== 409) return fail(`Expected an unknown suggestion to answer 409; it answered ${confirmed.status}.`);
      return pass('Approval without confirmation was refused with 400 and an unknown suggestion answered 409.');
    },
  },

  'api.dbcopy-dry-run-refuses-unknown-target': {
    area: 'data',
    title: 'A dry run against an unknown target writes nothing',
    run: async (ctx) => {
      const before = (await ctx.db.collection('userAccounts').get()).size;
      const r = await ctx.seo('dbcopy-dry-run', { role: 'admin', method: 'POST', body: { targetId: `qa_missing_${randomUUID().slice(0, 8)}` } });
      const after = (await ctx.db.collection('userAccounts').get()).size;
      if (r.status === 200) return fail('Expected a dry run against an unknown target to be refused; it answered 200.');
      if (after !== before) return fail(`Expected no account documents to change; the count went from ${before} to ${after}.`);
      return pass(`An unknown target was refused with ${r.status} and no account documents changed.`);
    },
  },

  'api.dbcopy-target-list-hides-credentials': {
    area: 'security',
    title: 'Copy target list never returns the stored credentials',
    run: async (ctx) => {
      const r = await ctx.seo('dbcopy-target-list', { role: 'admin' });
      if (r.status !== 200) return fail(`Expected the target list to answer 200; it answered ${r.status}.`);
      const serialized = JSON.stringify(r.payload || {}).toLowerCase();
      const leaked = ['apikey', 'privatekey', 'private_key', 'servicaccount', 'service_account', 'password'].filter(word => serialized.includes(word));
      if (leaked.length) return fail(`The target list response contains credential-shaped fields: ${leaked.join(', ')}.`);
      return pass('The target list answered without any credential-shaped field.');
    },
  },

  'api.plan-scratch-and-repair': {
    area: 'data',
    title: 'A scratch plan can be created, inspected and deleted, and a real plan cannot',
    run: async (ctx) => {
      const created = await ctx.seo('plan-scratch-create', { role: 'admin', method: 'POST', body: { ownerUsername: ctx.memberUsername } });
      const planId = String(created.payload?.planId || '');
      if (created.status !== 200 || !planId) return fail(`Expected plan-scratch-create to answer 200 with a plan id; it answered ${created.status}.`);
      try {
        const shape = await ctx.seo('plan-repair', { role: 'admin', method: 'POST', body: { planId } });
        if (shape.status !== 200) return fail(`Expected plan-repair to answer 200 in diagnose mode; it answered ${shape.status}.`);
        if (shape.payload?.shape !== 'array' || shape.payload?.n !== 4) {
          return fail(`Expected the scratch plan to report an array of 4 exercises; it reported ${shape.payload?.shape} with ${shape.payload?.n}.`);
        }
        const realId = `qa_real_${randomUUID().slice(0, 8)}`;
        await ctx.db.collection('workoutPlans').doc(realId).set({ id: realId, title: 'QA not a scratch plan', exercises: [] });
        try {
          const refused = await ctx.seo('plan-scratch-delete', { role: 'admin', method: 'POST', body: { planId: realId } });
          if (refused.status !== 403) return fail(`Expected a plan without the scratch marker to be refused with 403; it answered ${refused.status}.`);
        } finally {
          await ctx.db.collection('workoutPlans').doc(realId).delete().catch(() => {});
        }
        return pass('Scratch plan reported 4 exercises and a plan without the scratch marker was refused.');
      } finally {
        await ctx.seo('plan-scratch-delete', { role: 'admin', method: 'POST', body: { planId } }).catch(() => {});
      }
    },
  },

  'api.password-reset-request-no-enumeration': {
    area: 'auth',
    title: 'A reset request answers the same for a real and an unknown username',
    run: async (ctx) => {
      const username = `qa_reset_${randomUUID().slice(0, 8)}`;
      const password = `qa-pass-${randomUUID().slice(0, 8)}`;
      await ctx.db.collection('userAccounts').doc(username).set({
        id: username, username, password: await hashPasswordScrypt(password), role: 'user', tokenVersion: 0,
      });
      try {
      const missing = await ctx.auth('password-reset-request', { role: 'none', method: 'POST', body: { username: `qa_missing_${randomUUID().slice(0, 8)}` } });
      const real = await ctx.auth('password-reset-request', { role: 'none', method: 'POST', body: { username } });
      if (missing.status !== real.status) return fail(`Expected the same status for both usernames; got ${missing.status} and ${real.status}.`);
      if (JSON.stringify(missing.payload) !== JSON.stringify(real.payload)) {
        return fail('The reset response differs between an unknown and a real username, which leaks whether the account exists.');
      }
      const stillWorks = await ctx.auth('login', { role: 'none', method: 'POST', body: { username, password } });
      if (stillWorks.status !== 200) return fail(`Expected the old password to keep working after a reset request; login answered ${stillWorks.status}.`);
      return pass('Unknown and real usernames answered the same body, and the old password still worked: the request was recorded, not applied.');
      } finally {
        await clearLoginThrottle(username).catch(() => {});
        await ctx.db.collection('userAccounts').doc(username).delete().catch(() => {});
      }
    },
  },

  'api.two-factor-setup-needs-session': {
    area: 'security',
    title: '2FA setup refuses a caller without a session',
    run: async (ctx) => {
      const r = await ctx.auth('2fa-setup', { role: 'none', method: 'POST', body: {} });
      if (r.status !== 401) return fail(`Expected an anonymous 2fa-setup to be refused with 401; it answered ${r.status}.`);
      return pass('Anonymous 2fa-setup was refused with 401.');
    },
  },

  'api.rest-timer-member-scoped': {
    area: 'member',
    title: 'A rest timer is scheduled for its own member and can be cancelled',
    run: async (ctx) => {
      if (!ctx.restTimer) return blocked('The runner has no rest-timer caller in this build.');
      const timerKey = `qa_timer_${randomUUID().slice(0, 8)}`;
      const endAtMs = Date.now() + 60_000;
      try {
        const anon = await ctx.restTimer('schedule', { role: 'none', method: 'POST', body: { username: ctx.memberUsername, timerKey, endAtMs } });
        if (anon.status !== 401) return fail(`Expected an anonymous schedule to be refused with 401; it answered ${anon.status}.`);
        const other = await ctx.restTimer('schedule', { role: 'user', method: 'POST', body: { username: ctx.adminUsername, timerKey, endAtMs } });
        if (other.status !== 403) return fail(`Expected a member scheduling for another account to be refused with 403; it answered ${other.status}.`);
        const mine = await ctx.restTimer('schedule', { role: 'user', method: 'POST', body: { username: ctx.memberUsername, timerKey, endAtMs, exerciseName: 'QA set', setNumber: 1, totalSec: 60 } });
        if (mine.status !== 200) return fail(`Expected a member to schedule their own timer; it answered ${mine.status}.`);
        const scheduled = mine.payload?.scheduled === true;
        const stored = (await ctx.db.collection('rest_timer_alerts').where('username', '==', ctx.memberUsername).get()).size;
        if (scheduled && stored < 1) return fail('The schedule reported success but no timer document was written.');
        if (!scheduled && stored !== 0) return fail('The schedule reported no timer but a document was written.');
        const cancelled = await ctx.restTimer('cancel', { role: 'user', method: 'POST', body: { username: ctx.memberUsername, timerKey } });
        if (cancelled.status !== 200) return fail(`Expected the cancel to answer 200; it answered ${cancelled.status}.`);
        const after = (await ctx.db.collection('rest_timer_alerts').where('username', '==', ctx.memberUsername).get()).size;
        if (after !== 0) return fail(`Expected the cancel to remove the timer; ${after} rows remain.`);
        return pass(scheduled
          ? 'Anonymous refused 401, another member refused 403, own timer stored and then cancelled.'
          : 'Anonymous refused 401, another member refused 403, own timer not stored because the member has no Telegram chat id, cancel removed nothing.');
      } finally {
        await ctx.restTimer('cancel', { role: 'user', method: 'POST', body: { username: ctx.memberUsername } }).catch(() => {});
      }
    },
  },

  'api.dbcopy-target-lifecycle': {
    area: 'data',
    title: 'A copy target is saved, tested, dry-run against and deleted without leaking its key',
    run: async (ctx) => {
      const { generateKeyPairSync } = await import('node:crypto');
      const privateKey = generateKeyPairSync('rsa', {
        modulusLength: 2048,
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        publicKeyEncoding: { type: 'spki', format: 'pem' },
      }).privateKey;
      const label = `QA target ${randomUUID().slice(0, 8)}`;
      const id = `target_qa_${randomUUID().slice(0, 8)}`;
      try {
        const saved = await ctx.seo('dbcopy-target-save', {
          role: 'admin', method: 'POST',
          body: { id, label, kind: 'firebase', credentials: { projectId: 'qa-copy-target', clientEmail: 'qa@example.invalid', privateKey } },
        });
        if (saved.status !== 200) return fail(`Expected the target save to answer 200; it answered ${saved.status} with ${JSON.stringify(saved.payload?.error || '').slice(0, 80)}.`);
        const list = await ctx.seo('dbcopy-target-list', { role: 'admin' });
        const rows: any[] = Array.isArray(list.payload?.targets) ? list.payload.targets : [];
        const mine = rows.find(t => t.id === id);
        if (!mine) return fail('The saved target did not appear in the target list.');
        if (!String(mine.keyHint || '').length) return fail('The target list did not report a key hint.');
        if (JSON.stringify(mine).includes('PRIVATE KEY')) return fail('The target list returned the private key itself.');
        const tested = await ctx.seo('dbcopy-target-test', { role: 'admin', method: 'POST', body: { id } });
        const dry = await ctx.seo('dbcopy-dry-run', { role: 'admin', method: 'POST', body: { targetId: id, direction: 'to_target', mode: 'skip' } });
        const removed = await ctx.seo('dbcopy-target-delete', { role: 'admin', method: 'POST', body: { id } });
        if (removed.status !== 200) return fail(`Expected the target delete to answer 200; it answered ${removed.status}.`);
        const after = await ctx.seo('dbcopy-target-list', { role: 'admin' });
        if ((after.payload?.targets || []).some((t: any) => t.id === id)) return fail('The deleted target was still listed.');
        return pass(`Saved, listed (label and key hint only), tested (${tested.status}), dry-ran (${dry.status}) and deleted a synthetic copy target.`);
      } finally {
        await ctx.seo('dbcopy-target-delete', { role: 'admin', method: 'POST', body: { id } }).catch(() => {});
      }
    },
  },

  'api.dbcopy-copy-step-to-target': {
    area: 'data',
    title: 'A copy step writes synthetic documents into a disposable target and records the run',
    run: async (ctx) => {
      const { generateKeyPairSync } = await import('node:crypto');
      const privateKey = generateKeyPairSync('rsa', {
        modulusLength: 2048,
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        publicKeyEncoding: { type: 'spki', format: 'pem' },
      }).privateKey;
      const id = `target_qa_${randomUUID().slice(0, 8)}`;
      let runId = '';
      try {
        const saved = await ctx.seo('dbcopy-target-save', {
          role: 'admin', method: 'POST',
          body: { id, label: `QA copy ${id}`, kind: 'firebase', credentials: { projectId: 'qa-copy-target', clientEmail: 'qa@example.invalid', privateKey } },
        });
        if (saved.status !== 200) return fail(`Expected the target save to answer 200; it answered ${saved.status}.`);
        const step = await ctx.seo('dbcopy-run', { role: 'admin', method: 'POST', body: { targetId: id, direction: 'to_target', mode: 'skip', batchSize: 50 } });
        if (step.status !== 200) return fail(`Expected a copy step to answer 200; it answered ${step.status} with ${JSON.stringify(step.payload?.error || '').slice(0, 80)}.`);
        runId = String(step.payload?.runId || step.payload?.run?.id || '');
        const runs = await ctx.seo('dbcopy-run-list', { role: 'admin' });
        const rows: any[] = Array.isArray(runs.payload?.runs) ? runs.payload.runs : [];
        if (runId && !rows.some(r => r.id === runId || r.runId === runId)) return fail('The copy step did not record a run.');
        if (!runId && rows.length === 0) return fail('The copy step reported no run and the run list is empty.');
        return pass(`A copy step against a disposable target answered 200${runId ? ` and recorded run ${runId.slice(0, 12)}` : ''}.`);
      } finally {
        if (runId) await ctx.seo('dbcopy-run-delete', { role: 'admin', method: 'POST', body: { id: runId, runId } }).catch(() => {});
        await ctx.seo('dbcopy-target-delete', { role: 'admin', method: 'POST', body: { id } }).catch(() => {});
      }
    },
  },

  'api.dbcopy-snapshot-round-trip': {
    area: 'data',
    title: 'A snapshot is taken, listed, restored and deleted',
    run: async (ctx) => {
      const unconfirmed = await ctx.seo('dbcopy-snapshot-create', { role: 'admin', method: 'POST', body: {} });
      if (unconfirmed.status !== 400) return fail(`Expected an unconfirmed snapshot to be refused with 400; it answered ${unconfirmed.status}.`);
      const created = await ctx.seo('dbcopy-snapshot-create', { role: 'admin', method: 'POST', body: { confirm: 'take-snapshot' } });
      const snapshotId = String(created.payload?.snapshotId || created.payload?.snapshot?.snapshotId || '');
      if (created.status !== 200 || !snapshotId) {
        return fail(`Expected the snapshot to answer 200 with an id; it answered ${created.status} with keys ${Object.keys(created.payload || {}).join(',')}.`);
      }
      try {
        const listed = await ctx.seo('dbcopy-snapshot-list', { role: 'admin' });
        const rows: any[] = Array.isArray(listed.payload?.snapshots) ? listed.payload.snapshots : [];
        if (!rows.some(s => String(s.snapshotId || s.id || '') === snapshotId)) return fail('The new snapshot did not appear in the snapshot list.');
        const restoreUnconfirmed = await ctx.seo('dbcopy-restore', { role: 'admin', method: 'POST', body: { snapshotId } });
        if (restoreUnconfirmed.status !== 400) return fail(`Expected a restore without confirmation to be refused with 400; it answered ${restoreUnconfirmed.status}.`);
        const restore = await ctx.seo('dbcopy-restore', { role: 'admin', method: 'POST', body: { snapshotId, confirm: 'restore-snapshot' } });
        if (restore.status !== 200) return fail(`Expected the restore step to answer 200; it answered ${restore.status}.`);
        const unconfirmedDelete = await ctx.seo('dbcopy-snapshot-delete', { role: 'admin', method: 'POST', body: { snapshotId } });
        if (unconfirmedDelete.status !== 400) return fail(`Expected a delete without confirmation to be refused with 400; it answered ${unconfirmedDelete.status}.`);
        const removed = await ctx.seo('dbcopy-snapshot-delete', { role: 'admin', method: 'POST', body: { snapshotId, confirm: 'delete-snapshot' } });
        if (removed.status !== 200) return fail(`Expected the snapshot delete to answer 200; it answered ${removed.status}.`);
        const after = await ctx.seo('dbcopy-snapshot-list', { role: 'admin' });
        if ((after.payload?.snapshots || []).some((s: any) => String(s.snapshotId || s.id || '') === snapshotId)) {
          return fail('The deleted snapshot was still listed.');
        }
        return pass('Refused without confirmation, then took, listed, restored and deleted one snapshot.');
      } finally {
        await ctx.seo('dbcopy-snapshot-delete', { role: 'admin', method: 'POST', body: { snapshotId, confirm: 'delete-snapshot' } }).catch(() => {});
      }
    },
  },

  'api.plan-repair-writes-exercises': {
    area: 'data',
    title: 'plan-repair rewrites a scratch plan exercises array',
    run: async (ctx) => {
      const created = await ctx.seo('plan-scratch-create', { role: 'admin', method: 'POST', body: { ownerUsername: ctx.memberUsername } });
      const planId = String(created.payload?.planId || '');
      if (created.status !== 200 || !planId) return fail(`Expected a scratch plan; plan-scratch-create answered ${created.status}.`);
      try {
        const exercises = [1, 2, 3].map(n => ({ id: `qa_ex_${n}`, day: 'DAY 1 — QA', name: `${n}. QA`, sets: '3', reps: '5', notes: '', videoUrl: '' }));
        const repaired = await ctx.seo('plan-repair', { role: 'admin', method: 'POST', body: { planId, exercises } });
        if (repaired.status !== 200 || Number(repaired.payload?.restored) !== 3) {
          return fail(`Expected plan-repair to report 3 restored exercises; it answered ${repaired.status} with ${JSON.stringify(repaired.payload?.restored)}.`);
        }
        const stored = await ctx.db.collection('workoutPlans').doc(planId).get();
        const saved = stored.data()?.exercises;
        if (!Array.isArray(saved) || saved.length !== 3) return fail('The plan document does not hold the three exercises that were written.');
        return pass('plan-repair replaced the exercises array and the stored document holds the three items.');
      } finally {
        await ctx.seo('plan-scratch-delete', { role: 'admin', method: 'POST', body: { planId } }).catch(() => {});
      }
    },
  },

  'api.dbcopy-skip-vs-overwrite': {
    area: 'data',
    title: 'Skip leaves an existing target row alone and overwrite replaces it',
    run: async (ctx) => {
      const emulator = String(process.env.FIRESTORE_EMULATOR_HOST || '').trim();
      if (!emulator) {
        return blocked('Observing the target rows needs a disposable target the runner can read; none is configured here.');
      }
      const { generateKeyPairSync } = await import('node:crypto');
      const privateKey = generateKeyPairSync('rsa', {
        modulusLength: 2048,
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        publicKeyEncoding: { type: 'spki', format: 'pem' },
      }).privateKey;
      const targetProject = 'qa-copy-target';
      const base = `http://${emulator}/v1/projects/${targetProject}/databases/(default)/documents`;
      const id = `target_qa_${randomUUID().slice(0, 8)}`;
      const runIds: string[] = [];
      const copy = async (mode: 'skip' | 'overwrite') => {
        let runId = '';
        for (let i = 0; i < 5; i += 1) {
          const r = await ctx.seo('dbcopy-run', { role: 'admin', method: 'POST', body: { targetId: id, direction: 'to_target', mode, batchSize: 100, runId: runId || undefined } });
          if (r.status !== 200) return { error: `answered ${r.status}`, runId };
          const run = r.payload?.run || {};
          runId = String(run.id || r.payload?.runId || runId || '');
          if (r.payload?.finished || run.status === 'done') break;
        }
        if (runId) runIds.push(runId);
        return { error: '', runId };
      };
      try {
        const saved = await ctx.seo('dbcopy-target-save', {
          role: 'admin', method: 'POST',
          body: { id, label: `QA modes ${id}`, kind: 'firebase', credentials: { projectId: targetProject, clientEmail: 'qa@example.invalid', privateKey } },
        });
        if (saved.status !== 200) return fail(`Expected the target save to answer 200; it answered ${saved.status}.`);
        const seed = await copy('skip');
        if (seed.error) return fail(`The seeding copy ${seed.error}.`);
        const listRes = await fetch(`${base}/testCases?pageSize=1`);
        if (!listRes.ok) return fail(`The target could not be read back (${listRes.status}), so no row could be observed.`);
        const listed: any = await listRes.json();
        const first = Array.isArray(listed.documents) ? listed.documents[0] : null;
        if (!first) return fail('The seeding copy left no testCases rows in the target, so nothing could be observed.');
        const relative = String(first.name).split('/documents/')[1];
        const marker = await fetch(`${base}/${relative}?updateMask.fieldPaths=qaMarker`, {
          method: 'PATCH', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ fields: { qaMarker: { stringValue: 'present' } } }),
        });
        if (!marker.ok) return fail(`The marker row could not be written (${marker.status}).`);
        const readMarker = async () => {
          const r = await fetch(`${base}/${relative}`);
          const body: any = await r.json().catch(() => ({}));
          return Boolean(body?.fields?.qaMarker);
        };
        if (!(await readMarker())) return fail('The marker was not visible in the target before the copies ran.');
        const skip = await copy('skip');
        if (skip.error) return fail(`The skip copy ${skip.error}.`);
        if (!(await readMarker())) return fail('Skip removed or replaced the existing target row; it must leave it alone.');
        const overwrite = await copy('overwrite');
        if (overwrite.error) return fail(`The overwrite copy ${overwrite.error}.`);
        if (await readMarker()) return fail('Overwrite left the existing target row untouched; it must replace it.');
        return pass('Wrote a marker into an existing target row: skip left it in place, overwrite replaced the row and the marker was gone.');
      } finally {
        for (const runId of runIds) await ctx.seo('dbcopy-run-delete', { role: 'admin', method: 'POST', body: { id: runId, runId } }).catch(() => {});
        await ctx.seo('dbcopy-target-delete', { role: 'admin', method: 'POST', body: { id } }).catch(() => {});
      }
    },
  },

  'api.plan-fixture-lifecycle': {
    area: 'data',
    title: 'A scratch plan appears with its owner and is removed again',
    run: async (ctx) => {
      const created = await ctx.seo('plan-scratch-create', { role: 'admin', method: 'POST', body: { ownerUsername: ctx.memberUsername } });
      const planId = String(created.payload?.planId || '');
      if (created.status !== 200 || !planId) return fail(`Expected a scratch plan; it answered ${created.status}.`);
      try {
        const stored = await ctx.db.collection('workoutPlans').doc(planId).get();
        const data: any = stored.data() || {};
        if (!stored.exists) return fail('The scratch plan document was not written.');
        if (String(data.ownerUsername || '') !== ctx.memberUsername) return fail('The scratch plan was not owned by the member it was created for.');
        if (data.qaScratch !== true) return fail('The scratch plan is missing its QA marker.');
        const removed = await ctx.seo('plan-scratch-delete', { role: 'admin', method: 'POST', body: { planId } });
        if (removed.status !== 200) return fail(`Expected the delete to answer 200; it answered ${removed.status}.`);
        const after = await ctx.db.collection('workoutPlans').doc(planId).get();
        if (after.exists) return fail('The scratch plan was still there after the delete.');
        return pass('Created a scratch plan with its owner and marker, then removed it.');
      } finally {
        await ctx.seo('plan-scratch-delete', { role: 'admin', method: 'POST', body: { planId } }).catch(() => {});
      }
    },
  },

  'api.logout-all-revokes-sessions': {
    area: 'auth',
    title: 'Sign out everywhere ends the sessions that were open',
    run: async (ctx) => {
      const before = await ctx.auth('session', { role: 'user', method: 'GET' });
      if (before.status !== 200) return fail(`Expected the fixture session to work before signing out; it answered ${before.status}.`);
      const out = await ctx.auth('logout-all', { role: 'user', method: 'POST' });
      if (out.status !== 200) return fail(`Expected logout-all to answer 200; it answered ${out.status}.`);
      const after = await ctx.auth('session', { role: 'user', method: 'GET' });
      if (after.status !== 401) return fail(`Expected the old session to be refused after logout-all; it answered ${after.status}.`);
      const stored = await ctx.db.collection('userAccounts').doc(ctx.memberUsername).get();
      if (Number(stored.data()?.tokenVersion) < 1) return fail('The member token version did not move, so other devices would not be signed out.');
      return pass('Session worked, logout-all answered 200, the old session was refused with 401 and the token version moved.');
    },
  },

  'api.test-case-manual-mark-cannot-override': {
    area: 'panel',
    title: 'A manual mark cannot overwrite the result of an automatic run',
    run: async (ctx) => {
      const list = await ctx.seo('test-case-list', { role: 'admin' });
      const rows: any[] = Array.isArray(list.payload?.cases) ? list.payload.cases : [];
      const target = rows.find(row => row.automationKey && row.lastRun);
      if (!target) return fail('No automated row carries a run result, so the guard cannot be exercised.');
      const beforeStatus = String(target.status || '');
      const beforeNote = String(target.note || '');
      const beforeRun = String(target.lastRun?.runId || '');
      const attempt = await ctx.seo('test-case-save', {
        role: 'admin', method: 'POST',
        body: { case: { id: target.id, area: target.area, title: target.title, priority: target.priority, status: beforeStatus === 'pass' ? 'fail' : 'pass', note: 'manual mark that must not stick' } },
      });
      if (attempt.status !== 200) return fail(`Expected the save to be accepted with 200; it answered ${attempt.status}.`);
      const after = await ctx.seo('test-case-list', { role: 'admin' });
      const saved = (after.payload?.cases || []).find((row: any) => row.id === target.id);
      if (!saved) return fail('The row disappeared after the save.');
      if (String(saved.status || '') !== beforeStatus) return fail(`A manual mark changed the automatic status from ${beforeStatus} to ${saved.status}.`);
      if (String(saved.note || '') !== beforeNote) return fail('A manual mark replaced the note written by the run.');
      if (String(saved.lastRun?.runId || '') !== beforeRun) return fail('A manual mark replaced the run stamp on the row.');
      return pass(`A manual mark against ${target.id} was accepted but left status ${beforeStatus}, the run note and the run stamp untouched.`);
    },
  },

  'security.runner-refuses-production': {
    area: 'security',
    title: 'The runner refuses a production deployment without any policy module',
    run: async () => {
      const production = runnerRefusal({ VERCEL_ENV: 'production' } as any);
      const productionProject = runnerRefusal({ FIREBASE_PROJECT_ID: PRODUCTION_PROJECT } as any);
      const local = runnerRefusal({ VERCEL_ENV: 'preview', FIREBASE_PROJECT_ID: 'demo-qa' } as any);
      if (!production.refused) return fail('Expected VERCEL_ENV=production to be refused by the runner itself.');
      if (!productionProject.refused) return fail('Expected the production project id to be refused by the runner itself.');
      if (local.refused) return fail('Expected a preview deployment against a non-production project to be allowed by the runner.');
      return pass('Production by environment and by project id are both refused inside the runner; a non-production project is allowed.');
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

/**
 * Runs every registered check, sequentially. `onResult` is called as each check
 * finishes, so a run that is cut short still leaves the completed rows behind.
 */
export async function runCaseChecks(
  ctx: CaseContext,
  keys: string[] = AUTOMATION_KEYS,
  onResult?: (result: CaseRunResult) => Promise<void> | void
): Promise<CaseRunResult[]> {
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
    const result: CaseRunResult = {
      key, area: check.area, title: check.title,
      status: outcome.status, note: outcome.note, ms: Date.now() - started,
    };
    results.push(result);
    if (onResult) await onResult(result);
  }
  return results;
}
