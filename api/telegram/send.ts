import { publicError, requireAuth } from '../../server/security.js';
import { fetchFirestoreTelegramConfig } from '../../server/telegramBotEngine.js';
import { checkTelegramChatRate, TELEGRAM_RATE_LIMIT_PER_MINUTE } from '../../server/telegramWebhookState.js';

/** Logged once per instance when the allowlist has nothing to check against. */
let warnedAllowlistInactive = false;

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const claims = requireAuth(req, res);
  if (!claims) return;

  try {
    const { botToken, chatId, text, parseMode = 'HTML' } = req.body || {};

    // The server's own bot token always wins, so a signed-in user can never turn
    // this endpoint into a relay for a token of their choosing. The client value
    // is only used on a deployment that has no token configured yet.
    const cfg = await fetchFirestoreTelegramConfig().catch(() => null);
    const serverToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim() || (cfg?.botToken || '').trim();
    const token = serverToken || (botToken || '').trim();
    const chat = (chatId || process.env.TELEGRAM_CHAT_ID || '').trim();

    if (!token || !chat) {
      return res.status(400).json({
        success: false,
        error: 'Missing botToken or chatId. Configure your credentials in Admin Panel.'
      });
    }

    if (!text || typeof text !== 'string') {
      return res.status(400).json({ success: false, error: 'Message text is required.' });
    }

    // Only chats that are linked to a Gym Workout account may be messaged.
    // Fail-open when the config has no chat IDs at all, so a half-filled config
    // can never silence a member's alerts.
    const allowedChats = new Set<string>();
    const rememberChat = (value: unknown) => {
      const clean = String(value || '').trim();
      if (clean) allowedChats.add(clean);
    };
    rememberChat(cfg?.chatId);
    for (const entry of cfg?.authorizedUsers || []) rememberChat((entry as any)?.chatId);

    if (allowedChats.size > 0) {
      if (!allowedChats.has(chat)) {
        // eslint-disable-next-line no-console
        console.warn(
          `[telegram-send] rejected chat ${chat} requested by ${claims.u}: not in the Telegram allowlist (${allowedChats.size} linked chats).`
        );
        return res.status(403).json({
          success: false,
          error: 'This chat is not linked to a Gym Workout account, so the bot will not message it.'
        });
      }
    } else if (!warnedAllowlistInactive) {
      warnedAllowlistInactive = true;
      // eslint-disable-next-line no-console
      console.warn(
        '[telegram-send] Telegram allowlist is inactive: telegramConfig has no chatId and no linked authorizedUsers. Allowing sends to any chat, as before.'
      );
    }

    // Per-chat cap so a member cannot loop alerts at one chat. Prefixed so alerts
    // and the user's own bot commands do not spend each other's budget.
    const rate = await checkTelegramChatRate(`send:${chat}`);
    if (!rate.allowed) {
      // eslint-disable-next-line no-console
      console.warn(
        `[telegram-send] rate limited chat ${chat} requested by ${claims.u} (${TELEGRAM_RATE_LIMIT_PER_MINUTE}/min).`
      );
      return res.status(429).json({
        success: false,
        error: 'Too many Telegram messages to this chat. Try again in a minute.'
      });
    }

    const telegramUrl = `https://api.telegram.org/bot${token}/sendMessage`;
    const response = await fetch(telegramUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chat,
        text,
        parse_mode: parseMode,
        disable_web_page_preview: true
      })
    });

    const result = await response.json() as any;

    if (!response.ok || !result.ok) {
      return res.status(response.status || 400).json({
        success: false,
        error: result.description || 'Telegram API returned an error',
        errorCode: result.error_code
      });
    }

    return res.status(200).json({ success: true, messageId: result.result?.message_id });
  } catch (err: any) {
    console.error('Vercel Telegram send error:', err);
    return res.status(500).json({ success: false, error: publicError(err, 'Server error') });
  }
}
