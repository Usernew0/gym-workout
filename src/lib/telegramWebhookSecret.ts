/**
 * Telegram webhook verification without a second secret to copy around.
 *
 * Telegram signs every webhook call with the `secret_token` given at setWebhook
 * time, in the `X-Telegram-Bot-Api-Secret-Token` header. Instead of asking the
 * owner to invent and store one more value, the secret is derived from the bot
 * token the app already holds, so registering the webhook is enough.
 *
 * Rules that make this safe:
 *  - Deterministic: the same bot token always produces the same secret.
 *  - Changing the bot token changes the secret, so the webhook must be
 *    re-registered after a token change (Admin Panel -> Set Webhook).
 *  - Telegram accepts 1-256 characters from [A-Za-z0-9_-]; base64url of a
 *    SHA-256 digest fits that set with no escaping.
 *
 * Runs in the browser (Admin Panel) and on the server (webhook handler), so it
 * uses WebCrypto only, no Node built-ins.
 */

/** Domain separation, so the value is not a bare hash of the token. */
export const TELEGRAM_WEBHOOK_SECRET_PREFIX = 'gym-workout:telegram-webhook:v1:';

/** base64url(SHA-256) is 43 characters; the cap keeps it inside Telegram's 256 limit. */
export const TELEGRAM_WEBHOOK_SECRET_LENGTH = 48;

function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Returns '' when no secret can be derived (no token, or no WebCrypto), which
 * callers treat as "verification not configured" instead of a hard failure.
 */
export async function deriveTelegramWebhookSecret(botToken: string): Promise<string> {
  const clean = (botToken || '').trim();
  if (!clean) return '';
  const subtle = typeof globalThis !== 'undefined' ? globalThis.crypto?.subtle : undefined;
  if (!subtle) return '';
  try {
    const payload = new TextEncoder().encode(`${TELEGRAM_WEBHOOK_SECRET_PREFIX}${clean}`);
    const digest = await subtle.digest('SHA-256', payload);
    return base64url(new Uint8Array(digest)).slice(0, TELEGRAM_WEBHOOK_SECRET_LENGTH);
  } catch {
    return '';
  }
}
