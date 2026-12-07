import { publicError, requireAuth } from '../../../server/security.js';
import { resolveServerBotToken } from '../../../server/telegramWebhookGuard.js';

/**
 * The only way to remove the webhook now. The browser used to call Telegram
 * directly, which meant any member with the bot token could take the bot offline.
 * Admin-only, and the token is resolved on the server, never taken from the body.
 */
export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const claims = requireAuth(req, res, { admin: true });
  if (!claims) return;

  try {
    const token = await resolveServerBotToken();
    if (!token) {
      return res.status(400).json({ success: false, error: 'Bot Token is required.' });
    }

    const response = await fetch(`https://api.telegram.org/bot${token}/deleteWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ drop_pending_updates: false }),
    });
    const result: any = await response.json().catch(() => ({}));

    if (!response.ok || !result?.ok) {
      return res
        .status(response.status || 400)
        .json({ success: false, error: result?.description || 'Failed to delete webhook' });
    }

    return res.status(200).json({ success: true, message: result.description || 'Webhook deleted.' });
  } catch (err: any) {
    console.error('Delete webhook error:', err);
    return res.status(500).json({ success: false, error: publicError(err, 'Server error deleting webhook') });
  }
}
