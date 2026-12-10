/**
 * Session liveness check that goes with the stateless token.
 *
 * `requireAuth` in security.ts only proves the HMAC is valid. This adds the durable
 * half: the token's version must still match the account's, and the account must
 * still exist. Routes that touch member data or the admin panel use this instead, so
 * a password change or "log out everywhere" takes effect on the next request rather
 * than when the 7-day token happens to expire.
 */
import { AuthClaims, requireAuth } from './security.js';
import { readAccountSecurity } from './accountStore.js';

/** False when the account is gone, disabled, or has moved past this token's version. */
export async function isSessionLive(claims: AuthClaims): Promise<boolean> {
  const state = await readAccountSecurity(claims.src, claims.sub);
  // No database (local dev without the service account): the HMAC is all we have.
  if (!state) return true;
  if (!state.exists || state.disabled) return false;
  return (Number(claims.tv) || 0) >= state.tokenVersion;
}

/**
 * requireAuth plus the version check. Writes the response itself and returns null
 * when the caller must stop.
 */
export async function requireLiveAuth(
  req: any,
  res: any,
  opts: { admin?: boolean } = {}
): Promise<AuthClaims | null> {
  const claims = requireAuth(req, res, opts);
  if (!claims) return null;
  if (await isSessionLive(claims)) return claims;
  res.status(401).json({ success: false, error: 'Your session has ended. Sign in again.' });
  return null;
}
