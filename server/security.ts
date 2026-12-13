/**
 * Shared security helpers. Used by BOTH the Express server (server.ts) and the
 * Vercel serverless functions (api/*.ts), so behaviour is identical in both.
 *
 * Stateless by design: no in-memory sessions, no filesystem, no timers.
 * Only needs Node's built-in `crypto`.
 *
 * Required env var:
 *   SESSION_SECRET  - long random string (>= 32 chars). Used to sign session tokens.
 */
import crypto from 'crypto';

export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
export const CHALLENGE_TTL_SECONDS = 5 * 60;

export interface AuthClaims {
  /** token kind: full session or 2FA challenge */
  typ: 'session' | '2fa';
  /** account id */
  sub: string;
  /** username at the time of issue */
  u: string;
  /** 'admin' | 'user' */
  role: 'admin' | 'user';
  /** account source: which store the account was found in */
  src: 'adminAccount' | 'legacyAdmin' | 'userAccount';
  /**
   * Token version this session was issued with. A token whose version is older than
   * the account's current one is rejected, which is how a password change or
   * "log out everywhere" kills sessions that are already out there.
   */
  tv?: number;
  iat: number;
  exp: number;
}

// ---------- base64url ----------
function b64url(buf: Buffer | string): string {
  return Buffer.from(buf).toString('base64url');
}

// ---------- secret ----------
export function getSessionSecret(): string | null {
  const s = (process.env.SESSION_SECRET || '').trim();
  return s.length >= 32 ? s : null;
}

export function isAuthConfigured(): boolean {
  return getSessionSecret() !== null;
}

// ---------- tokens (HMAC-SHA256, stateless) ----------
export function signToken(
  claims: Omit<AuthClaims, 'iat' | 'exp'>,
  ttlSeconds: number = SESSION_TTL_SECONDS
): string {
  const secret = getSessionSecret();
  if (!secret) throw new Error('SESSION_SECRET is not configured');
  const now = Math.floor(Date.now() / 1000);
  const payload: AuthClaims = { ...claims, iat: now, exp: now + ttlSeconds };
  const body = b64url(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyToken(
  token: string | null | undefined,
  expectedType: 'session' | '2fa' = 'session'
): AuthClaims | null {
  const secret = getSessionSecret();
  if (!secret || !token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto.createHmac('sha256', secret).update(body).digest();
  let given: Buffer;
  try {
    given = Buffer.from(sig, 'base64url');
  } catch {
    return null;
  }
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as AuthClaims;
    if (claims.typ !== expectedType) return null;
    if (!claims.sub || !claims.u || typeof claims.exp !== 'number') return null;
    if (Math.floor(Date.now() / 1000) > claims.exp) return null;
    return claims;
  } catch {
    return null;
  }
}

/**
 * Best-effort client IP for throttling only, never for authorization.
 * Vercel and most proxies put the caller first in x-forwarded-for.
 */
export function getClientIp(req: any): string {
  const headers = req?.headers;
  let header: any = null;
  if (headers && typeof headers.get === 'function') {
    header = headers.get('x-forwarded-for');
  } else if (headers) {
    header = headers['x-forwarded-for'] ?? headers['X-Forwarded-For'];
  }
  const raw = Array.isArray(header) ? header[0] : header;
  const forwarded = String(raw || '').split(',')[0].trim();
  const direct = String(req?.ip || req?.socket?.remoteAddress || '').trim();
  return (forwarded || direct || 'unknown').slice(0, 64);
}

export function getBearerToken(req: any): string | null {
  const h = req?.headers?.authorization || req?.headers?.Authorization;
  if (typeof h !== 'string') return null;
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

// ---------- password hashing (scrypt, built into Node, no native build) ----------
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 32;
const SCRYPT_PREFIX = 'scrypt$';

function scryptAsync(password: string, salt: Buffer, N: number, r: number, p: number, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, { N, r, p, maxmem: 128 * N * r * 2 }, (err, key) => {
      if (err) reject(err);
      else resolve(key as Buffer);
    });
  });
}

