import { publicError, requireAuth } from '../server/security.js';
import { resolveServerBotToken } from '../server/telegramWebhookGuard.js';
import { deriveTelegramWebhookSecret } from '../src/lib/telegramWebhookSecret.js';

/**
 * Telegram admin operations in one function, so the browser never needs the bot token.
 *
 * The admin panel used to fall back to calling api.telegram.org directly because these
 * routes only existed on the Express server. vercel.json rewrites the old paths here.
 * Admin-only: requireAuth with the admin flag, and the token is resolved server-side.
 */
const BOT_COMMANDS = [
  { command: 'start', description: 'Activate bot & link your Gym Workout account' },
  { command: 'confirm', description: 'Confirm access & register for gym alerts' },
  { command: 'id', description: 'Get your Telegram Chat ID & username' },
  { command: 'status', description: 'Check bot connection & workout alerts status' },
  { command: 'workouts', description: 'View your assigned workout plans' },
  { command: 'progress', description: 'Check your weekly training completion' },
  { command: 'pdf', description: 'Send your workout plan as a PDF document' },
  { command: 'excel', description: 'Send your workout sheet as an Excel (.xlsx) file' },
  { command: 'water', description: 'Check water intake goal & hydration reminder' },
  { command: 'help', description: 'Show all available bot commands' },
];

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const claims = requireAuth(req, res, { admin: true });
  if (!claims) return;

  const action = String(req.body?.action || req.query?.action || '').toLowerCase();

  try {
    const token = await resolveServerBotToken();
    if (!token) {
      return res.status(400).json({ success: false, error: 'Bot Token is required.' });
    }
    const call = (method: string, payload?: any) =>
      fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload || {}),
      });

    switch (action) {
      case 'webhook-set': {
        const url = String(req.body?.webhookUrl || req.body?.url || '').trim();
        if (!/^https:\/\//i.test(url)) {
          return res.status(400).json({ success: false, error: 'A https webhook URL is required.' });
        }
        const secret =
          (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim() ||
          (await deriveTelegramWebhookSecret(token));
        const r = await call('setWebhook', {
          url,
          drop_pending_updates: true,
          ...(secret ? { secret_token: secret } : {}),
        });
        const j: any = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) {
          return res
            .status(r.status || 400)
            .json({ success: false, error: j.description || 'Failed to set webhook' });
        }
        return res.json({
          success: true,
          message: j.description || 'Webhook activated successfully on Telegram!',
        });
      }

      case 'webhook-info': {
        const r = await call('getWebhookInfo');
        const j: any = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) {
          return res
            .status(r.status || 400)
            .json({ success: false, error: j.description || 'Failed to fetch webhook info' });
        }
        return res.json({ success: true, info: j.result });
      }

      case 'webhook-delete': {
        const r = await call('deleteWebhook', { drop_pending_updates: false });
        const j: any = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) {
          return res
            .status(r.status || 400)
            .json({ success: false, error: j.description || 'Failed to delete webhook' });
        }
        return res.json({ success: true, message: j.description || 'Webhook deleted.' });
      }

      case 'commands-sync': {
        const commands = Array.isArray(req.body?.commands) && req.body.commands.length
          ? req.body.commands
          : BOT_COMMANDS;
        const r = await call('setMyCommands', { commands });
        const j: any = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) {
          return res
            .status(r.status || 400)
            .json({ success: false, error: j.description || 'Failed to sync bot commands' });
        }
        return res.json({
          success: true,
          mode: 'webhook',
          repliesSent: 0,
          message: `Registered ${commands.length} bot commands.`,
        });
      }

      case 'get-me': {
        const r = await call('getMe');
        const j: any = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) {
          return res
            .status(r.status || 400)
            .json({ success: false, error: j.description || 'Telegram authentication failed' });
        }
        const b = j.result || {};
        return res.json({
          success: true,
          bot: {
            id: b.id,
            username: b.username || '',
            firstName: b.first_name || 'Bot',
            canJoinGroups: b.can_join_groups,
          },
        });
      }

      default:
        return res.status(404).json({ success: false, error: 'Unknown telegram admin action' });
    }
  } catch (err: any) {
    console.error('Telegram admin error:', err);
    return res.status(500).json({ success: false, error: publicError(err, 'Server error') });
  }
}
