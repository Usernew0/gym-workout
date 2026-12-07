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
  createBootstrapAdmin,
  readAuthData,
  writeAdminAccountFields,
  writeLegacyAdminFields,
  writeUserAccountFields,
} from './accountStore.js';
import { getFirebaseAdmin } from './firestoreAdmin.js';
import { verifyAndConsumeBackupCode, verifyTOTP } from '../src/lib/totp.js';

type Result = { status: number; json: any };
type Src = 'adminAccount' | 'legacyAdmin' | 'userAccount';

interface Found {
  src: Src;
  id: string;
  docId: string;
  username: string;
  password?: string;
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

async function persistRehash(f: Found, plain: string): Promise<void> {
  try {
    const hash = await hashPasswordScrypt(plain);
    if (f.src === 'userAccount') await writeUserAccountFields(f.docId, { password: hash });
    else if (f.src === 'legacyAdmin') await writeLegacyAdminFields({ password: hash });
    else await writeAdminAccountFields(f.id, { password: hash });
  } catch (err) {
    publicError(err); // login must still succeed if the upgrade write fails
  }
}

async function issue(f: Found): Promise<Record<string, any>> {
  const token = signToken({ typ: 'session', sub: f.id, u: f.username, role: f.role, src: f.src });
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
// The client already counts failed attempts in localStorage, which anyone can clear.
// This is the server-side floor: a sliding 15-minute window per account and per IP.
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES_PER_ACCOUNT = 10;
const LOGIN_MAX_FAILURES_PER_IP = 30;
const THROTTLE_MAX_KEYS = 5000;

/** key -> timestamps of failures inside the current window */
const loginFailures = new Map<string, number[]>();

function pruneFailures(key: string, now: number): number[] {
  const kept = (loginFailures.get(key) || []).filter((at) => now - at < LOGIN_WINDOW_MS);
  if (kept.length) loginFailures.set(key, kept);
  else loginFailures.delete(key);
  return kept;
}

function recordLoginFailure(key: string, now: number) {
  const kept = pruneFailures(key, now);
  kept.push(now);
  loginFailures.set(key, kept);
  if (loginFailures.size > THROTTLE_MAX_KEYS) {
    for (const [k, v] of loginFailures) {
      if (!v.length || now - v[v.length - 1] >= LOGIN_WINDOW_MS) loginFailures.delete(k);
      if (loginFailures.size <= THROTTLE_MAX_KEYS) break;
    }
  }
}

function clearLoginFailures(...keys: string[]) {
  keys.forEach((key) => loginFailures.delete(key));
}

function loginThrottleState(accountKey: string, ipKey: string, now: number) {
  const account = pruneFailures(accountKey, now);
  const ip = pruneFailures(ipKey, now);
  const accountBlocked = account.length >= LOGIN_MAX_FAILURES_PER_ACCOUNT;
  const ipBlocked = ip.length >= LOGIN_MAX_FAILURES_PER_IP;
  if (!accountBlocked && !ipBlocked) return null;
  const relevant = accountBlocked ? account : ip;
  const oldest = relevant[0] || now;
  return {
    scope: accountBlocked ? ('account' as const) : ('ip' as const),
    retryAfterSeconds: Math.max(1, Math.ceil((LOGIN_WINDOW_MS - (now - oldest)) / 1000)),
  };
}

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
  const throttled = loginThrottleState(accountKey, ipKey, now);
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
    let found = findByLogin(data, input);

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
        clearLoginFailures(accountKey, ipKey);
        return { status: 200, json: await issue(found) };
      }
    }

    const check = found
      ? await verifyStoredPassword(password, found.password)
      : (await verifyStoredPassword(password, 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'), { ok: false, needsRehash: false });

    if (!found || !check.ok) {
      recordLoginFailure(accountKey, now);
      recordLoginFailure(ipKey, now);
      await securityAlert(data, username, 'security_failed_login', 'Failed login password attempt.');
      return BAD_CREDS;
    }

    if (check.needsRehash) await persistRehash(found, password);

    if (found.twoFactorEnabled && found.twoFactorSecret) {
      const challenge = signToken(
        { typ: '2fa', sub: found.id, u: found.username, role: found.role, src: found.src },
        CHALLENGE_TTL_SECONDS
      );
      clearLoginFailures(accountKey, ipKey);
      return { status: 200, json: { success: true, requires2FA: true, challenge, username: found.username } };
    }

    clearLoginFailures(accountKey, ipKey);
    await securityAlert(data, found.username, 'security_login_success', 'Login succeeded.');
    const out = await issue(found);
    if (found.role === 'admin' && password === KNOWN_DEFAULT_ADMIN_PASSWORD) out.defaultPassword = true;
    return { status: 200, json: out };
  } catch (err) {
    publicError(err);
    return { status: 500, json: { success: false, error: 'Login failed. Try again.' } };
  }
}

export async function handleVerify2FA(body: any): Promise<Result> {
  if (!isAuthConfigured()) return NOT_CONFIGURED;
  const claims = verifyToken(body?.challenge, '2fa');
  const code = String(body?.code || '').trim();
  const kind = body?.kind === 'backup' ? 'backup' : 'totp';
  if (!claims || !code || code.length > 64) {
    return { status: 401, json: { success: false, error: 'Verification expired. Sign in again.' } };
  }

  try {
    const data = await readAuthData();
    const found = findBySub(data, claims.src, claims.sub);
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
        burned =
          found.src === 'userAccount'
            ? await writeUserAccountFields(found.docId, fields)
            : found.src === 'legacyAdmin'
            ? await writeLegacyAdminFields(fields)
            : await writeAdminAccountFields(found.id, fields);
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
    return { status: 200, json: await issue(found) };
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
    const found = findBySub(data, claims.src, claims.sub);
    if (!found) return { status: 401, json: { success: false, error: 'Unauthorized' } };
    const requested = body?.username ? norm(body.username) : null;
    if (requested && norm(found.username) !== requested) {
      return { status: 409, json: { success: false, error: 'Username does not match the account.' } };
    }
    return { status: 200, json: await issue(found) };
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
    const found = findByLogin(data, norm(username));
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
      await writeUserAccountFields(found.docId, {
        password: hash,
        passwordChangedAt: changedAt,
        // A member who just set their own password has no open reset request.
        passwordResetRequestedAt: null,
      });
    } else if (found.src === 'legacyAdmin') {
      await writeLegacyAdminFields({ password: hash });
    } else {
      await writeAdminAccountFields(found.id, { password: hash });
    }

    await securityAlert(data, found.username, 'security_password_changed', 'Password changed by the account holder.');
    return { status: 200, json: { success: true, message: 'Password changed.' } };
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
