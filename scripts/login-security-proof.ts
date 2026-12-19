/**
 * Two things the owner approved, and the failures they are meant to prevent.
 *
 * 1. The lockout after repeated failed sign-ins is 15 minutes, and it is the value in the
 *    admin panel that decides it. The failure this guards against is the old arrangement:
 *    the panel offered a lockout field, the browser counted to it, and the server enforced
 *    its own fixed 10-in-15-minutes rule that nobody could change. So the checks run the
 *    throttle at two different stored policies and assert the numbers follow the stored
 *    document, not a constant.
 * 2. A successful sign-in records the address it came from, written the same way a failure
 *    is. The failure this guards against is a break-in that leaves no address behind,
 *    because only failures ever wrote one.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  getThrottleState,
  clearLoginFailures,
  recordLoginFailure,
  readThrottlePolicy,
  normalizeThrottlePolicy,
  setThrottlePolicyForTest,
} from '../server/loginThrottle';
import { logSignIn } from '../server/authService';
import { listActivityLogs, memoryActivityLogStore, setActivityLogStore } from '../server/activityLog';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};

const read = (relative: string) => fs.readFileSync(path.join(process.cwd(), relative), 'utf8');

async function main() {
  // ---------- the stored policy decides, not a constant ----------
  const fifteenMinutes = normalizeThrottlePolicy({ loginMaxAttempts: 5, loginLockoutSeconds: 900 });
  check('the stored 15-minute lockout becomes a 900-second window', fifteenMinutes.windowMs === 900_000, fifteenMinutes);
  check('the stored attempt count is used as-is', fifteenMinutes.maxFailuresPerAccount === 5, fifteenMinutes);

  const twoMinutes = normalizeThrottlePolicy({ loginMaxAttempts: 3, loginLockoutSeconds: 120 });
  check('a different stored lockout changes the window', twoMinutes.windowMs === 120_000, twoMinutes);
  check('a different stored attempt count changes the limit', twoMinutes.maxFailuresPerAccount === 3, twoMinutes);

  const oneMinute = normalizeThrottlePolicy({ loginMaxAttempts: 5, loginLockoutSeconds: 60 });
  check('a shorter value from the panel is honoured, not raised to 15 minutes', oneMinute.windowMs === 60_000, oneMinute);

  const fallback = normalizeThrottlePolicy(null);
  check('an unreadable settings document falls back to 15 minutes', fallback.windowMs === 900_000, fallback);
  check('an unreadable settings document falls back to 5 attempts', fallback.maxFailuresPerAccount === 5, fallback);

  const nonsense = normalizeThrottlePolicy({ loginMaxAttempts: 0, loginLockoutSeconds: -5 });
  check('nonsense values fall back instead of locking everyone out', nonsense.windowMs === 900_000 && nonsense.maxFailuresPerAccount === 5, nonsense);

  const huge = normalizeThrottlePolicy({ loginMaxAttempts: 5, loginLockoutSeconds: 99_999_999 });
  check('an absurd lockout is capped at a day', huge.windowMs === 24 * 60 * 60 * 1000, huge);

  check('one shared address cannot be locked by a few member mistakes', fallback.maxFailuresPerIp >= 30, fallback);

  const throttleSource = read('server/loginThrottle.ts');
  check(
    'the policy is read from the panel settings document',
    throttleSource.includes("collection('adminSettings')") && throttleSource.includes("doc('securityConfig')")
  );
  check('the fixed window constant is gone', !throttleSource.includes('LOGIN_WINDOW_MS'));
  check('the fixed attempt constant is gone', !throttleSource.includes('LOGIN_MAX_FAILURES_PER_ACCOUNT'));

  const authSource = read('server/authService.ts');
  check(
    'the sign-in path asks the throttle, it does not carry its own limit',
    authSource.includes('await getThrottleState(accountKey, ipKey, now)') && !authSource.includes('LOGIN_MAX_FAILURES')
  );

  // ---------- behaviour at the approved policy: 5 failures, 15 minutes ----------
  setThrottlePolicyForTest(fifteenMinutes);
  const t0 = Date.UTC(2026, 11, 19, 1, 0, 0);
  const acct = 'acct:proof-15m';
  const ip = 'ip:proof-15m';

  for (let i = 0; i < 4; i += 1) await recordLoginFailure(acct, ip, t0 + i * 1000);
  check('four failures are allowed to keep trying', (await getThrottleState(acct, ip, t0 + 5000)) === null);

  await recordLoginFailure(acct, ip, t0 + 5000);
  const blocked = await getThrottleState(acct, ip, t0 + 6000);
  check('the fifth failure locks the account', blocked !== null && blocked.scope === 'account', blocked);
  check(
    'the lockout reports close to 15 minutes',
    Boolean(blocked) && blocked!.retryAfterSeconds > 890 && blocked!.retryAfterSeconds <= 900,
    blocked
  );

  const nearlyFree = await getThrottleState(acct, ip, t0 + 900_000 - 2_000);
  check('it is still locked one moment before the window ends', nearlyFree !== null, nearlyFree);
  check('and the wait left is the small remainder', Boolean(nearlyFree) && nearlyFree!.retryAfterSeconds <= 3, nearlyFree);

  const freeAgain = await getThrottleState(acct, ip, t0 + 900_000 + 2_000);
  check('after 15 minutes the account can try again', freeAgain === null, freeAgain);

  // a successful sign-in clears the count
  const acct2 = 'acct:proof-clear';
  const ip2 = 'ip:proof-clear';
  for (let i = 0; i < 4; i += 1) await recordLoginFailure(acct2, ip2, t0 + i * 1000);
  await clearLoginFailures(acct2, ip2, t0 + 5000);
  for (let i = 0; i < 4; i += 1) await recordLoginFailure(acct2, ip2, t0 + 6000 + i * 1000);
  check('a successful sign-in resets the count, so four more are still allowed', (await getThrottleState(acct2, ip2, t0 + 12_000)) === null);

  // ---------- the same code at a different stored policy ----------
  setThrottlePolicyForTest(twoMinutes);
  const acct3 = 'acct:proof-2m';
  const ip3 = 'ip:proof-2m';
  for (let i = 0; i < 2; i += 1) await recordLoginFailure(acct3, ip3, t0 + i * 1000);
  check('under a 3-attempt policy two failures are still allowed', (await getThrottleState(acct3, ip3, t0 + 3000)) === null);
  await recordLoginFailure(acct3, ip3, t0 + 3000);
  const blockedShort = await getThrottleState(acct3, ip3, t0 + 4000);
  check('the third failure locks under the 3-attempt policy', blockedShort !== null, blockedShort);
  check(
    'the lockout is two minutes, not fifteen',
    Boolean(blockedShort) && blockedShort!.retryAfterSeconds > 110 && blockedShort!.retryAfterSeconds <= 120,
    blockedShort
  );
  check('the same three failures would not have locked under 5 attempts', (await getThrottleState(acct2, ip2, t0 + 900_000 + 3_000)) === null);
  setThrottlePolicyForTest(null);

  // ---------- the default policy when nothing is stored ----------
  const defaultPolicy = await readThrottlePolicy(Date.now());
  check('with no stored settings the throttle uses 15 minutes', defaultPolicy.windowMs === 900_000, defaultPolicy);

  // ---------- a successful sign-in records the address ----------
  setActivityLogStore(memoryActivityLogStore([]));
  await logSignIn('ebrahim', '203.0.113.9');
  const rows = await listActivityLogs(10);
  check('a successful sign-in writes exactly one audit entry', rows.length === 1, rows.length);
  const row = rows[0] || ({} as any);
  check('the entry is the login action', row.action === 'login', row.action);
  check('the entry names the account', row.username === 'ebrahim', row.username);
  check('the entry carries the address the sign-in came from', String(row.details).includes('IP: 203.0.113.9'), row.details);
  check('the entry reads like the failure entry does', /^Signed in successfully\. IP: /.test(String(row.details)), row.details);
  check('the entry has a timestamp', Boolean(row.timestamp) && !Number.isNaN(Date.parse(row.timestamp)), row.timestamp);

  setActivityLogStore(memoryActivityLogStore([]));
  await logSignIn('ebrahim', '198.51.100.7', true);
  const twoFactorRows = await listActivityLogs(10);
  check('a two-factor sign-in is logged too', twoFactorRows.length === 1, twoFactorRows.length);
  check('and it is marked as two-factor', String(twoFactorRows[0]?.details).includes('(2FA)'), twoFactorRows[0]?.details);
  check('and it carries its address', String(twoFactorRows[0]?.details).includes('IP: 198.51.100.7'), twoFactorRows[0]?.details);

  setActivityLogStore(memoryActivityLogStore([]));
  await logSignIn('ebrahim', '');
  const unknownRows = await listActivityLogs(10);
  check('a missing address is recorded as unknown, never blank', String(unknownRows[0]?.details).includes('IP: unknown'), unknownRows[0]?.details);

  check(
    'the failure entry still carries its address the old way',
    authSource.includes('`Failed login password attempt. IP: ${ip}`')
  );
  check('the password sign-in calls the shared entry', authSource.includes('await logSignIn(found.username, ip);'));
  check('the two-factor sign-in calls the shared entry', authSource.includes('await logSignIn(found.username, ip, true);'));
  check(
    'the browser no longer writes its own login row',
    !read('src/App.tsx').includes("logActivity(username, 'login'")
  );
  check(
    'the vercel function passes the address to the two-factor step',
    read('api/auth-actions.ts').includes('handleVerify2FA(req.body || {}, { ip: getClientIp(req) })')
  );
  check(
    'the dev server passes the address to the two-factor step',
    read('server.ts').includes('handleVerify2FA(req.body || {}, { ip: getClientIp(req) })')
  );

  // ---------- the panel is where the lockout is set ----------
  const panel = read('src/components/AdminPanel.tsx');
  check('the panel saves the lockout to the security settings document', panel.includes('loginLockoutSeconds: Number(secLockoutSeconds)'));
  check('the panel saves the attempt count too', panel.includes('loginMaxAttempts: Number(secMaxAttempts)'));
  check('the panel allows a 15-minute value in its own input', /min="5"\s*\n\s*max="3600"/.test(panel));
  check('the panel starts at 15 minutes when nothing is stored', panel.includes('useState(900)') && panel.includes('secDoc.loginLockoutSeconds ?? 900'));
  check('the panel shows the minutes next to the seconds', panel.includes('Math.round(secLockoutSeconds / 60)'));
  check(
    'the sign-in screen falls back to the same 15 minutes',
    read('src/components/Login.tsx').includes('secDoc?.loginLockoutSeconds ?? 900')
  );

  setActivityLogStore(null);
  setThrottlePolicyForTest(null);

  if (failures.length) {
    console.error(`login-security-proof: ${passed} passed, ${failures.length} failed`);
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log(`login-security-proof: ${passed} checks passed`);
}

main().catch((err) => {
  console.error('login-security-proof crashed:', err);
  process.exit(1);
});
