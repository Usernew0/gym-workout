import { handleSession } from '../../server/authService.js';
import { getBearerToken } from '../../server/security.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }
  const r = await handleSession(getBearerToken(req), req.method === 'POST' ? req.body || {} : undefined);
  return res.status(r.status).json(r.json);
}
