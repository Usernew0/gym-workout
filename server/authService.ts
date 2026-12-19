/**
 * Login, 2FA and session logic shared by Express (server.ts) and Vercel (api/auth/*.ts).
 * Every function returns { status, json } so both runtimes answer identically.
 */
import crypto from 'crypto';
import {
  CHALLENGE_TTL_SECONDS,
  hashPasswordScrypt,
  isAuthConfigured,
  publicError,
  signToken,
  verifyStoredPassword,
  verifyToken,
} from './security.js';
import {
  AuthData,
  bumpAccountTokenVersion,
  createBootstrapAdmin,
  deleteUserAccountFields,
  readAccountSecurity,
  readAuthData,
  writeAdminAccountFields,
  writeLegacyAdminFields,
  writeUserAccountFields,
} from './accountStore.js';
import { getFirebaseAdmin } from './firestoreAdmin.js';
import { verifyAndConsumeBackupCode, verifyTOTP } from '../src/lib/totp.js';
import {
  claimFailureAlert,
  claimFailureLog,
  clearLoginFailures,
  getThrottleState,
  recordLoginFailure,
} from './loginThrottle.js';
import { loadUserSecret, saveUserSecret } from './secretStore.js';
import { writeActivityLog } from './activityLog.js';

type Result = { status: number; json: any };
type Src = 'adminAccount' | 'legacyAdmin' | 'userAccount';

interface Found {
  src: Src;
  id: string;
  docId: string;
  username: string;
  password?: string;
  /** The hash on the account document, kept so a stale user_secrets copy can be repaired. */
  legacyPassword?: string;
  /** The hash held in user_secrets, when that table has one for this account. */
  secretHash?: string;
  role: 'admin' | 'user';
  twoFactorEnabled: boolean;
  twoFactorSecret?: string;
  backupCodes: string[];
}

const BOOTSTRAP_ADMIN_USERNAME = 'admin';
// Only used to warn the owner that the old default is still live. Not a credential grant.
const KNOWN_DEFAULT_ADMIN_PASSWORD = 'admin123123';

const norm = (s: unknown) => String(s || '').trim().toLowerCase();

function fromAdminAccount(a: any): Found {
  return {
    src: 'adminAccount', id: String(a.id), docId: String(a.id), username: String(a.username),
    password: a.password, role: 'admin',
    twoFactorEnabled: !!a.twoFactorEnabled, twoFactorSecret: a.twoFactorSecret,
    backupCodes: Array.isArray(a.twoFactorBackupCodes) ? a.twoFactorBackupCodes : [],
  };
}
function fromLegacy(l: any): Found {
  return {
    src: 'legacyAdmin', id: 'credentials', docId: 'credentials', username: String(l.username),
    password: l.password, role: 'admin',
    twoFactorEnabled: !!l.twoFactorEnabled, twoFactorSecret: l.twoFactorSecret,
    backupCodes: Array.isArray(l.twoFactorBackupCodes) ? l.twoFactorBackupCodes : [],
  };
}
function fromUser(u: any): Found {
  return {
    src: 'userAccount', id: String(u.id), docId: String(u.__docId || u.id), username: String(u.username),
    password: u.password, role: 'user', // admin rights come only from adminAccounts/credentials, same as the admin screen
    twoFactorEnabled: !!u.twoFactorEnabled, twoFactorSecret: u.twoFactorSecret,
    backupCodes: Array.isArray(u.twoFactorBackupCodes) ? u.twoFactorBackupCodes : [],
  };
}

function findByLogin(data: AuthData, input: string): Found | null {
  const a = data.adminAccounts.find((x) => norm(x?.username) === input);
  if (a) return fromAdminAccount(a);
  if (data.legacy?.username && norm(data.legacy.username) === input) return fromLegacy(data.legacy);
  const u = data.users.find(
    (x) => norm(x?.username) === input || norm(x?.id) === input || norm(x?.id) === `user_${input}`
  );
  return u ? fromUser(u) : null;
}

