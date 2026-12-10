/**
 * Who a Telegram message may be sent to.
 *
 * `/api/telegram/send` used to trust `chatId` from the request body as long as that
 * chat appeared anywhere in the gym's allowlist, so any signed-in member could post
 * to any linked chat (including the owner's) from the gym's own bot.
 *
 * The rule now:
 *   - a member's message goes to the chat the admin linked to that member's username
 *     in Admin Panel -> Telegram (authorizedUsers[].appUsername -> chatId);
 *   - the body's chatId is ignored for members;
 *   - an admin (role=admin on a signed server token) may name a chat, but only one
 *     that is on the allowlist when an allowlist exists;
 *   - an empty allowlist denies members instead of allowing every chat.
 */
import type { AuthClaims } from './security.js';

export interface TelegramConfigLike {
  chatId?: string;
  authorizedUsers?: Array<{
    chatId?: string;
    appUsername?: string;
    telegramUsername?: string;
    confirmed?: boolean;
    isActive?: boolean;
  }>;
}

export interface ChatResolution {
  ok: boolean;
  chatId?: string;
  status: 200 | 400 | 403;
  error?: string;
  /** Short machine-readable reason, logged server-side. */
  reason?: 'linked' | 'admin-chat' | 'missing-chat' | 'no-link' | 'not-in-allowlist';
}

export function normalizeHandle(value: unknown): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '');
}

/** Every chat id the gym has linked, in one set. */
export function collectAllowedChats(cfg: TelegramConfigLike | null, envChatId?: string): Set<string> {
  const allowed = new Set<string>();
  const remember = (value: unknown) => {
    const clean = String(value || '').trim();
    if (clean) allowed.add(clean);
  };
  remember(cfg?.chatId);
  remember(envChatId);
  for (const entry of cfg?.authorizedUsers || []) remember(entry?.chatId);
  return allowed;
}

/** The chat linked to this member's username, if any. */
export function linkedChatForMember(
  cfg: TelegramConfigLike | null,
  username: string
): string | null {
  const wanted = normalizeHandle(username);
  if (!wanted) return null;
  for (const entry of cfg?.authorizedUsers || []) {
    if (!entry || entry.isActive === false) continue;
    if (entry.confirmed !== true) continue;
    const chat = String(entry.chatId || '').trim();
    if (!chat) continue;
    if (normalizeHandle(entry.appUsername) === wanted) return chat;
  }
  return null;
}

export function resolveTelegramChat(
  cfg: TelegramConfigLike | null,
  claims: Pick<AuthClaims, 'u' | 'role'>,
  requestedChatId: unknown,
  envChatId?: string
): ChatResolution {
  const allowed = collectAllowedChats(cfg, envChatId);

  if (claims.role === 'admin') {
    const requested = String(requestedChatId || envChatId || '').trim();
    if (!requested) {
      return { ok: false, status: 400, error: 'A chat id is required.', reason: 'missing-chat' };
    }
    if (allowed.size > 0 && !allowed.has(requested)) {
      return {
        ok: false,
        status: 403,
        error: 'That chat is not linked to a Gym Workout account.',
        reason: 'not-in-allowlist',
      };
    }
    return { ok: true, chatId: requested, status: 200, reason: 'admin-chat' };
  }

  const linked = linkedChatForMember(cfg, claims.u);
  if (!linked) {
    return {
      ok: false,
      status: 403,
      error:
        'Your Telegram chat is not linked to your account yet. Ask the gym admin to link it from the panel.',
      reason: 'no-link',
    };
  }
  return { ok: true, chatId: linked, status: 200, reason: 'linked' };
}
