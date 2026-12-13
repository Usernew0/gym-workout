import { publicError } from '../../server/security.js';
import { surfaceAllowed } from '../../src/lib/gatedSurfaces.js';
import { fetchFirestoreTelegramConfig } from '../../server/telegramBotEngine.js';
import { checkTelegramChatRate, TELEGRAM_RATE_LIMIT_PER_MINUTE } from '../../server/telegramWebhookState.js';
import { requireLiveAuth } from '../../server/sessionGuard.js';
import { enforceRateLimit } from '../../server/apiRateLimit.js';
import { resolveTelegramChat } from '../../server/telegramChat.js';
import { checkBotNotificationEntitlement, checkMemberSendEntitlement } from '../../server/entitlements.js';
import { decideTelegramSend, normalizeSendKind } from '../../server/telegramSendPolicy.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const claims = await requireLiveAuth(req, res);
  if (!claims) return;
  if (!(await enforceRateLimit(req, res, 'telegram', `user:${claims.sub}`))) return;

  try {
    const { botToken, chatId: requestedChatId, text, parseMode = 'HTML' } = req.body || {};

    // The server's own bot token always wins, so a signed-in user can never turn
    // this endpoint into a relay for a token of their choosing. The client value
    // is only used on a deployment that has no token configured yet.
    const cfg = await fetchFirestoreTelegramConfig().catch(() => null);
    const serverToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim() || (cfg?.botToken || '').trim();
    const token = serverToken || (botToken || '').trim();

    // The chat is decided here, not by the caller. A member always goes to the chat
    // the admin linked to their own username; an admin may name one.
    const resolved = resolveTelegramChat(cfg, claims, requestedChatId, process.env.TELEGRAM_CHAT_ID);
    if (!resolved.ok || !resolved.chatId) {
      // eslint-disable-next-line no-console
      console.warn(
        `[telegram-send] refused chat ${String(requestedChatId || '').slice(0, 40)} for ${claims.u} (${resolved.reason}).`
      );
      return res.status(resolved.status).json({ success: false, error: resolved.error });
    }
    const chat = resolved.chatId;

    if (!token) {
      return res.status(400).json({
        success: false,
        error: 'Missing botToken or chatId. Configure your credentials in Admin Panel.'
      });
    }

    if (!text || typeof text !== 'string') {
      return res.status(400).json({ success: false, error: 'Message text is required.' });
    }

    // Package gate for member traffic. Security and account notices are never gated;
    // admins are never gated. The text being sent is not modified here.
    const sendKind = normalizeSendKind((req.body || {}).kind);
    const sendDecision = decideTelegramSend({
      kind: sendKind,
      isAdmin: claims.role === 'admin',
      sendGate:
        claims.role === 'admin' ? null : (await checkMemberSendEntitlement(claims.u)).gate,
      notificationAllowed:
        sendKind === 'water' || sendKind === 'workout'
          ? (await checkBotNotificationEntitlement(claims.u, sendKind)).allowed &&
            // The paid-tier switch, one list of gated surfaces. Empty today, so this is a no-op
            // until the owner says which surfaces a tier actually gates.
            surfaceAllowed('scheduledNotification')
          : undefined,
    });
    if (!sendDecision.allow) {
      return res.status(sendDecision.status || 403).json({ success: false, error: sendDecision.error });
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