function findBySub(data: AuthData, src: Src, sub: string): Found | null {
  if (src === 'adminAccount') {
    const a = data.adminAccounts.find((x) => String(x?.id) === sub);
    return a ? fromAdminAccount(a) : null;
  }
  if (src === 'legacyAdmin') return data.legacy?.username ? fromLegacy(data.legacy) : null;
  const u = data.users.find((x) => String(x?.id) === sub || String(x?.__docId) === sub);
  return u ? fromUser(u) : null;
}

/**
 * The password hash and 2FA material live in `user_secrets` (service-role only) once
 * that table exists. Until the owner runs the migration the same values are still on
 * the account document, so this falls back to them and login keeps working.
 */
async function withStoredSecret(f: Found): Promise<Found> {
  const secret = await loadUserSecret(f.id || f.docId, f.username).catch(() => null);
  if (!secret) return f;
  return {
    ...f,
    legacyPassword: f.password,
    secretHash: secret.passwordHash || '',
    password: secret.passwordHash || f.password,
    // Fail safe: if either copy says two-factor is on, it stays on. A stale copy must
    // never be able to drop someone's second factor.
    twoFactorEnabled: secret.twoFactorEnabled || f.twoFactorEnabled,
    twoFactorSecret: secret.twoFactorSecret || f.twoFactorSecret,
    backupCodes: secret.backupCodes.length ? secret.backupCodes : f.backupCodes,
  };
}

async function findWithSecret(data: AuthData, input: string): Promise<Found | null> {
  const found = findByLogin(data, input);
  return found ? withStoredSecret(found) : null;
}

async function findSubWithSecret(data: AuthData, src: Src, sub: string): Promise<Found | null> {
  const found = findBySub(data, src, sub);
  return found ? withStoredSecret(found) : null;
}

/** The account's current token version, or 0 when it cannot be read. */
async function currentTokenVersion(f: Found): Promise<number> {
  const security = await readAccountSecurity(f.src, f.id);
  return security?.tokenVersion ?? 0;
}

async function persistRehash(f: Found, plain: string): Promise<void> {
  try {
    const hash = await hashPasswordScrypt(plain);
    if (f.src === 'userAccount') {
      const stored = await saveUserSecret(f.id, f.username, { passwordHash: hash });
      if (!stored) await writeUserAccountFields(f.docId, { password: hash });
    } else if (f.src === 'legacyAdmin') await writeLegacyAdminFields({ password: hash });
    else await writeAdminAccountFields(f.id, { password: hash });
  } catch (err) {
    publicError(err); // login must still succeed if the upgrade write fails
  }
}

async function issue(f: Found, tokenVersion?: number): Promise<Record<string, any>> {
  const token = signToken({
    typ: 'session',
    sub: f.id,
    u: f.username,
    role: f.role,
    src: f.src,
    tv: Number(tokenVersion) || 0,
  });
  const out: Record<string, any> = { success: true, token, username: f.username, role: f.role, id: f.id, accountDocId: f.docId };
  try {
    const admin = await getFirebaseAdmin();
    if (admin) {
      out.firebaseToken = await admin.auth.createCustomToken(`${f.src}:${f.id}`.slice(0, 128), {
        u: f.username,
        role: f.role,
      });
    }
  } catch (err) {
    publicError(err);
  }
  return out;
}

/**
 * The audit entry for a completed sign-in. One place, so a password sign-in and a
 * two-factor sign-in record the same fields and the same address, and so the address a
 * successful sign-in came from can be traced afterwards the way a failure already can.
 */
export async function logSignIn(username: string, ip: string, twoFactor = false): Promise<void> {
  await writeActivityLog({
    username,
    action: 'login',
    details: `Signed in successfully${twoFactor ? ' (2FA)' : ''}. IP: ${ip || 'unknown'}`,
  });
}

