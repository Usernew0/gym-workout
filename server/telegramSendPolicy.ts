/**
 * One decision for /api/telegram/send: may this caller send this message now?
 *
 * The route used to be one thing ("send text to my chat"). It now carries a kind,
 * because the app uses the same endpoint for three different jobs:
 *
 *   member    a message the member composed. Package-controlled, and it spends the
 *             member-send budget.
 *   water     a hydration reminder the app fires. Package-controlled.
 *   workout   a workout/session reminder the app fires. Package-controlled.
 *   security  account and security notices. NEVER package-controlled: a member who
 *             is on a package with no bot must still be told their password changed.
 *
 * Admins are never gated here: the panel's own test sends and broadcasts are
 * operations, not member traffic. Nothing in this module widens a payload; it only
 * decides yes or no for a request that already carries its own text.
 */
import { MemberSendGate } from '../src/lib/entitlements.js';

export type TelegramSendKind = 'member' | 'water' | 'workout' | 'security' | 'monthly';

export const TELEGRAM_SEND_KINDS: TelegramSendKind[] = ['member', 'water', 'workout', 'security', 'monthly'];

export function normalizeSendKind(raw: unknown): TelegramSendKind {
  const value = String(raw || '').trim().toLowerCase();
  if (value === 'water' || value === 'hydration') return 'water';
  if (value === 'workout' || value === 'session') return 'workout';
  // A member request may NOT claim the security category. Account and security
  // notices are composed and sent by the server itself (server/authService
  // securityAlert), never by a request that names its own category, so this label
  // from a client is read as an ordinary member message and pays the member gate.
  return 'member';
}

export interface TelegramSendDecisionInput {
  kind: TelegramSendKind;
  isAdmin: boolean;
  /** Resolved member-send gate, required for `member`. */
  sendGate?: MemberSendGate | null;
  /** Whether the package includes this notification kind, for water/workout. */
  notificationAllowed?: boolean;
}

export interface TelegramSendDecision {
  allow: boolean;
  status?: number;
  error?: string;
  reason?: 'admin' | 'security' | 'package' | 'quota' | 'notification';
}

export function decideTelegramSend(input: TelegramSendDecisionInput): TelegramSendDecision {
  const { kind, isAdmin, sendGate, notificationAllowed } = input;

  // Admins are operations, not member traffic.
  if (isAdmin) return { allow: true, reason: 'admin' };

  // The right to send comes first and is the same for every member category: a
  // request cannot buy itself an exception by naming a category. The category can
  // then only narrow the answer (a notification the package does not include).
  if (!sendGate || !sendGate.allowed) {
    if (sendGate?.reason === 'send_quota_exhausted') {
      return {
        allow: false,
        status: 429,
        reason: 'quota',
        error: "You have used today's Telegram messages for your package. The counter resets at midnight UTC.",
      };
    }
    return {
      allow: false,
      status: 403,
      reason: 'package',
      error: 'Sending Telegram messages from the app is not part of your package.',
    };
  }

  // The monthly summary is a bot-initiated notification like the other two, so it takes the same
  // package gate and the same answer when the package does not list it.
  if (kind === 'water' || kind === 'workout' || kind === 'monthly') {
    if (notificationAllowed === false) {
      return {
        allow: false,
        status: 403,
        reason: 'notification',
        error:
          'This notification is not part of your package. Account and security notices are still delivered.',
      };
    }
    return { allow: true, reason: 'notification' };
  }

  return { allow: true, reason: 'package' };
}
