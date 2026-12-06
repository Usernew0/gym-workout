import { handleVerify2FA } from '../../server/authService.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Method not allowed' });
  const r = await handleVerify2FA(req.body || {});
  return res.status(r.status).json(r.json);
}
