/**
 * Test cases for the gym console: a manual checklist the owner keeps in the admin
 * panel, plus a mechanical quick check.
 *
 * Cases live in Firestore (`testCases`) and are reachable only through the server,
 * with an admin token. Nothing about them is stored in the browser, so two admins
 * on two devices see the same list.
 *
 * The seed below is not invented: every case names a flow that exists in the app as
 * it shipped, and the ones marked `verified` were walked by hand in a real browser
 * during the round-1 audit (2026-12-10). Cases that were not walked are seeded as
 * untested on purpose, so the list never claims more than was checked.
 */
import { getAdminDb } from './firestoreAdmin.js';

export const TEST_CASE_COLLECTION = 'testCases';

export const AREAS = ['auth', 'member', 'progress', 'panel', 'security', 'data'] as const;
export type Area = (typeof AREAS)[number];

export const PRIORITIES = ['high', 'medium', 'low'] as const;
export const STATUSES = ['untested', 'pass', 'fail', 'blocked'] as const;
export type Status = (typeof STATUSES)[number];

export interface TestCase {
  id: string;
  area: Area;
  title: string;
  steps: string;
  expected: string;
  priority: (typeof PRIORITIES)[number];
  status: Status;
  note: string;
  updatedBy: string;
  updatedAt: string;
  createdAt: string;
  /** True when the flow was opened and seen working in a real browser, not written from memory. */
  verified?: boolean;
}

type SeedCase = Omit<TestCase, 'id' | 'status' | 'note' | 'updatedBy' | 'updatedAt' | 'createdAt'> & {
  verified?: boolean;
};

/**
 * ~50 cases across the six areas. `verified` means the flow was opened and seen
 * working in a real browser during the audit; unverified ones start as untested.
 */
