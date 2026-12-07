import { handlePasswordResetRequest } from '../../server/authService.js';
import { getClientIp } from '../../server/security.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Method not allowed' });
  const r = await handlePasswordResetRequest(req.body || {}, { ip: getClientIp(req) });
  return res.status(r.status).json(r.json);
}
