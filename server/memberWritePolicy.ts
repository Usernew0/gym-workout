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


// ---------------------------------------------------------------------------
// Body measurements (B2)
// ---------------------------------------------------------------------------

/**
 * The measurement sites a member may record.
 *
 * **Open item:** this list is empty until the anatomy side's model lands, and the
 * sanitizer therefore accepts any well-formed site key. That is deliberate rather than
 * finished: guessing nine names here would silently drop the real ones on the day their
 * card starts writing, which is exactly the quiet failure this module exists to prevent.
 * Fill this in with their keys and unknown sites start being dropped.
 */
export const BODY_MEASUREMENT_SITES: readonly string[] = [];

/** A daily record for about thirteen months. A member measures at most once a day. */
export const MAX_MEASUREMENT_ENTRIES = 400;

/** Nine sites today; twelve leaves room for a couple more without an unbounded map. */
export const MAX_MEASUREMENT_SITES_PER_ENTRY = 12;

/** Wide enough for centimetres and inches, narrow enough to catch a slipped decimal. */
export const MIN_MEASUREMENT_VALUE = 0.1;
export const MAX_MEASUREMENT_VALUE = 500;

/** No member measured themselves before the app existed, and a future date is a typo. */
export const EARLIEST_MEASUREMENT_DATE = '1990-01-01';

export interface MemberMeasurement {
  /** `YYYY-MM-DD`. */
  date: string;
  sites: Record<string, number>;
}

const MEASUREMENT_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MEASUREMENT_SITE_KEY = /^[a-z][a-z0-9_-]{1,23}$/;

/** A real calendar date in the accepted window, or null. */
export function normalizeMeasurementDate(value: unknown, now: Date = new Date()): string | null {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!MEASUREMENT_DATE.test(text)) return null;
  const at = Date.parse(`${text}T00:00:00.000Z`);
  if (!Number.isFinite(at)) return null;
  // Round-tripping catches 2026-02-31, which Date.parse happily rolls forward.
  if (new Date(at).toISOString().slice(0, 10) !== text) return null;
  if (text < EARLIEST_MEASUREMENT_DATE) return null;
  const today = now.toISOString().slice(0, 10);
  if (text > today) return null;
  return text;
}

/** One site's value, or null when it is not a number a body could have. */
export function normalizeMeasurementValue(value: unknown): number | null {
  if (typeof value === 'boolean') return null;
  const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : NaN;
  if (!Number.isFinite(number)) return null;
  if (number < MIN_MEASUREMENT_VALUE || number > MAX_MEASUREMENT_VALUE) return null;
  return Math.round(number * 10) / 10;
}

/**
 * The only shape a member's measurements may take on their account document.
 *
 * Returns null when the value is not an array at all, which the caller turns into a 400:
 * that is a client bug, not a member's bad entry. Anything inside the array that does not
 * survive the rules is dropped rather than refused, so one bad entry cannot cost a member
 * the twelve good ones around it. Duplicate dates keep the last entry, because a member
 * correcting today's numbers sends the corrected one.
 */
export function sanitizeMemberMeasurements(
  value: unknown,
  options: { now?: Date; sites?: readonly string[] } = {}
): MemberMeasurement[] | null {
  if (!Array.isArray(value)) return null;
  const now = options.now || new Date();
  const allowed = options.sites ?? BODY_MEASUREMENT_SITES;
  const byDate = new Map<string, MemberMeasurement>();

  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const raw = entry as Record<string, unknown>;
    const date = normalizeMeasurementDate(raw.date, now);
    if (!date) continue;
    const rawSites = raw.sites;
    if (!rawSites || typeof rawSites !== 'object' || Array.isArray(rawSites)) continue;

    const sites: Record<string, number> = {};
    let count = 0;
    for (const [key, siteValue] of Object.entries(rawSites as Record<string, unknown>)) {
      if (count >= MAX_MEASUREMENT_SITES_PER_ENTRY) break;
      const site = String(key || '').trim().toLowerCase();
      if (!MEASUREMENT_SITE_KEY.test(site)) continue;
      if (allowed.length > 0 && !allowed.includes(site)) continue;
      const number = normalizeMeasurementValue(siteValue);
      if (number === null) continue;
      sites[site] = number;
      count += 1;
    }
    if (count === 0) continue;
    // Last entry for a date wins, and it keeps its position in the list.
    byDate.set(date, { date, sites });
  }

  const rows = [...byDate.values()].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return rows.slice(0, MAX_MEASUREMENT_ENTRIES);
}
