import { handleSupabaseProxyAction } from '../server/supabaseProxy.js';
import { getBearerToken, publicError, verifyToken } from '../server/security.js';

// Same behaviour as the Express route in server.ts: `status` is public (minimal),
// every other action needs a valid session token and is checked per role/table.
export default async function handler(req: any, res: any) {
  try {
    const claims = verifyToken(getBearerToken(req), 'session');
    const body = req.method === 'GET' ? { action: 'status' } : req.body || {};
    const result = await handleSupabaseProxyAction(body, claims);
    return res.status(result.status).json(result.json);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: publicError(err, 'Internal error') });
  }
}
