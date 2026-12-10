import { handleSupabaseProxyAction } from '../server/supabaseProxy.js';
import { getBearerToken, verifyToken } from '../server/security.js';
import { publicError } from '../server/security.js';
import { requireLiveAuth } from '../server/sessionGuard.js';
import { enforceRateLimit } from '../server/apiRateLimit.js';

/**
 * Same behaviour as the Express route in server.ts.
 *
 * `status` used to answer anonymous callers with the key source, latency and a
 * connection diagnosis, which is free reconnaissance. Anonymous callers now learn
 * one boolean ("is a database configured"); everything else needs a live session.
 */
export default async function handler(req: any, res: any) {
  try {
    const claims = verifyToken(getBearerToken(req), 'session');

    const isStatus = req.method === 'GET' || String(req.body?.action || '') === 'status';
    if (isStatus) {
      if (!claims) {
        // Bare boolean only: the client uses it to decide between the proxy and
        // Firestore, and nothing else here is safe to publish.
        const result = await handleSupabaseProxyAction({ action: 'status' }, null);
        return res.status(200).json({ configured: Boolean(result.json?.configured) });
      }
      const live = await requireLiveAuth(req, res);
      if (!live) return;
      if (!(await enforceRateLimit(req, res, 'data', `user:${live.sub}`))) return;
      const result = await handleSupabaseProxyAction({ action: 'status' }, live);
      return res.status(result.status).json(result.json);
    }

    const live = await requireLiveAuth(req, res);
    if (!live) return;
    if (!(await enforceRateLimit(req, res, 'data', `user:${live.sub}`))) return;

    const result = await handleSupabaseProxyAction(req.body || {}, live);
    return res.status(result.status).json(result.json);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: publicError(err, 'Internal error') });
  }
}
