/**
 * One place that answers "is this request really from Telegram?", shared by the
 * Vercel function (api/telegram/webhook.ts) and the Express server (server.ts).
 *
 * The expected secret is derived from a bot token the app already holds:
 *   - TELEGRAM_WEBHOOK_SECRET, when it is set (kept working, no new env var needed)
 *   - derive(sha256) of TELEGRAM_BOT_TOKEN
 *   - derive(sha256) of the bot token in Firestore adminSettings/telegramConfig
 * Telegram echoes whatever was given at setWebhook time in the
 * X-Telegram-Bot-Api-Secret-Token header, so accepting any of those values means
 * a token change or an env-var/token mix can never lock the bot out.
 *
 * Rollout: while no secret-enabled registration has been seen yet, a request
 * without the header is accepted with a loud log (the pre-existing behaviour),
 * so deploying this can never take the bot offline. The first valid signed
 * delivery flips that flag (server/telegramWebhookState.ts) and the endpoint
 * becomes strict from then on.
 */
import { deriveTelegramWebhookSecret } from '../src/lib/telegramWebhookSecret.js';
import { verifyTelegramWebhook } from './security.js';
import { fetchFirestoreTelegramConfig } from './telegramBotEngine.js';
import { previewDataLocked } from './previewGuard.js';
import { armWebhookSecret, isWebhookSecretArmed } from './telegramWebhookState.js';

export type TelegramWebhookGuardReason =
  | 'verified'
  | 'rollout-no-header'
  | 'no-secret-configured'
  | 'missing-header'
  | 'bad-header';

export interface TelegramWebhookGuardResult {
  ok: boolean;
  status: number;
  reason: TelegramWebhookGuardReason;
  /** The bot token the handler should reply with ('' when none is configured). */
  botToken: string;
}

/**
 * Bot token for server-side Telegram calls: the env var wins, then the Firestore
 * config. Never taken from a request body.
 */
export async function resolveServerBotToken(): Promise<string> {
  if (previewDataLocked()) return '';
  const envToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (envToken) return envToken;
  try {
    const cfg = await fetchFirestoreTelegramConfig();
    return (cfg?.botToken || '').trim();
  } catch {
    return '';
  }
}

export async function guardTelegramWebhook(
  req: any,
  overrideBotToken?: string
): Promise<TelegramWebhookGuardResult> {
  if (previewDataLocked()) {
    return { ok: false, status: 503, reason: 'no-secret-configured', botToken: '' };
  }
  const envToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  let configToken = '';
  try {
    const cfg = await fetchFirestoreTelegramConfig();
    configToken = (cfg?.botToken || '').trim();
  } catch {
    configToken = '';
  }

  const botToken = (overrideBotToken || '').trim() || envToken || configToken;

  const candidates: string[] = [];
  const envSecret = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  if (envSecret) candidates.push(envSecret);
  for (const token of [envToken, configToken]) {
    if (!token) continue;
    const derived = await deriveTelegramWebhookSecret(token);
    if (derived) candidates.push(derived);
  }
  const expectedSecrets = [...new Set(candidates)];

  const verdict = verifyTelegramWebhook(req, expectedSecrets);

  if (verdict.ok) {
    if (verdict.reason === 'verified') {
      await armWebhookSecret().catch(() => false);
      return { ok: true, status: 200, reason: 'verified', botToken };
    }
    return { ok: true, status: 200, reason: 'no-secret-configured', botToken };
  }

  if (verdict.reason === 'missing-header') {
    const armed = await isWebhookSecretArmed();
    if (!armed) {
      // eslint-disable-next-line no-console
      console.warn(
        '[telegram-webhook] ROLLOUT: accepting a request with no X-Telegram-Bot-Api-Secret-Token because the webhook ' +
          'has not been registered with a secret_token yet. Press "Set Webhook" in the Admin Panel once to turn enforcement on.'
      );
      return { ok: true, status: 200, reason: 'rollout-no-header', botToken };
    }
    // eslint-disable-next-line no-console
    console.warn(
      '[telegram-webhook] REJECTED: the request has no secret header but this deployment expects one. ' +
        'Re-register the webhook (Admin Panel -> Set Webhook) so Telegram starts sending it.'
    );
    return { ok: false, status: 401, reason: 'missing-header', botToken };
  }

  // eslint-disable-next-line no-console
  console.warn('[telegram-webhook] REJECTED: the secret header did not match any known bot token.');
  return { ok: false, status: 401, reason: 'bad-header', botToken };
}