/** Security alerts used to be sent from the browser before login. They are sent here now. */
async function securityAlert(data: AuthData | null, username: string, action: string, details: string) {
  try {
    const cfg = data?.telegramConfig as any;
    if (!cfg?.enabled || !String(cfg.botToken || '').trim() || cfg.notifySecurity === false) return;
    const target = norm(username);
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const text =
      `🛡️ <b>Gym Workout — Security Alert</b> ⚠️\n\nUser Target: <b>${esc(username)}</b>\n` +
      `Action: <code>${esc(action)}</code>\nDetails: ${esc(details)}\nTime: <i>${new Date().toISOString()}</i>`;
    const chats = new Set<string>();
    for (const u of cfg.authorizedUsers || []) {
      if (!u?.isActive || !u?.confirmed || !String(u.chatId || '').trim()) continue;
      const app = norm(u.appUsername);
      const tg = norm(u.telegramUsername);
      if (app === target || tg === target || tg === `@${target}`) chats.add(String(u.chatId).trim());
    }
    await Promise.all(
      [...chats].map((chat) =>
        fetch(`https://api.telegram.org/bot${String(cfg.botToken).trim()}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true }),
        }).catch(() => null)
      )
    );
  } catch {
    // alerts are best effort
  }
}

// ---------- login throttle ----------
// The counters live in Firestore (server/loginThrottle.ts) so they survive a cold
// start and are shared by every serverless instance. The policy is unchanged: a
// sliding 15-minute window per account and per IP.
const NOT_CONFIGURED: Result = {
  status: 503,
  json: { success: false, error: 'Server auth is not configured (SESSION_SECRET missing).' },
};
const BAD_CREDS: Result = { status: 401, json: { success: false, error: 'Incorrect username or password.' } };

export async function handleLogin(body: any, context: { ip?: string } = {}): Promise<Result> {
  if (!isAuthConfigured()) return NOT_CONFIGURED;
  const username = String(body?.username || '').trim();
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!username || !password || username.length > 128 || password.length > 256) {
    return { status: 400, json: { success: false, error: 'Username and password are required.' } };
  }
  const input = norm(username);

  const now = Date.now();
  const ip = String(context.ip || 'unknown').slice(0, 64);
  const accountKey = `acct:${input}`;
  const ipKey = `ip:${ip}`;
  const throttled = await getThrottleState(accountKey, ipKey, now);
  if (throttled) {
    return {
      status: 429,
      json: {
        success: false,
        error: `Too many failed sign-in attempts. Try again in ${throttled.retryAfterSeconds} seconds.`,
        retryAfterSeconds: throttled.retryAfterSeconds,
        throttledBy: throttled.scope,
      },
    };
  }

  try {
    const data = await readAuthData();
    let found = await findWithSecret(data, input);

    // First-run bootstrap: only when NO admin exists anywhere and the owner set the env var.
    const bootstrapPw = process.env.ADMIN_BOOTSTRAP_PASSWORD || '';
    const noAdmins = data.adminAccounts.length === 0 && !data.legacy?.username;
    if (!found && noAdmins && bootstrapPw.length >= 8 && input === BOOTSTRAP_ADMIN_USERNAME) {
      const a = Buffer.from(password);
      const b = Buffer.from(bootstrapPw);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        const hash = await hashPasswordScrypt(password);
        const account = {
          id: 'admin_primary', username: BOOTSTRAP_ADMIN_USERNAME, password: hash,
          role: 'Super Admin', createdAt: new Date().toISOString(),
          notes: 'Created from ADMIN_BOOTSTRAP_PASSWORD on first login.',
        };
        await createBootstrapAdmin(account);
        found = fromAdminAccount(account);
        await clearLoginFailures(accountKey, ipKey, now);
        return { status: 200, json: await issue(found, 0) };
      }
    }

    let check = found
      ? await verifyStoredPassword(password, found.password)
      : (await verifyStoredPassword(password, 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'), { ok: false, needsRehash: false });

    // The secrets table can hold an older hash than the account document (the copy
    // made when it was created is only as fresh as the mirror it read). Accept the
    // legacy hash when it matches and rewrite the secrets row, so an account whose two
    // copies disagree can still sign in, and the next login uses the repaired one.
    let repairedSecret = false;
    if (found && !check.ok && found.legacyPassword && found.legacyPassword !== found.password) {
      const legacy = await verifyStoredPassword(password, found.legacyPassword);
      if (legacy.ok) {
        check = legacy;
        repairedSecret = true;
      }
    }

    if (!found || !check.ok) {
      await recordLoginFailure(accountKey, ipKey, now);
      // One bot alert per account per 15 minutes, so a password-spray cannot be
      // turned into a notification flood against the account holder.
      if (await claimFailureAlert(accountKey, now)) {
        await securityAlert(data, username, 'security_failed_login', 'Failed login password attempt.');
      }
      // Same idea for the audit trail: one entry per account per 5 minutes.
      if (await claimFailureLog(accountKey, now)) {
        await writeActivityLog({
          username,
          action: 'security_failed_login',
          details: `Failed login password attempt. IP: ${ip}`,
        });
      }
      return BAD_CREDS;
    }

    if (repairedSecret || check.needsRehash) await persistRehash(found, password);

    // The secrets row is now verified (it matched, or it was just rewritten from the
    // account document). Drop the second copy from the member-readable document so a
    // stale hash cannot survive there. Skipped when no secrets row could be read: then
    // the document's hash is the only one that works, and deleting it locks the account.
    if (found.src === 'userAccount' && found.secretHash) {
      await deleteUserAccountFields(found.docId, ['password']).catch(() => {});
    }

    if (found.twoFactorEnabled && found.twoFactorSecret) {
      const challenge = signToken(
        { typ: '2fa', sub: found.id, u: found.username, role: found.role, src: found.src },
        CHALLENGE_TTL_SECONDS
      );
      await clearLoginFailures(accountKey, ipKey, now);
      return { status: 200, json: { success: true, requires2FA: true, challenge, username: found.username } };
    }

    await clearLoginFailures(accountKey, ipKey, now);
    await securityAlert(data, found.username, 'security_login_success', 'Login succeeded.');
    await logSignIn(found.username, ip);
    const out = await issue(found, await currentTokenVersion(found));
    if (found.role === 'admin' && password === KNOWN_DEFAULT_ADMIN_PASSWORD) out.defaultPassword = true;
    return { status: 200, json: out };
  } catch (err) {
    publicError(err);
    return { status: 500, json: { success: false, error: 'Login failed. Try again.' } };
  }
}

export async function handleVerify2FA(body: any, context: { ip?: string } = {}): Promise<Result> {
  if (!isAuthConfigured()) return NOT_CONFIGURED;
  const ip = String(context.ip || 'unknown').slice(0, 64);
  const claims = verifyToken(body?.challenge, '2fa');
  const code = String(body?.code || '').trim();
  const kind = body?.kind === 'backup' ? 'backup' : 'totp';
  if (!claims || !code || code.length > 64) {
    return { status: 401, json: { success: false, error: 'Verification expired. Sign in again.' } };
  }

  try {
    const data = await readAuthData();
    const found = await findSubWithSecret(data, claims.src, claims.sub);
    if (!found || !found.twoFactorEnabled || !found.twoFactorSecret) {
      return { status: 401, json: { success: false, error: 'Verification expired. Sign in again.' } };
    }

    if (kind === 'totp') {
      const r = await verifyTOTP(code, found.twoFactorSecret, 1);
      if (!r.valid) {
        await securityAlert(data, found.username, 'security_2fa_failed', 'Failed 2FA TOTP code attempt.');
        return { status: 401, json: { success: false, error: 'Invalid 6-digit code.' } };
      }
    } else {
      const r = verifyAndConsumeBackupCode(code, found.backupCodes);
      if (!r.valid) {
        return { status: 401, json: { success: false, error: 'Invalid recovery code.' } };
      }
      // A backup code must be burned, otherwise it can be reused. Without the admin SDK we cannot burn it.
      let burned = false;
      const fields = { twoFactorBackupCodes: r.remainingCodes };
      try {
        if (found.src === 'userAccount') {
          burned = await saveUserSecret(found.id, found.username, { backupCodes: r.remainingCodes });
        }
        if (!burned) {
          burned =
            found.src === 'userAccount'
              ? await writeUserAccountFields(found.docId, fields)
              : found.src === 'legacyAdmin'
              ? await writeLegacyAdminFields(fields)
              : await writeAdminAccountFields(found.id, fields);
        }
      } catch (err) {
        publicError(err);
      }
      if (!burned) {
        return {
          status: 503,
          json: { success: false, error: 'Recovery codes need FIREBASE_SERVICE_ACCOUNT_JSON on the server.' },
        };
      }
      await securityAlert(data, found.username, 'security_backup_code_used', 'A single-use recovery code was used.');
    }

    await securityAlert(data, found.username, 'security_2fa_success', '2FA verification succeeded.');
    // A two-factor sign-in is a completed sign-in, so it gets the same audit entry.
    await logSignIn(found.username, ip, true);
    return { status: 200, json: await issue(found, await currentTokenVersion(found)) };
  } catch (err) {
    publicError(err);
    return { status: 500, json: { success: false, error: 'Verification failed. Try again.' } };
  }
}

/** GET: validate the bearer token and refresh the Firebase token. POST {username}: re-issue after a rename. */
export async function handleSession(token: string | null, body?: any): Promise<Result> {
  if (!isAuthConfigured()) return NOT_CONFIGURED;
  const claims = verifyToken(token, 'session');
  if (!claims) return { status: 401, json: { success: false, error: 'Unauthorized' } };
  try {
    const data = await readAuthData();
    const found = await findSubWithSecret(data, claims.src, claims.sub);
    if (!found) return { status: 401, json: { success: false, error: 'Unauthorized' } };

    // A token issued before the last password change (or "log out everywhere") is dead.
    const security = await readAccountSecurity(claims.src, claims.sub);
    if (security && (!security.exists || security.disabled || (Number(claims.tv) || 0) < security.tokenVersion)) {
      return { status: 401, json: { success: false, error: 'Your session has ended. Sign in again.' } };
    }

    const requested = body?.username ? norm(body.username) : null;
    if (requested && norm(found.username) !== requested) {
      return { status: 409, json: { success: false, error: 'Username does not match the account.' } };
    }
    return { status: 200, json: await issue(found, security?.tokenVersion ?? 0) };
  } catch (err) {
    publicError(err);
    return { status: 500, json: { success: false, error: 'Session check failed.' } };
  }
}

/**
 * Used by the logged-in app when it needs to confirm the current password
 * (for example before changing it). The scrypt hash can only be checked here,
 * because the browser has no scrypt.
 */
export async function handleCheckPassword(token: string | null, body: any): Promise<Result> {
  if (!isAuthConfigured()) return NOT_CONFIGURED;
  const claims = verifyToken(token, 'session');
  if (!claims) return { status: 401, json: { success: false, error: 'Unauthorized' } };
  const username = String(body?.username || '').trim();
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!username || !password) return { status: 400, json: { success: false, error: 'Username and password are required.' } };
  if (claims.role !== 'admin' && norm(username) !== norm(claims.u)) {
    return { status: 403, json: { success: false, error: 'Forbidden' } };
  }
  try {
    const data = await readAuthData();
    const found = await findWithSecret(data, norm(username));
    if (!found) return { status: 200, json: { success: true, valid: false } };
    const check = await verifyStoredPassword(password, found.password);
    if (check.ok && check.needsRehash) await persistRehash(found, password);
    return { status: 200, json: { success: true, valid: check.ok } };
  } catch (err) {
    publicError(err);
    return { status: 500, json: { success: false, error: 'Check failed.' } };
  }
}


/**
 * Signed-in password change. The browser cannot hash or verify scrypt, so the
 * current password is checked here and the new one is hashed here.
 */
export async function handleChangePassword(token: string | null, body: any): Promise<Result> {
  if (!isAuthConfigured()) return NOT_CONFIGURED;
  const claims = verifyToken(token, 'session');
  if (!claims) return { status: 401, json: { success: false, error: 'Unauthorized' } };

  const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
  if (!currentPassword || !newPassword) {
    return { status: 400, json: { success: false, error: 'Current and new password are required.' } };
  }
  if (newPassword.length < 8 || newPassword.length > 256) {
    return { status: 400, json: { success: false, error: 'New password must be at least 8 characters.' } };
  }
  if (newPassword === currentPassword) {
    return { status: 400, json: { success: false, error: 'Choose a password different from the current one.' } };
  }

  try {
    const data = await readAuthData();
    const found = findBySub(data, claims.src, claims.sub);
    if (!found) return { status: 401, json: { success: false, error: 'Unauthorized' } };

    const check = await verifyStoredPassword(currentPassword, found.password);
    if (!check.ok) {
      return { status: 400, json: { success: false, error: 'Current password is incorrect.' } };
    }

    const hash = await hashPasswordScrypt(newPassword);
    const changedAt = new Date().toISOString();
    if (found.src === 'userAccount') {
      const stored = await saveUserSecret(found.id, found.username, { passwordHash: hash });
      await writeUserAccountFields(found.docId, {
        ...(stored ? {} : { password: hash }),
        passwordChangedAt: changedAt,
        // A member who just set their own password has no open reset request.
        passwordResetRequestedAt: null,
      });
      if (stored) {
        // The hash now lives in user_secrets. Drop the legacy copy so an old password
        // cannot come back if that row is ever lost, and so the two can never disagree.
        await deleteUserAccountFields(found.docId, ['password']).catch(() => {});
      }
    } else if (found.src === 'legacyAdmin') {
      await writeLegacyAdminFields({ password: hash });
    } else {
      await writeAdminAccountFields(found.id, { password: hash });
    }

    // Every session issued before this moment stops working; the caller gets a new one.
    const version = await bumpAccountTokenVersion(found.src, found.id);
    const fresh = await issue(found, version ?? (Number(claims.tv) || 0) + 1);

    await securityAlert(data, found.username, 'security_password_changed', 'Password changed by the account holder.');
    return { status: 200, json: { success: true, message: 'Password changed.', ...fresh } };
  } catch (err) {
    publicError(err);
    return { status: 500, json: { success: false, error: 'Could not change the password. Try again.' } };
  }
}

// Member accounts are created by the gym owner with no email on file, so a forgotten
// password cannot be mailed back. The member files a request and the owner sets a new
// password from the admin panel. One request per IP per 10 minutes is enough.
const resetRequestTimes = new Map<string, number[]>();
const RESET_REQUEST_WINDOW_MS = 10 * 60 * 1000;
const RESET_REQUEST_MAX = 3;

function resetRequestThrottled(ip: string, now: number): boolean {
  const times = (resetRequestTimes.get(ip) || []).filter((t) => now - t < RESET_REQUEST_WINDOW_MS);
  resetRequestTimes.set(ip, times);
  return times.length >= RESET_REQUEST_MAX;
}

/**
 * Public. Always answers the same way, so it cannot be used to discover which
 * usernames exist. Writes only a timestamp on the member's own account document.
 */
export async function handlePasswordResetRequest(body: any, context: { ip?: string } = {}): Promise<Result> {
  if (!isAuthConfigured()) return NOT_CONFIGURED;
  const username = String(body?.username || '').trim();
  const accepted: Result = {
    status: 200,
    json: { success: true, message: 'Request received. The gym will set a new password for you.' },
  };
  if (!username || username.length > 128) {
    return { status: 400, json: { success: false, error: 'Enter your username.' } };
  }

  const now = Date.now();
  const ip = String(context.ip || 'unknown').slice(0, 64);
  if (resetRequestThrottled(ip, now)) return accepted; // silent: do not help a spammer time the limit
  resetRequestTimes.get(ip)!.push(now);

  try {
    const data = await readAuthData();
    const found = findByLogin(data, norm(username));
    if (found && found.src === 'userAccount') {
      await writeUserAccountFields(found.docId, { passwordResetRequestedAt: new Date().toISOString() });
      await securityAlert(
        data,
        found.username,
        'security_password_reset_request',
        'Member asked for a password reset from the login screen.'
      );
    }
    return accepted;
  } catch (err) {
    publicError(err); // never leak whether the account exists
    return accepted;
  }
}

/**
 * Enables or disables two-factor authentication for the caller (or, for an admin, for
 * another member). The secret itself is never returned by any endpoint: it is written
 * to `user_secrets`, and the member's account document only keeps the on/off flag and
 * a count of unused recovery codes.
 *
 * A member proving their own secret must send a current code, so a half-finished
 * enrolment cannot lock them out. An admin enrolling a member cannot produce that
 * code (it is on the member's phone), so the code is optional for the admin path and
 * the member proves it on their next sign-in.
 */
export async function handle2FASetup(token: string | null, body: any): Promise<Result> {
  if (!isAuthConfigured()) return NOT_CONFIGURED;
  const claims = verifyToken(token, 'session');
  if (!claims) return { status: 401, json: { success: false, error: 'Unauthorized' } };

  const isAdmin = claims.role === 'admin';
  const requestedUsername = String(body?.username || '').trim();
  if (requestedUsername && !isAdmin && norm(requestedUsername) !== norm(claims.u)) {
    return { status: 403, json: { success: false, error: 'Forbidden' } };
  }

  const enable = body?.enabled !== false;
  const secret = String(body?.secret || '').trim();
  const code = String(body?.code || '').trim();
  const backupCodes = Array.isArray(body?.backupCodes)
    ? body.backupCodes.map((c: any) => String(c)).filter(Boolean).slice(0, 20)
    : [];

  try {
    const data = await readAuthData();
    const found = requestedUsername
      ? await findWithSecret(data, norm(requestedUsername))
      : await findSubWithSecret(data, claims.src, claims.sub);
    if (!found) return { status: 404, json: { success: false, error: 'Account not found.' } };
    if (found.src !== 'userAccount') {
      return { status: 400, json: { success: false, error: 'Two-factor settings for admin logins live in the admin panel.' } };
    }

    const isSelf = norm(found.username) === norm(claims.u);
    if (enable) {
      if (secret.length < 16) {
        return { status: 400, json: { success: false, error: 'A TOTP secret is required.' } };
      }
      if (isSelf) {
        if (!code) return { status: 400, json: { success: false, error: 'Enter the 6-digit code from your app.' } };
        const check = await verifyTOTP(code, secret, 1);
        if (!check.valid) {
          return { status: 400, json: { success: false, error: 'That code did not match. Check your app and try again.' } };
        }
      }
    }

    const stored = await saveUserSecret(found.id, found.username, {
      twoFactorEnabled: enable,
      twoFactorSecret: enable ? secret : '',
      backupCodes: enable ? backupCodes : [],
    });

    // The member document keeps only non-secret state, so a stolen session cannot
    // read the TOTP secret out of it.
    const accountFields: Record<string, any> = {
      twoFactorEnabled: enable,
      twoFactorCreatedAt: enable ? new Date().toISOString() : '',
      twoFactorBackupCodesRemaining: enable ? backupCodes.length : 0,
      ...(stored ? {} : { twoFactorSecret: enable ? secret : '', twoFactorBackupCodes: enable ? backupCodes : [] }),
    };
    await writeUserAccountFields(found.docId, accountFields);
    if (stored) {
      // Drop the legacy copies from the member-readable document.
      await deleteUserAccountFields(found.docId, ['twoFactorSecret', 'twoFactorBackupCodes']);
    }

    await writeActivityLog({
      username: found.username,
      action: enable ? 'security_2fa_enabled' : 'security_2fa_disabled',
      details: enable
        ? `Two-factor authentication enabled${isSelf ? '' : ` by ${claims.u}`}.`
        : `Two-factor authentication disabled${isSelf ? '' : ` by ${claims.u}`}.`,
    });

    return {
      status: 200,
      json: {
        success: true,
        enabled: enable,
        backupCodesRemaining: enable ? backupCodes.length : 0,
        // Tells the panel whether the secret is really in the protected store.
        secretStored: stored,
      },
    };
  } catch (err) {
    publicError(err);
    return { status: 500, json: { success: false, error: 'Could not update two-factor authentication.' } };
  }
}

/**
 * Signs out every session for the account, on every device, by moving the token
 * version past the one every existing token carries. The caller's own token dies too,
 * so the client clears it and shows the login screen.
 */
export async function handleLogoutAll(token: string | null): Promise<Result> {
  if (!isAuthConfigured()) return NOT_CONFIGURED;
  const claims = verifyToken(token, 'session');
  if (!claims) return { status: 401, json: { success: false, error: 'Unauthorized' } };
  try {
    const version = await bumpAccountTokenVersion(claims.src, claims.sub);
    if (version === null) {
      return { status: 503, json: { success: false, error: 'Could not end the sessions. Try again.' } };
    }
    await writeActivityLog({
      username: claims.u,
      action: 'logout_all',
      details: 'Signed out of every device.',
    });
    return { status: 200, json: { success: true, tokenVersion: version } };
  } catch (err) {
    publicError(err);
    return { status: 500, json: { success: false, error: 'Could not end the sessions. Try again.' } };
  }
}