const SEED: SeedCase[] = [
  // ---- login and auth ----
  { area: 'auth', title: 'Member signs in with the right password', steps: 'Open the site, type the member username and password, press sign in.', expected: 'The dashboard loads with the member plan.', priority: 'high', verified: true },
  { area: 'auth', title: 'Wrong password shows an Arabic message with the attempts left', steps: 'Sign in with a wrong password in Arabic.', expected: 'A message saying the username or password is wrong, with the remaining attempts, in Arabic.', priority: 'high', verified: true },
  { area: 'auth', title: 'Repeated wrong passwords are throttled', steps: 'Fail the password several times in a row.', expected: 'After the limit the server answers 429 and the panel says to try again later, not a blank error.', priority: 'high', verified: true },
  { area: 'auth', title: 'The wrong-password bot alert is coalesced', steps: 'Fail the same account twice within 15 minutes.', expected: 'One Telegram alert, not one per attempt.', priority: 'medium' },
  { area: 'auth', title: 'Session survives a reload', steps: 'Sign in, reload the page.', expected: 'The app opens on the dashboard without asking again.', priority: 'high', verified: true },
  { area: 'auth', title: 'Session ends when the token version moves', steps: 'Sign in on one device, change the password from another, reload the first.', expected: 'The first device is signed out with the session-ended message.', priority: 'high' },
  { area: 'auth', title: 'Sign out returns to the login screen', steps: 'Press sign out.', expected: 'The login screen appears and the stored token is cleared.', priority: 'high', verified: true },
  { area: 'auth', title: 'Sign out everywhere kills every device', steps: 'Call the logout-all action, then reload another signed-in device.', expected: 'Every device is signed out.', priority: 'medium' },
  { area: 'auth', title: 'Forgot-password request reaches the admin', steps: 'Press forgot password, submit the username.', expected: 'The request is recorded and the panel shows it for that member.', priority: 'medium' },
  { area: 'auth', title: 'Admin signs in and lands on the panel', steps: 'Sign in with the admin credentials.', expected: 'The admin console opens on the user accounts section.', priority: 'high', verified: true },

  // ---- member app ----
  { area: 'member', title: 'Dashboard shows the plan and the week', steps: 'Sign in as a member and read the home screen.', expected: 'The current plan, exercise count and week number render.', priority: 'high', verified: true },
  { area: 'member', title: 'Start workout opens the logging view', steps: 'Press start today\'s workout.', expected: 'The logging view opens with the day\'s exercises.', priority: 'high', verified: true },
  { area: 'member', title: 'Sets save and survive a reload', steps: 'Log a set, reload, open the same exercise.', expected: 'The set is still there.', priority: 'high' },
  { area: 'member', title: 'Body weight entry is stored', steps: 'Add a body weight in the body weight tab.', expected: 'The entry appears in the history and the chart.', priority: 'medium' },
  { area: 'member', title: 'Profile shows username, display name and theme', steps: 'Open the profile tab.', expected: 'The account details and the theme selector render with the saved theme selected.', priority: 'high', verified: true },
  { area: 'member', title: 'Theme change applies to this member only', steps: 'Pick another theme and reload.', expected: 'The member keeps the new theme and the admin default is unchanged.', priority: 'low' },
  { area: 'member', title: 'Language toggle switches to English and back', steps: 'Press EN, then the Arabic toggle.', expected: 'All labels switch and the direction flips to RTL again.', priority: 'medium', verified: true },
  { area: 'member', title: 'Member password change issues a new session', steps: 'Change the password from the profile.', expected: 'The new password works, the old one stops working, the page keeps working without a re-login.', priority: 'high' },
  { area: 'member', title: 'Water tracking saves', steps: 'Add glasses of water from the member view.', expected: 'The count is kept on the account and reflected after reload.', priority: 'low' },
  { area: 'member', title: 'Upload sheet rejects a wrong file', steps: 'Upload a non-spreadsheet file.', expected: 'A clear error, and no plan is written.', priority: 'low' },

  // ---- progress and sessions ----
  { area: 'progress', title: 'Progress page shows weeks and completion', steps: 'Open the progress tab.', expected: 'Weeks 1..N with per-week completion and the total percentage render.', priority: 'high', verified: true },
  { area: 'progress', title: 'Session list shows the empty state for a fresh account', steps: 'Open progress on an account with no timed sessions.', expected: 'An empty state saying no sessions yet.', priority: 'medium', verified: true },
  { area: 'progress', title: 'Finishing a workout creates a session', steps: 'Start a workout and press finish.', expected: 'A session row appears with its date and duration.', priority: 'high', verified: true },
  { area: 'progress', title: 'A session duration can be edited', steps: 'Open a session, press edit, change the minutes, save.', expected: 'The new duration is shown and survives a reload.', priority: 'high', verified: true },
  { area: 'progress', title: 'A session can be deleted', steps: 'Press delete on a session and confirm.', expected: 'The session disappears and the list returns to its empty state when it was the last one.', priority: 'high', verified: true },
  { area: 'progress', title: 'Volume and set totals match the logged work', steps: 'Compare the totals on progress with the logged sets.', expected: 'Sets and volume agree with the logs.', priority: 'medium', verified: true },
  { area: 'progress', title: 'Progress survives a reload', steps: 'Reload after logging.', expected: 'The same numbers render from the server.', priority: 'high' },

  // ---- admin panel ----
  { area: 'panel', title: 'Panel opens with every section listed', steps: 'Sign in as admin and read the section index.', expected: 'Every section is listed and reachable.', priority: 'high', verified: true },
  { area: 'panel', title: 'Phone width keeps every control reachable', steps: 'Open the panel at 390 and 348 in Arabic and English.', expected: 'The sections sheet opens and no control sits off-screen.', priority: 'high', verified: true },
  { area: 'panel', title: 'Member list loads real accounts', steps: 'Open the user accounts section.', expected: 'The accounts render with usernames and roles.', priority: 'high', verified: true },
  { area: 'panel', title: 'Creating a member account works and the member can sign in', steps: 'Create a member with a password, then sign in as them.', expected: 'The account is created and the password is accepted at login.', priority: 'high' },
  { area: 'panel', title: 'Editing a member keeps the password when it is left empty', steps: 'Edit a member without typing a password, save, then sign in as them.', expected: 'The old password still works.', priority: 'high' },
  { area: 'panel', title: 'Renaming a member cascades to the plans', steps: 'Rename a member from the panel.', expected: 'The plans follow the new username.', priority: 'medium' },
  { area: 'panel', title: 'Deleting a member removes the account', steps: 'Delete a test member and confirm.', expected: 'The account is gone from the list and cannot sign in.', priority: 'medium' },
  { area: 'panel', title: 'Admin settings save and reload', steps: 'Change a setting and reload the panel.', expected: 'The value persists.', priority: 'medium' },
  { area: 'panel', title: 'SEO settings save and appear in the served HTML', steps: 'Change the title, save, then fetch the site HTML.', expected: 'The new title is in the HTML without running JavaScript.', priority: 'medium' },
  { area: 'panel', title: 'The default member theme is applied to new members', steps: 'Change the default theme, then create a member.', expected: 'The new member starts on the default theme.', priority: 'low' },
  { area: 'panel', title: 'Activity log lists recent events', steps: 'Open the activity log section.', expected: 'Recent rows with time, user and action render.', priority: 'high', verified: true },
  { area: 'panel', title: 'A new login writes an activity row', steps: 'Sign in, then read the activity log.', expected: 'A login row for that user with a fresh timestamp.', priority: 'high', verified: true },

  // ---- security ----
  { area: 'security', title: 'No secret is returned to the browser', steps: 'Read the account list response as an admin.', expected: 'No password hash and no 2FA secret in the payload, only a legacy flag.', priority: 'high', verified: true },
  { area: 'security', title: 'The member document carries no password hash', steps: 'Read a member document after their first sign-in.', expected: 'The password field is gone once the secrets row is verified.', priority: 'high', verified: true },
  { area: 'security', title: 'Secrets live in the server-only table', steps: 'Try to read user_secrets with the browser credentials.', expected: 'Refused; only the service role reaches it.', priority: 'high' },
  { area: 'security', title: '2FA setup requires a valid code', steps: 'Open 2FA setup and enter a wrong code.', expected: 'Refused, and 2FA stays off.', priority: 'medium' },
  { area: 'security', title: 'A member cannot write another member\'s document', steps: 'Send an account-save for a different username as a member.', expected: '403.', priority: 'high' },
  { area: 'security', title: 'A member cannot forge an activity entry for someone else', steps: 'Send an activity-log-create with another username as a member.', expected: 'The row is written under the caller\'s own username only.', priority: 'medium' },
  { area: 'security', title: 'The Telegram chat comes from the caller\'s own link', steps: 'Send a Telegram message with a chat id in the body as a member.', expected: 'The body chat id is ignored; only the linked chat is used.', priority: 'high' },
  { area: 'security', title: 'An empty Telegram allowlist denies everyone', steps: 'Clear the allowlist and send.', expected: 'Refused, not sent to a default chat.', priority: 'medium' },
  { area: 'security', title: 'Usernames with SQL wildcards do not match other accounts', steps: 'Create a username containing % or _ and sign in.', expected: 'Only the exact account matches.', priority: 'medium' },

  // ---- data and copy ----
  { area: 'data', title: 'Dry run lists every table including secrets', steps: 'Run the dry run in the copy section.', expected: 'All tables are listed with counts, including user_secrets, and no secret value appears.', priority: 'high', verified: true },
  { area: 'data', title: 'A copy to a Supabase target writes the secrets table', steps: 'Run a copy to a Supabase target and check the target.', expected: 'user_secrets rows exist on the target and its members can sign in.', priority: 'high' },
  { area: 'data', title: 'A copy to a Firebase target writes the secrets collection', steps: 'Run a copy to a Firebase target.', expected: 'A user_secrets collection exists there and no client can read it.', priority: 'medium' },
  { area: 'data', title: 'A snapshot restores without touching live secrets', steps: 'Take a snapshot, restore it.', expected: 'Documents are restored and user_secrets is untouched.', priority: 'medium' },
  { area: 'data', title: 'The quick check reports every mechanical check', steps: 'Press the quick check button.', expected: 'Each check shows pass or fail with its timing.', priority: 'high' },
];

