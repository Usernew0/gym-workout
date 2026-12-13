/**
 * What a member is allowed to store on their own account document.
 *
 * The write path in api/seo.ts decides this, and it is easy to get wrong in a way no
 * screen shows: a member who can store another member's Telegram chat id changes how the
 * bot resolves identity, and a member who can store a theme outside their package makes
 * the package a display rule instead of a rule.
 *
 * The two decisions are pure so they can be tested without a database.
 */
import { ResolvedEntitlements } from '../src/lib/entitlements.js';

export interface AccountChatRecord {
  id: string;
  username?: string;
  telegramChatId?: string;
}

/**
 * The username of the account that already holds this chat, if it is not the one being
 * saved. A chat id belongs to one account: the bot resolves a sender by matching it, and
 * two claims make every message from that chat ambiguous.
 */
export function findChatOwner(
  accounts: AccountChatRecord[],
  chatId: string,
  exceptAccountId: string
): string | null {
  const wanted = String(chatId || '').trim();
  if (!wanted) return null;
  for (const account of accounts) {
    if (String(account.id) === String(exceptAccountId)) continue;
    if (String(account.telegramChatId || '').trim() !== wanted) continue;
    return String(account.username || account.id);
  }
  return null;
}

/**
 * May this member store this theme? The package decides which themes an account may
 * hold, not only which ones the picker shows.
 */
export function isThemeAllowedForMember(
  entitlements: ResolvedEntitlements,
  theme: string
): boolean {
  const value = String(theme || '').trim();
  if (!value) return false;
  return (entitlements.themes.allowed as string[]).includes(value);
}
