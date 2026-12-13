/**
 * The subscription ledger: every member, what their subscription is doing right now,
 * and the three things an admin can do to it — renew it, stop it, and undo a stop.
 *
 * Pure, and deliberately so. No fetch, no Firestore, no clock of its own: the caller
 * passes the config, the change log, the member list and a `now`. The screen renders
 * what these functions return and the server saves what `applySubscriptionAction`
 * returns, so the table an admin reads and the write they commit come from one piece
 * of code. A screen that worked out "stopped" for itself while the resolver worked out
 * something else is the failure this module exists to prevent.
 *
 * The one rule that decides everything here: a subscription's state is *derived* from
 * its dates and its stop record, never stored as a status field. A stored status can
 * disagree with the dates, and then nobody knows which one is true.
 *
 *   stopped   an admin decided it, with a reason and a name, and access ended then
 *   ranOut    the end date went by and nobody decided anything
 *   endsToday the end date is later today
 *   active    the end date is in the future
 *   open      no end date at all
 *
 * "Renewed" is not one of those states. A renewal does not change what state a
 * subscription is in, it moves the end date, so it is a count of what the change log
 * recorded rather than a fourth word for "active".
 */
import {
  EntitlementAssignment,
  EntitlementConfig,
  daysUntil,
  isExpired,
  isStopped,
  normalizeDate,
  resolvePackageFor,
} from './entitlements';
import { AuditEntry, buildAuditRows } from './entitlementReview';

export type SubscriptionState = 'stopped' | 'ranOut' | 'endsToday' | 'active' | 'open';

export type SubscriptionAction = 'renew' | 'stop' | 'resume';

/** The terms the panel offers. Months, because a gym sells months, not days. */
export const RENEWAL_PERIODS = [1, 3, 6, 12] as const;

/** A stop with no explanation is not a record, so a reason is required and bounded. */
export const STOP_REASON_MAX = 240;

export interface LedgerRenewal {
  at: string;
  by: string;
  from: string;
  to: string;
}

export interface LedgerRow {
  username: string;
  displayName: string | null;
  /** The package answering right now: the default one when the subscription is not in force. */
  packageId: string;
  packageNameEn: string;
  packageNameAr: string;
  /** The package the member was sold, even when it is not the one answering now. */
  assignedPackageId: string | null;
  state: SubscriptionState;
  startsAt: string | null;
  expiresAt: string | null;
  daysLeft: number | null;
  stoppedAt: string | null;
  stoppedBy: string | null;
  stopReason: string | null;
  /** Renewals found in the log we were given, newest first. */
  renewals: LedgerRenewal[];
  hasOverride: boolean;
  updatedBy: string | null;
  updatedAt: string | null;
}

/**
 * One assignment's state, from its dates and its stop record.
 *
 * A stop is checked before the dates on purpose: a subscription stopped yesterday that
 * would have ended next week is a stop, not "active", and saying so is the whole point
 * of recording who stopped it.
 */
export function subscriptionState(
  assignment: EntitlementAssignment | undefined,
  now: Date = new Date()
): SubscriptionState {
  if (isStopped(assignment)) return 'stopped';
  if (!assignment || !assignment.expiresAt) return 'open';
  if (isExpired(assignment, now)) return 'ranOut';
  const left = daysUntil(assignment.expiresAt, now);
  if (left === null) return 'open';
  if (left <= 0) return 'endsToday';
  return 'active';
}

/** Where a state sits in the list: the ones an admin has to act on come first. */
const STATE_ORDER: Record<SubscriptionState, number> = {
  stopped: 0,
  ranOut: 1,
  endsToday: 2,
  active: 3,
  open: 4,
};

/**
 * Renewals, read back from the change log.
 *
 * A renewal is an `expiresAt` change that moved the date forward. A date edited
 * backwards is a shortening, not a renewal, and it is not counted here — the log still
 * shows it, which is the point of keeping the before value.
 */