/** Seeds the collection once. Re-running never duplicates or overwrites an edit. */
export async function ensureSeeded(): Promise<number> {
  const db = await getAdminDb();
  if (!db) return 0;
  const existing = await db.collection(TEST_CASE_COLLECTION).limit(1).get();
  if (!existing.empty) return 0;
  const now = new Date().toISOString();
  const batch = db.batch();
  SEED.forEach((seed, index) => {
    const id = `tc_${String(index + 1).padStart(3, '0')}`;
    const doc = db.collection(TEST_CASE_COLLECTION).doc(id);
    batch.set(doc, {
      id,
      area: seed.area,
      title: seed.title,
      steps: seed.steps,
      expected: seed.expected,
      priority: seed.priority,
      status: 'untested',
      note: '',
      updatedBy: '',
      updatedAt: '',
      createdAt: now,
      verified: Boolean(seed.verified),
    });
  });
  await batch.commit();
  return SEED.length;
}

export interface TestCaseSummary {
  total: number;
  pass: number;
  fail: number;
  blocked: number;
  untested: number;
}

export function summarize(cases: TestCase[]): TestCaseSummary {
  const summary: TestCaseSummary = { total: cases.length, pass: 0, fail: 0, blocked: 0, untested: 0 };
  for (const item of cases) summary[item.status] = (summary[item.status] || 0) + 1;
  return summary;
}

export async function listCases(): Promise<TestCase[]> {
  const db = await getAdminDb();
  if (!db) return [];
  await ensureSeeded();
  const snap = await db.collection(TEST_CASE_COLLECTION).get();
  const rows = snap.docs.map((d: any) => ({ id: d.id, ...(d.data() || {}) })) as TestCase[];
  const order = (value: string) => {
    const index = AREAS.indexOf(value as Area);
    return index === -1 ? AREAS.length : index;
  };
  return rows.sort((a, b) => order(a.area) - order(b.area) || String(a.id).localeCompare(String(b.id)));
}

const clean = (value: unknown, max: number) => String(value ?? '').trim().slice(0, max);

