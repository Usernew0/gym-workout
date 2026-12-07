import {
  handleChangePassword,
  handleCheckPassword,
  handleLogin,
  handlePasswordResetRequest,
  handleSession,
  handleVerify2FA,
} from '../server/authService.js';
import { getBearerToken, getClientIp } from '../server/security.js';

/**
 * All auth endpoints in one Vercel function.
 *
 * The Hobby plan allows 12 serverless functions per deployment, and this repo had
 * 14 once password reset landed, which failed the build. vercel.json rewrites
 * /api/auth/<action> here, so every client URL is unchanged and the Express server
 * keeps its own routes untouched.
 */
export default async function handler(req: any, res: any) {
  const url = new URL(String(req.url || '/'), 'http://localhost');
  const fromQuery = String(req.query?.action || url.searchParams.get('action') || '');
  const action = (fromQuery || url.pathname.split('/').filter(Boolean).pop() || '').toLowerCase();

  const methodNotAllowed = () => res.status(405).json({ success: false, error: 'Method not allowed' });
  const reply = (r: { status: number; json: any }) => res.status(r.status).json(r.json);

  switch (action) {
    case 'login': {
      if (req.method !== 'POST') return methodNotAllowed();
      return reply(await handleLogin(req.body || {}, { ip: getClientIp(req) }));
    }
    case 'verify-2fa': {
      if (req.method !== 'POST') return methodNotAllowed();
      return reply(await handleVerify2FA(req.body || {}));
    }
    case 'check-password': {
      if (req.method !== 'POST') return methodNotAllowed();
      return reply(await handleCheckPassword(getBearerToken(req), req.body || {}));
    }
    case 'change-password': {
      if (req.method !== 'POST') return methodNotAllowed();
      return reply(await handleChangePassword(getBearerToken(req), req.body || {}));
    }
    case 'password-reset-request': {
      if (req.method !== 'POST') return methodNotAllowed();
      return reply(await handlePasswordResetRequest(req.body || {}, { ip: getClientIp(req) }));
    }
    case 'session': {
      if (req.method !== 'GET' && req.method !== 'POST') return methodNotAllowed();
      return reply(await handleSession(getBearerToken(req), req.method === 'POST' ? req.body || {} : undefined));
    }
    default:
      return res.status(404).json({ success: false, error: 'Unknown auth action' });
  }
}
