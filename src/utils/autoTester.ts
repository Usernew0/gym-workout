import { authFetch } from '../lib/authClient';
import { getFirestoreAdminSettings, getFirestoreWorkoutPlans } from '../lib/firebaseService';
import { generateTOTP, generateBackupCodes } from '../lib/totp';

export type CheckStatus = 'passed' | 'warning' | 'failed';
export type CheckRow = { name: string; status: CheckStatus; message: string; ms: number };
type Outcome = Omit<CheckRow, 'name' | 'ms'>;
const passed = (message: string): Outcome => ({ status: 'passed', message });
const warning = (message: string): Outcome => ({ status: 'warning', message });
const failed = (message: string): Outcome => ({ status: 'failed', message });
const nonempty = (value: unknown) => typeof value === 'string' && value.trim().length > 0;
const serverNames = ['database_write_read', 'supabase_schema', 'activity_log', 'auth_session', 'telegram_config', 'live_bundle'];

async function serverChecks(): Promise<CheckRow[]> {
  const start = performance.now();
  const unavailable = (why: string): CheckRow[] => serverNames.map(name => ({ name, status: 'warning', message: `Expected a measured server result; ${why}.`, ms: Math.round(performance.now() - start) }));
  try {
    const res = await authFetch('/api/seo?action=test-case-quick-check', { method: 'POST', signal: AbortSignal.timeout(20000), cache: 'no-store' });
    if (!res.ok) return unavailable(`the server answered HTTP ${res.status}`);
    const data = await res.json().catch(() => null);
    if (data?.success !== true || !Array.isArray(data.checks)) return unavailable('the response did not contain a check list');
    const checks: unknown[] = data.checks;
    return serverNames.map(name => {
      const found = checks.filter((row: any) => row?.name === name);
      const row = found[0] as CheckRow | undefined;
      if (found.length === 1 && row && ['passed', 'warning', 'failed'].includes(row.status) && Number.isFinite(row.ms) && row.ms >= 0 && nonempty(row.message)) return row;
      return { name, status: 'warning', message: 'Expected one measured result for this check; the server returned a missing, duplicate, or malformed result.', ms: Math.round(performance.now() - start) };
    });
  } catch { return unavailable('the request did not finish'); }
}