export function renewalsFromLog(entries: AuditEntry[], username: string): LedgerRenewal[] {
  const key = String(username || '').trim().toLowerCase();
  const out: LedgerRenewal[] = [];
  for (const row of buildAuditRows(entries || [])) {
    if ((row.member || '').toLowerCase() !== key) continue;
    for (const change of row.changes) {
      if (change.field !== 'expiresAt') continue;
      const before = Date.parse(change.before);
      const after = Date.parse(change.after);
      // Both ends have to be dates, and the move has to be forward. A value the log
      // could not read ("not set") is not a renewal.
      if (!Number.isFinite(before) || !Number.isFinite(after) || after <= before) continue;
      out.push({ at: row.at, by: row.actor, from: change.before, to: change.after });
    }
  }
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export interface LedgerMember {
  username: string;
  displayName?: string;
}

/**
 * Every member, whether or not they have an assignment.
 *
 * The member list is what the panel already has; an assignment whose account is gone
 * is added too, because a subscription that exists but has no row would be a
 * subscription nobody can see, and therefore nobody can stop.
 */
export function buildLedgerRows(
  config: EntitlementConfig,
  members: LedgerMember[],
  log: AuditEntry[] = [],
  now: Date = new Date()
): LedgerRow[] {
  const seen = new Set<string>();
  const rows: LedgerRow[] = [];

  const push = (rawUsername: string, displayName: string | null) => {
    const username = String(rawUsername || '').trim().toLowerCase();
    if (!username || seen.has(username)) return;
    seen.add(username);
    const assignment = config.assignments?.[username];
    const resolved = resolvePackageFor(config, username, now);
    rows.push({
      username,
      displayName,
      packageId: resolved.pkg.id,
      packageNameEn: resolved.pkg.nameEn,
      packageNameAr: resolved.pkg.nameAr,
      assignedPackageId: assignment?.packageId ?? null,
      state: subscriptionState(assignment, now),
      startsAt: assignment?.startsAt ?? null,
      expiresAt: assignment?.expiresAt ?? null,
      daysLeft: daysUntil(assignment?.expiresAt, now),
      stoppedAt: assignment?.stoppedAt ?? null,
      stoppedBy: assignment?.stoppedBy ?? null,
      stopReason: assignment?.stopReason ?? null,
      renewals: renewalsFromLog(log, username),
      hasOverride: Boolean(assignment?.overrides && Object.keys(assignment.overrides).length > 0),
      updatedBy: assignment?.updatedBy ?? null,
      updatedAt: assignment?.updatedAt ?? null,
    });
  };

  for (const member of members || []) push(member.username, member.displayName ?? null);
  for (const username of Object.keys(config.assignments || {})) push(username, null);

  return rows.sort((a, b) => {
    const byState = STATE_ORDER[a.state] - STATE_ORDER[b.state];
    if (byState !== 0) return byState;
    return a.username.localeCompare(b.username);
  });
}

/** One row, for the confirmation an action shows afterwards. */
export function ledgerRowFor(
  config: EntitlementConfig,
  username: string,
  log: AuditEntry[] = [],
  now: Date = new Date()
): LedgerRow | null {
  const key = String(username || '').trim().toLowerCase();
  return buildLedgerRows(config, [{ username: key }], log, now).find((row) => row.username === key) || null;
}

// ---------------------------------------------------------------------------
// The actions
// ---------------------------------------------------------------------------

export interface SubscriptionActionInput {
  action: SubscriptionAction;
  /** renew: the term to add, in months. Must be one of RENEWAL_PERIODS. */
  months?: number;
  /** stop: why. Required. */
  reason?: string;
  /** Who did it: the signed-in admin, stamped by the server. */
  actor: string;
  now?: Date;
}

export interface SubscriptionActionResult {
  ok: boolean;
  error?: string;
  /** The whole config to save, with this one member changed. */
  config?: EntitlementConfig;
  assignment?: EntitlementAssignment;
  /** What changed, in one sentence, for the confirmation line. */
  summary?: string;
}

/** The end of a UTC day, which is how every stored end date is written. */
export function endOfUtcDay(date: Date): string {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 23, 59, 59, 999)
  ).toISOString();
}

/** The start of a UTC day, which is how every stored start date is written. */
export function startOfUtcDay(date: Date): string {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())).toISOString();
}

/**
 * Adds months to a date, clamping to the last day of the target month: 31 January plus
 * one month is 28 (or 29) February, never 3 March. Done in UTC because every stored
 * date in this config is UTC.
 */
export function addMonths(from: Date, months: number): Date {
  const day = from.getUTCDate();
  const shifted = new Date(
    Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + months, 1, 0, 0, 0, 0)
  );
  const lastDay = new Date(
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, 0)
  ).getUTCDate();
  shifted.setUTCDate(Math.min(day, lastDay));
  return shifted;
}

/**
 * Applies one action to one member and returns the config to save.
 *
 * Nothing here writes: the caller saves the returned config through the same
 * `saveEntitlementConfig` every other admin change goes through, which is what puts the
 * before-and-after values in the change log. That is why the stop and the resume both
 * survive in the history instead of overwriting each other.
 */
