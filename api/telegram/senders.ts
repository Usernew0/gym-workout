import { publicError, requireAuth } from '../../server/security.js';
import { listRecentTelegramSenders } from '../../server/telegramWebhookState.js';

/**
 * Senders the webhook has seen recently. Exists so the client's captured-senders
 * lookup works on Vercel too (the Express server had this route, the serverless
 * deployment did not, so the client fell through to a getUpdates poll that deleted
 * the webhook). Read-only and admin-only.
 */
export default async function handler(req: any, res: any) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const claims = requireAuth(req, res, { admin: true });
  if (!claims) return;

  try {
    const senders = await listRecentTelegramSenders(200);
    return res.status(200).json({ success: true, count: senders.length, senders });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: publicError(err, 'Error reading captured senders') });
  }
}