export async function runAutomatedWebsiteTests() {
  const start = performance.now();
  const run = async (name: string, assertion: string, check: () => Outcome | Promise<Outcome>): Promise<CheckRow> => {
    const t = performance.now();
    let result: Outcome;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      result = await Promise.race([Promise.resolve().then(check), new Promise<Outcome>(resolve => {
        timer = setTimeout(() => resolve(warning(`Expected ${assertion}; verification did not finish in 10 seconds.`)), 10000);
      })]);
    } catch { result = failed(`Expected ${assertion}; the browser or service reported an error.`); }
    finally { clearTimeout(timer); }
    return { name, ...result, ms: Math.round(performance.now() - t) };
  };
  // Sample current layout immediately, not after network requests or report rendering.
  const tasks = [
    run('responsive_no_horizontal_overflow', 'the current page to fit the viewport', () => {
      const width = document.documentElement.clientWidth;
      const actual = document.documentElement.scrollWidth;
      const section = document.getElementById('test_cases_section');
      if (!width || !section) return warning('Expected a rendered Test Cases section and a measurable viewport; one was missing.');
      const controls = [...section.querySelectorAll('button,input,select,textarea')].map(el => el.getBoundingClientRect()).filter(rect => rect.width > 0 && rect.height > 0);
      const outside = controls.filter(rect => rect.left < -1 || rect.right > width + 1).length;
      return actual > width + 1 || outside ? failed(`Expected the page and its Test Cases controls to fit ${width}px; page width was ${actual}px, with ${outside} controls outside the viewport.`)
        : passed(`The page and ${controls.length} Test Cases controls fit this ${width}px viewport. Other widths were not checked.`);
    }),
    run('sticky_header_visibility_across_tabs', 'the admin header to stay visible at the top after scrolling', () => {
      const header = document.querySelector<HTMLElement>('[data-admin-header]');
      if (!header) return warning('Expected an admin header; no admin header was rendered.');
      const rect = header.getBoundingClientRect();
      const style = getComputedStyle(header);
      const atPoint = document.elementFromPoint(Math.min(rect.right - 1, rect.left + 10), rect.top + rect.height / 2);
      if (style.position !== 'fixed' || Math.abs(rect.top) > 1 || rect.height <= 0 || !header.contains(atPoint)) return failed(`Expected the admin header to be fixed and visible at the top; position was ${style.position}, top was ${Math.round(rect.top)}px, and the sampled point was ${header.contains(atPoint) ? 'visible' : 'not visible'}.`);
      return window.scrollY > 0 ? passed('The fixed admin header is visible at the top while the current page is scrolled.') : warning('The fixed header is visible at the top, but the page is not scrolled. Verify scrolling manually.');
    }),
    run('integrity_user_accounts', 'a valid admin account-list response', async () => {
      const res = await authFetch('/api/admin/account-list', { cache: 'no-store', signal: AbortSignal.timeout(8000) });
      if (!res.ok) return failed(`Expected an admin account-list response; the server answered HTTP ${res.status}.`);
      const data = await res.json().catch(() => null);
      if (data?.success !== true || !Array.isArray(data.accounts)) return failed('Expected an accounts array; the server did not return one.');
      if (!data.accounts.length) return warning('Expected at least one account for structure verification; the account list was empty.');
      const invalid = data.accounts.filter((row: any) => !nonempty(row?.id) || !nonempty(row?.username) || typeof row?.hasLegacyPassword !== 'boolean' || ['password', 'twoFactorSecret', 'twoFactorBackupCodes'].some(key => Object.hasOwn(row, key))).length;
      return invalid ? failed(`Expected an ID, username and legacy flag without private credential fields; ${invalid} account rows did not meet this shape.`) : passed(`Checked the structure of ${data.accounts.length} account rows; private credential fields were absent.`);
    }),
    run('integrity_workout_plans', 'saved workout plans with owners and exercises', async () => {
      const plans = await getFirestoreWorkoutPlans();
      if (!plans.length) return warning('Expected saved plans to check; the client returned no plans or could not read them.');
      const invalid = plans.filter(p => !nonempty(p?.id) || !nonempty(p?.title) || !nonempty(p?.ownerUsername) || !Array.isArray(p?.exercises)).length;
      return invalid ? failed(`Expected an ID, title, owner and exercises list; ${invalid} saved plans were missing at least one field.`) : passed(`Checked the structure of ${plans.length} saved plans. Account isolation was not tested.`);
    }),
    run('comp_admin_credentials', 'saved admin registry entries with IDs and usernames', async () => {
      const settings = await getFirestoreAdminSettings();
      const row = settings.find(s => s.id === 'adminAccounts');
      if (!row) return warning('Expected a readable saved admin registry; the browser did not return one. No fallback was assumed.');
      const accounts = row.adminAccounts;
      if (!Array.isArray(accounts) || !accounts.length) return warning('Expected at least one registry entry; the registry was empty or in an unexpected format.');
      const invalid = accounts.filter(a => !nonempty(a?.id) || !nonempty(a?.username)).length;
      return invalid ? failed(`Expected every registry entry to have an ID and username; ${invalid} were missing at least one.`) : passed(`Checked IDs and usernames for ${accounts.length} registry entries. Sign-in was not tested.`);
    }),
    run('api_file_reader', 'a browser Blob and FileReader round trip', async () => {
      const fixture = `Gym Workout QA ${crypto.randomUUID()}`;
      const value = await new Promise<string | ArrayBuffer | null>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = reader.onabort = reject;
        reader.onload = () => resolve(reader.result);
        reader.readAsText(new Blob([fixture], { type: 'text/plain' }));
      });
      return value === fixture ? passed('FileReader read back the text from a disposable Blob. File import and PDF export were not tested.') : failed('Expected FileReader to return the text written to the Blob; it returned a different value.');
    }),
    run('api_notifications', 'notification delivery confirmed by the admin', () => {
      if (!('Notification' in window)) return warning('Expected the Notifications API; this browser does not provide it.');
      return warning(`Expected to verify notification delivery; permission was ${Notification.permission} and no notification was sent. Verify delivery manually.`);
    }),
    run('sec_totp_cryptographic_engine', 'the published TOTP fixture and six distinct recovery-code strings', async () => {
      const vector = await generateTOTP('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59000, 30, 8);
      if (vector !== '94287082') return failed(`Expected the published SHA-1 TOTP fixture 94287082; got ${/^\d{8}$/.test(vector) ? vector : 'a malformed result'}.`);
      const codes = generateBackupCodes(6);
      if (new Set(codes).size !== 6 || !codes.every(c => /^[A-Z0-9]{4}-[A-Z0-9]{4}$/i.test(c))) return failed('Expected six distinct XXXX-XXXX recovery codes; the generator returned a different count, duplicate, or invalid format.');
      return passed('Matched the published TOTP fixture and produced six distinct recovery codes in the expected format. Recovery-code use was not tested.');
    }),
  ];
  const [browser, server] = await Promise.all([Promise.all(tasks), serverChecks()]);
  const results = [...server, ...browser];
  const failedCount = results.filter(r => r.status === 'failed').length;
  const warningCount = results.filter(r => r.status === 'warning').length;
  return { results, failedCount, warningCount, passedCount: results.length - failedCount - warningCount,
    overallStatus: (failedCount ? 'failed' : warningCount ? 'warning' : 'passed') as CheckStatus,
    durationMs: Math.round(performance.now() - start), timestamp: new Date() };
}