export function applySubscriptionAction(
  config: EntitlementConfig,
  username: string,
  input: SubscriptionActionInput
): SubscriptionActionResult {
  const key = String(username || '').trim().toLowerCase();
  if (!key) return { ok: false, error: 'No member named.' };
  const current = config.assignments?.[key];
  if (!current) {
    return { ok: false, error: `"${key}" has no subscription. Assign a package first.` };
  }
  const now = input.now || new Date();
  const actor = String(input.actor || '').trim();
  if (!actor) return { ok: false, error: 'The admin doing this was not named.' };
  const stamp = now.toISOString();

  const next: EntitlementAssignment = { ...current };

  if (input.action === 'renew') {
    if (isStopped(current)) {
      return {
        ok: false,
        error: `"${key}" is stopped. Resume the subscription before renewing it.`,
      };
    }
    const months = Number(input.months);
    if (!(RENEWAL_PERIODS as readonly number[]).includes(months)) {
      return { ok: false, error: `Pick a term of ${RENEWAL_PERIODS.join(', ')} months.` };
    }
    // A term that has not ended is extended from its own end date, so the days the
    // member has left are not thrown away. A term that has ended starts today, so
    // nobody pays for the gap they already missed.
    const previousEnd = current.expiresAt ? Date.parse(current.expiresAt) : NaN;
    const from = Number.isFinite(previousEnd) && previousEnd > now.getTime() ? new Date(previousEnd) : now;
    const nextEnd = endOfUtcDay(addMonths(from, months));
    if (!next.startsAt) next.startsAt = startOfUtcDay(now);
    next.expiresAt = nextEnd;
    next.updatedAt = stamp;
    next.updatedBy = actor;
    const stacked = from.getTime() !== now.getTime();
    return {
      ok: true,
      assignment: next,
      config: withAssignment(config, key, next),
      summary: `${months} month${months === 1 ? '' : 's'} ${stacked ? 'added to the end date' : 'from today'}, now ending ${nextEnd.slice(0, 10)}`,
    };
  }

  if (input.action === 'stop') {
    if (isStopped(current)) {
      return { ok: false, error: `"${key}" is already stopped.` };
    }
    if (isExpired(current, now)) {
      return {
        ok: false,
        error: `"${key}" already ran out on ${String(current.expiresAt).slice(0, 10)}. A stop would change nothing.`,
      };
    }
    const reason = String(input.reason || '').trim();
    if (!reason) return { ok: false, error: 'A stop needs a reason.' };
    if (reason.length > STOP_REASON_MAX) {
      return { ok: false, error: `Keep the reason under ${STOP_REASON_MAX} characters.` };
    }
    // The end date stays where it is: the stop is what ends access, and a resume has to
    // put the member back on the term they already had rather than a fresh guess.
    next.stoppedAt = stamp;
    next.stoppedBy = actor;
    next.stopReason = reason;
    next.updatedAt = stamp;
    next.updatedBy = actor;
    return {
      ok: true,
      assignment: next,
      config: withAssignment(config, key, next),
      summary: `stopped now, reason: ${reason}`,
    };
  }

  if (input.action === 'resume') {
    if (!isStopped(current)) {
      return { ok: false, error: `"${key}" is not stopped.` };
    }
    delete next.stoppedAt;
    delete next.stoppedBy;
    delete next.stopReason;
    next.updatedAt = stamp;
    next.updatedBy = actor;
    const state = subscriptionState(next, now);
    return {
      ok: true,
      assignment: next,
      config: withAssignment(config, key, next),
      // Resuming a term that passed while it was stopped leaves the member expired,
      // and the confirmation says so instead of implying the subscription is back.
      summary:
        state === 'ranOut'
          ? `stop cleared, but the term ended on ${String(next.expiresAt).slice(0, 10)}; renew it to bring it back`
          : 'stop cleared, the subscription is back on its own term',
    };
  }

  return { ok: false, error: `Unknown action "${String(input.action)}".` };
}

function withAssignment(
  config: EntitlementConfig,
  username: string,
  assignment: EntitlementAssignment
): EntitlementConfig {
  return {
    ...config,
    version: (Number(config.version) || 0) + 1,
    assignments: { ...config.assignments, [username]: assignment },
  };
}

/** A stored stop's date, normalized, for a screen that has to show it. */
export const stopDate = (assignment: EntitlementAssignment | undefined): string | null =>
  normalizeDate(assignment?.stoppedAt) ?? null;
