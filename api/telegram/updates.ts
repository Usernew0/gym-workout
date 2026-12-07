import { publicError, requireAuth } from '../../server/security.js';
import { listRecentTelegramSenders } from '../../server/telegramWebhookState.js';

/**
 * Chat-id discovery for the admin panel.
 *
 * This used to call Telegram's getUpdates, and because Telegram answers 409 while
 * a webhook is registered it also called deleteWebhook to "fix" that. One click
 * from the admin panel therefore un-armed the live webhook and took the bot dark.
 *
 * A webhook is always registered now, so the senders are read from the updates the
 * webhook itself has already stored. No polling, and nothing that can delete the
 * webhook, in either the browser or here.
 */
export default async function handler(req: any, res: any) {
  if (req.method !== 'POST' && req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const claims = requireAuth(req, res, { admin: true });
  if (!claims) return;

  try {
    const senders = await listRecentTelegramSenders(200);
    const users: { [username: string]: { chatId: string; firstName?: string; text?: string; date?: number } } = {};

    for (const sender of senders) {
      const handle = (sender.username || '').replace(/^@/, '').toLowerCase().trim();
      if (handle) {
        users[`@${handle}`] = { chatId: sender.chatId, firstName: sender.firstName, text: sender.text, date: sender.date };
        users[handle] = { chatId: sender.chatId, firstName: sender.firstName, text: sender.text, date: sender.date };
      }
      if (sender.firstName) {
        const key = sender.firstName.toLowerCase().trim();
        if (!users[key]) {
          users[key] = { chatId: sender.chatId, firstName: sender.firstName, text: sender.text, date: sender.date };
        }
      }
    }

    return res.status(200).json({
      success: true,
      count: Object.keys(users).length,
      users,
      senders,
      webhookReleased: false,
      note: senders.length
        ? 'Chat ids captured by the webhook.'
        : 'No messages captured yet. Ask the member to send /start to the bot, then try again.',
    });
  } catch (err: any) {
    console.error('Get updates error:', err);
    return res.status(500).json({ success: false, error: publicError(err, 'Error reading captured senders') });
  }
}