/** Produces `scrypt$N$r$p$<salt b64url>$<hash b64url>` (about 100 chars). */
export async function hashPasswordScrypt(plain: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const key = await scryptAsync(plain, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P, SCRYPT_KEYLEN);
  return `${SCRYPT_PREFIX}${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

function safeEqualStr(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) {
    // still do a comparison to keep timing roughly flat
    crypto.timingSafeEqual(ab, ab);
    return false;
  }
  return crypto.timingSafeEqual(ab, bb);
}

// Legacy format written by src/utils/crypto.ts (kept accepted until the user logs in once).
const LEGACY_PREFIX = 'sha256_v1:';
const LEGACY_SALT = 'OurHome_Secret_Salt';

function legacySha256(plain: string): string {
  const hex = crypto.createHash('sha256').update(`${LEGACY_SALT}:${plain}:${LEGACY_SALT}`).digest('hex');
  return `${LEGACY_PREFIX}${hex}`;
}

export interface PasswordCheck {
  ok: boolean;
  /** true when the stored value is not scrypt and should be re-hashed in place */
  needsRehash: boolean;
}

/** Accepts scrypt (new), sha256_v1 (old client hash) and plaintext (very old). */
export async function verifyStoredPassword(input: string, stored: string | undefined | null): Promise<PasswordCheck> {
  if (!stored || typeof stored !== 'string' || typeof input !== 'string') return { ok: false, needsRehash: false };

  if (stored.startsWith(SCRYPT_PREFIX)) {
    const parts = stored.split('$');
    if (parts.length !== 6) return { ok: false, needsRehash: false };
    const N = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p) || N > 1 << 20) {
      return { ok: false, needsRehash: false };
    }
    const salt = Buffer.from(parts[4], 'base64url');
    const expected = Buffer.from(parts[5], 'base64url');
    const key = await scryptAsync(input, salt, N, r, p, expected.length);
    const ok = key.length === expected.length && crypto.timingSafeEqual(key, expected);
    return { ok, needsRehash: false };
  }

  if (stored.startsWith(LEGACY_PREFIX)) {
    return { ok: safeEqualStr(legacySha256(input), stored), needsRehash: true };
  }

  // legacy plaintext
  return { ok: safeEqualStr(input, stored), needsRehash: true };
}

// ---------- request guard (works on Express and Vercel req/res) ----------
export interface GuardResult {
  claims: AuthClaims;
}

/**
 * Returns claims if the request is allowed. Otherwise it has already written the
 * response (401/403/503) and returns null. The caller must `return` when null.
 */
export function requireAuth(req: any, res: any, opts: { admin?: boolean } = {}): AuthClaims | null {
  if (!isAuthConfigured()) {
    res.status(503).json({ success: false, error: 'Server auth is not configured.' });
    return null;
  }
  const claims = verifyToken(getBearerToken(req), 'session');
  if (!claims) {
    res.status(401).json({ success: false, error: 'Unauthorized' });
    return null;
  }
  if (opts.admin && claims.role !== 'admin') {
    // The same shape the catalogue admin routes answer: a clear reason a client can act
    // on, and no internal detail.
    res.status(403).json({ success: false, error: 'Admin access required', code: 'admin_only' });
    return null;
  }
  return claims;
}

/** True when the caller may act on `username` (same user, or admin). */
export function canActAs(claims: AuthClaims, username: string): boolean {
  if (claims.role === 'admin') return true;
  return String(username || '').trim().toLowerCase() === claims.u.trim().toLowerCase();
}

/** Generic message for clients; the real error goes to the server log. */
export function publicError(err: unknown, fallback = 'Request failed'): string {
  // eslint-disable-next-line no-console
  console.error('[server error]', err);
  return fallback;
}

export type TelegramWebhookVerdictReason =
  | 'verified'
  | 'no-secret-configured'
  | 'missing-header'
  | 'bad-header';

export interface TelegramWebhookVerdict {
  ok: boolean;
  reason: TelegramWebhookVerdictReason;
}

/**
 * Telegram signs webhook calls with the secret_token given at setWebhook time and
 * echoes it in X-Telegram-Bot-Api-Secret-Token.
 *
 * `expectedSecrets` are the values this deployment accepts (see
 * server/telegramWebhookGuard.ts). With none available there is nothing to check,
 * so the request passes and the caller decides how loud to be about it.
 */
export function verifyTelegramWebhook(req: any, expectedSecrets: string[]): TelegramWebhookVerdict {
  const candidates = (expectedSecrets || []).map((s) => String(s || '').trim()).filter(Boolean);
  if (candidates.length === 0) return { ok: true, reason: 'no-secret-configured' };

  const header = req?.headers?.['x-telegram-bot-api-secret-token'];
  const given = typeof header === 'string' ? header.trim() : '';
  if (!given) return { ok: false, reason: 'missing-header' };

  const matched = candidates.some((secret) => safeEqualStr(given, secret));
  return matched ? { ok: true, reason: 'verified' } : { ok: false, reason: 'bad-header' };
}
