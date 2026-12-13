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
import {
  LengthUnit,
  MEASUREMENT_SITES,
  MeasurementSite,
  SANITY_BOUNDS_CM,
  toCm,
} from '../src/lib/measurements.js';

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
 * The vocabulary and the bounds come from the member's own model, not from a copy.
 *
 * `MEASUREMENT_SITES` is what the card writes and `SANITY_BOUNDS_CM` is what it refuses,
 * so the server reads the same two tables: a site the card cannot produce is dropped
 * here, and a number the card would refuse cannot arrive through another client. The
 * bounds are typo guards in centimetres, not a health judgement.
 */
const MEASUREMENT_SITE_KEYS: readonly string[] = MEASUREMENT_SITES;

/** A daily record for about thirteen months. A member measures at most once a day. */
export const MAX_MEASUREMENT_ENTRIES = 400;

/** No member measured themselves before the app existed, and a future date is a typo. */
export const EARLIEST_MEASUREMENT_DATE = '1990-01-01';

/** Free text on an entry: a sentence about the conditions, not a place for a document. */
export const MAX_MEASUREMENT_NOTE_CHARS = 200;
export const MAX_MEASUREMENT_ID_CHARS = 64;

const MEASUREMENT_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MEASUREMENT_ID = /^[A-Za-z0-9:_-]{1,64}$/;

/** The stored shape, which is the shape the card reads back. */
export interface MemberMeasurementEntry {
  id: string;
  date: string;
  unit: LengthUnit;
  values: Partial<Record<MeasurementSite, number>>;
  note?: string;
  updatedAt?: string;
}

/** A real calendar date in the accepted window, or null. */
export function normalizeMeasurementDate(value: unknown, now: Date = new Date()): string | null {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!MEASUREMENT_DATE.test(text)) return null;
  const at = Date.parse(`${text}T00:00:00.000Z`);
  if (!Number.isFinite(at)) return null;
  // Round-tripping catches 2026-02-31, which Date.parse happily rolls forward.
  if (new Date(at).toISOString().slice(0, 10) !== text) return null;
  if (text < EARLIEST_MEASUREMENT_DATE) return null;
  if (text > now.toISOString().slice(0, 10)) return null;
  return text;
}

/**
 * One site's value in the entry's own unit, or null when the card would have refused it.
 *
 * The number is kept exactly as it was typed, in the unit it was typed in: conversion is
 * only used to compare it against the centimetre bounds, so a member who measures in
 * inches never has their own number quietly rewritten.
 */
export function normalizeMeasurementValue(
  site: string,
  value: unknown,
  unit: LengthUnit
): number | null {
  if (!MEASUREMENT_SITE_KEYS.includes(site)) return null;
  if (typeof value === 'boolean') return null;
  const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : NaN;
  if (!Number.isFinite(number)) return null;
  const cm = toCm(number, unit);
  const bounds = SANITY_BOUNDS_CM[site as MeasurementSite];
  if (!bounds) return null;
  if (cm < bounds.min || cm > bounds.max) return null;
  return Math.round(number * 10) / 10;
}

/**
 * The only shape a member's measurements may take on their account document.
 *
 * Returns null when the value is not an array at all, which the caller turns into a 400:
 * that is a client bug, not a member's bad entry. Anything inside the array that does not
 * survive the rules is dropped rather than refused, so one bad entry cannot cost a member
 * the twelve good ones around it. Duplicate dates keep the last entry, because a second
 * save on the same day is the member correcting that day.
 */
export function sanitizeMemberMeasurements(
  value: unknown,
  options: { now?: Date } = {}
): MemberMeasurementEntry[] | null {
  if (!Array.isArray(value)) return null;
  const now = options.now || new Date();
  const byDate = new Map<string, MemberMeasurementEntry>();

  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const raw = entry as Record<string, unknown>;

    const date = normalizeMeasurementDate(raw.date, now);
    if (!date) continue;

    // A missing or unknown unit would misread every number in the entry, so the entry
    // goes rather than being guessed into centimetres.
    const unit = raw.unit === 'in' ? 'in' : raw.unit === 'cm' ? 'cm' : null;
    if (!unit) continue;

    const id = typeof raw.id === 'string' && MEASUREMENT_ID.test(raw.id.trim()) ? raw.id.trim() : null;
    if (!id) continue;

    const rawValues = raw.values;
    if (!rawValues || typeof rawValues !== 'object' || Array.isArray(rawValues)) continue;

    const values: Partial<Record<MeasurementSite, number>> = {};
    let count = 0;
    for (const [key, siteValue] of Object.entries(rawValues as Record<string, unknown>)) {
      const site = String(key || '').trim().toLowerCase();
      const number = normalizeMeasurementValue(site, siteValue, unit);
      if (number === null) continue;
      values[site as MeasurementSite] = number;
      count += 1;
    }
    if (count === 0) continue;

    const note = typeof raw.note === 'string' ? raw.note.trim().slice(0, MAX_MEASUREMENT_NOTE_CHARS) : '';
    const updatedAt =
      typeof raw.updatedAt === 'string' && raw.updatedAt.trim()
        ? raw.updatedAt.trim().slice(0, 40)
        : now.toISOString();

    byDate.set(date, {
      id,
      date,
      unit,
      values,
      ...(note ? { note } : {}),
      updatedAt,
    });
  }

  return [...byDate.values()]
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .slice(0, MAX_MEASUREMENT_ENTRIES);
}