export async function saveCase(input: any, actor: string): Promise<{ ok: boolean; error?: string; item?: TestCase }> {
  const db = await getAdminDb();
  if (!db) return { ok: false, error: 'Database unavailable' };
  const id = clean(input?.id, 60) || `tc_${Date.now().toString(36)}`;
  const area = clean(input?.area, 20) as Area;
  const title = clean(input?.title, 160);
  if (!AREAS.includes(area)) return { ok: false, error: 'Unknown area' };
  if (title.length < 3) return { ok: false, error: 'A title is required' };
  const priority = clean(input?.priority, 10) as TestCase['priority'];
  const status = clean(input?.status, 10) as Status;
  const doc = db.collection(TEST_CASE_COLLECTION).doc(id);
  const snap = await doc.get();
  const existing = snap.exists ? (snap.data() as any) : null;
  const now = new Date().toISOString();
  const payload: TestCase = {
    id,
    area,
    title,
    steps: clean(input?.steps, 2000),
    expected: clean(input?.expected, 2000),
    priority: PRIORITIES.includes(priority) ? priority : 'medium',
    status: STATUSES.includes(status) ? status : (existing?.status as Status) || 'untested',
    note: clean(input?.note, 1000),
    updatedBy: clean(actor, 80),
    updatedAt: now,
    createdAt: existing?.createdAt || now,
    // The seed marks which flows were walked in the app; editing a case must not wipe that.
    verified: Boolean(existing?.verified ?? input?.verified),
  };
  await doc.set(payload, { merge: false });
  return { ok: true, item: payload };
}

export async function deleteCase(id: string): Promise<boolean> {
  const db = await getAdminDb();
  if (!db) return false;
  const cleanId = clean(id, 60);
  if (!cleanId) return false;
  await db.collection(TEST_CASE_COLLECTION).doc(cleanId).delete();
  return true;
}

export interface QuickCheck {
  name: string;
  ok: boolean;
  ms: number;
  detail: string;
}

/**
 * Mechanical checks only. The write check uses a fixed scratch document in a
 * collection nothing else reads, writes and deletes it, and never touches a member
 * document, a plan or a settings record.
 */
export async function runQuickCheck(deps: {
  secretsReady: () => Promise<boolean>;
  logWrite: (entry: { username: string; action: string; details: string }) => Promise<unknown>;
  logList: (limit: number) => Promise<Array<{ action?: string; timestamp?: string }>>;
  authIssue: () => string;
  authVerify: (token: string) => boolean;
  telegramConfigured: () => Promise<boolean>;
  siteUrl: string;
}): Promise<QuickCheck[]> {
  const results: QuickCheck[] = [];
  const time = async (name: string, run: () => Promise<{ ok: boolean; detail: string }>) => {
    const started = Date.now();
    try {
      const out = await run();
      results.push({ name, ok: out.ok, ms: Date.now() - started, detail: out.detail });
    } catch (err: any) {
      results.push({ name, ok: false, ms: Date.now() - started, detail: String(err?.message || err).slice(0, 160) });
    }
  };

  await time('database_write_read', async () => {
    const db = await getAdminDb();
    if (!db) return { ok: false, detail: 'No database' };
    const ref = db.collection('qaScratch').doc('quick_check');
    const stamp = new Date().toISOString();
    await ref.set({ stamp, by: 'quick_check' }, { merge: true });
    const back = await ref.get();
    const value = back.exists ? String(back.data()?.stamp || '') : '';
    await ref.delete().catch(() => {});
    return { ok: value === stamp, detail: value === stamp ? 'wrote and read back' : 'read back a different value' };
  });

  await time('secrets_table', async () => {
    const ready = await deps.secretsReady();
    return { ok: ready, detail: ready ? 'user_secrets reachable' : 'user_secrets missing or unreachable' };
  });

  await time('activity_log', async () => {
    const stamp = `quick_check ${Date.now()}`;
    await deps.logWrite({ username: 'quick_check', action: 'quick_check', details: stamp });
    const rows = await deps.logList(5);
    const found = rows.some((r) => String(r?.action || '') === 'quick_check');
    return { ok: found, detail: found ? 'wrote and read back' : 'wrote, did not read back' };
  });

  await time('auth_session', async () => {
    const token = deps.authIssue();
    const ok = deps.authVerify(token);
    return { ok, detail: ok ? 'issued and verified' : 'verify failed' };
  });

  await time('telegram_config', async () => {
    const configured = await deps.telegramConfigured();
    return { ok: configured, detail: configured ? 'bot token and chat present' : 'not configured' };
  });

  await time('live_bundle', async () => {
    const res = await fetch(deps.siteUrl, { method: 'GET' });
    if (!res.ok) return { ok: false, detail: `site answered ${res.status}` };
    const html = await res.text();
    const match = html.match(/assets\/index-[A-Za-z0-9_-]+\.js/);
    return { ok: Boolean(match), detail: match ? match[0] : 'no bundle reference in the HTML' };
  });

  return results;
}
