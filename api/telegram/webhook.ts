import { replyToTelegramMessage, sendTelegramText } from '../../server/telegramBotEngine.js';
import { guardTelegramWebhook } from '../../server/telegramWebhookGuard.js';
import { claimTelegramUpdate, checkTelegramChatRate } from '../../server/telegramWebhookState.js';

const RATE_LIMIT_NOTICE =
  '⏳ <b>Slow down</b>\n\nToo many commands in one minute. Please wait a moment and try again.';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  // Secret verification: the header must match a secret derived from the bot token.
  const guard = await guardTelegramWebhook(req);
  if (!guard.ok) {
    return res.status(guard.status || 401).json({ ok: false, error: 'Unauthorized' });
  }

  try {
    const update = req.body;
    const message = update?.message || update?.edited_message;

    if (!message || !message.chat) {
      return res.status(200).json({ ok: true, note: 'No message payload' });
    }

    const chatId = String(message.chat.id);
    const fromUser = message.from || {};
    const rawUser = fromUser.username || message.chat.username || '';
    const tgUsername = rawUser ? `@${rawUser}` : '';
    const text = (message.text || '').trim();

    // Telegram re-sends an update when the reply is slow. Claiming the update_id
    // before doing any work is what stops the bot from answering twice.
    const updateId = typeof update?.update_id === 'number' ? update.update_id : null;
    let dedupe = 'skipped';
    if (updateId !== null) {
      const claim = await claimTelegramUpdate(updateId, chatId, {
        username: rawUser,
        firstName: fromUser.first_name || message.chat.first_name || '',
        text,
        messageAt: typeof message.date === 'number' ? message.date : undefined,
      });
      dedupe = claim.backend;
      if (!claim.first) {
        return res.status(200).json({ ok: true, duplicate: true, chatId, state: dedupe });
      }
    }

    // Per-chat cap, checked before any Firestore reads the reply would cost.
    const rate = await checkTelegramChatRate(chatId);
    if (!rate.allowed) {
      if (rate.notify && guard.botToken) {
        await sendTelegramText(guard.botToken, chatId, RATE_LIMIT_NOTICE).catch(() => null);
      }
      return res.status(200).json({ ok: true, rateLimited: true, chatId, state: rate.backend });
    }

    if (guard.botToken) {
      await replyToTelegramMessage(guard.botToken, message).catch((err) =>
        console.warn('Failed to reply to Vercel webhook update:', err)
      );
    }

    return res
      .status(200)
      .json({ ok: true, received: true, chatId, username: tgUsername, text, state: dedupe });
  } catch (err: any) {
    console.error('Vercel Telegram webhook handler error:', err);
    return res.status(200).json({ ok: true });
  }
}
