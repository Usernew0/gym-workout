/**
 * The one list that says which bot surfaces a paid tier gates.
 *
 * Nothing here decides which surfaces those are: that is the owner's call, and the list is empty
 * until he makes it. An empty list means every surface is allowed, which is exactly today's
 * behaviour, so adding this seam changed nothing.
 *
 * The two candidates both ask `surfaceAllowed` and nothing else:
 *
 * - `documentSend` — `api/telegram/send-document.ts`, the admin's file send.
 * - `scheduledNotification` — the water and workout pushes the server sends on its own, whose
 *   decision already funnels through `decideTelegramSend` in `server/telegramSendPolicy.ts`.
 *
 * When the scope arrives it is one entry in SURFACE_RULES and no second pass through the tree. The
 * rule reads the member's resolved entitlements, so a surface can be gated on anything the package
 * answer already carries.
 */
import type { ResolvedEntitlements } from './entitlements.js';

export type BotSurface = 'documentSend' | 'scheduledNotification';

/** A rule answers "may this member's tier use this surface". No rule means yes. */
export type SurfaceRule = (entitlements: ResolvedEntitlements | null) => boolean;

/** Empty until the scope is decided. A surface with no rule is allowed. */
export const SURFACE_RULES: Partial<Record<BotSurface, SurfaceRule>> = {};

export function surfaceAllowed(
  surface: BotSurface,
  entitlements: ResolvedEntitlements | null = null
): boolean {
  const rule = SURFACE_RULES[surface];
  return rule ? rule(entitlements) : true;
}

/** Every surface this module knows about, for a proof to walk rather than remember. */
export const BOT_SURFACES: BotSurface[] = ['documentSend', 'scheduledNotification'];
