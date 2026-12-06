import { handleCheckPassword } from '../../server/authService.js';
import { getBearerToken } from '../../server/security.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Method not allowed' });
  const r = await handleCheckPassword(getBearerToken(req), req.body || {});
  return res.status(r.status).json(r.json);
}
