/**
 * What changed when an admin saved the package config, written down per member.
 *
 * The review screen needs the answer to "who changed this, when, and what was it
 * before". A stored config only ever holds the current answer, so the difference has to
 * be taken at save time: this module compares the config that was stored with the one
 * about to be stored and returns one audit line per changed member (plus one for the
 * package list itself). `server/entitlements.ts` writes them through
 * `server/activityLog.ts`, which is the same trail every other admin change uses.
 *
 * Pure: no Firestore, no clock. The caller passes both configs, so the fixtures can
 * assert exactly what an admin's save would write.
 */
import type { EntitlementConfig, MemberOverride } from '../src/lib/entitlements.js';
import { ENTITLEMENT_AUDIT_ACTIONS, EntitlementAuditAction, OVERRIDE_FIELD_LABELS } from '../src/lib/entitlementReview.js';

export interface AuditChange {
  field: string;
  before: string;
  after: string;
}

export interface AuditDraft {
  action: EntitlementAuditAction;
  /** The member this line is about, or null for a package-level change. */
  member: string | null;
  changes: AuditChange[];
}

/** How a value reads in the log. `null` and "not set" are different answers. */
export function formatAuditValue(value: unknown): string {
  if (value === undefined) return 'not set';
  if (value === null) return 'no cap';
  if (Array.isArray(value)) return value.length ? value.join(', ') : 'none';
  if (typeof value === 'boolean') return value ? 'on' : 'off';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

const overrideKeys = (override: MemberOverride | undefined): (keyof MemberOverride)[] =>
  Object.keys(override || {}) as (keyof MemberOverride)[];

/** One member's assignment, field by field. Empty when nothing changed. */
function diffAssignment(
  before: EntitlementConfig['assignments'][string] | undefined,
  after: EntitlementConfig['assignments'][string] | undefined
): AuditChange[] {
  const changes: AuditChange[] = [];
  const push = (field: string, from: unknown, to: unknown) => {
    const a = formatAuditValue(from);
    const b = formatAuditValue(to);
    if (a !== b) changes.push({ field, before: a, after: b });
  };

  push('package', before?.packageId, after?.packageId);
  push('startsAt', before?.startsAt, after?.startsAt);
  push('expiresAt', before?.expiresAt, after?.expiresAt);
  // The stop and the resume are changes like any other, and they are the ones an admin
  // will be asked about months later: who ended it, when, and why. A resume clears the
  // three fields, which writes its own line, so the stop stays in the trail with its
  // reason instead of disappearing when it is undone.
  push('stoppedAt', before?.stoppedAt, after?.stoppedAt);
  push('stoppedBy', before?.stoppedBy, after?.stoppedBy);
  push('stopReason', before?.stopReason, after?.stopReason);

  const keys = new Set<string>([...overrideKeys(before?.overrides), ...overrideKeys(after?.overrides)]);
  for (const key of keys) {
    // The exception's own end date shares its key with the subscription's, and the two
    // mean different things: a line that says only "End date" would leave an admin
    // unable to tell which one moved.
    push(
      key === 'expiresAt' ? 'overrideExpiresAt' : key,
      (before?.overrides as Record<string, unknown> | undefined)?.[key],
      (after?.overrides as Record<string, unknown> | undefined)?.[key]
    );
  }
  return changes;
}

/**
 * A command's own number, when it has one. Empty means the command follows the default,
 * which the line already states, so naming every command here would only add noise.
 */
const commandLimitsSummary = (pkg: any): string => {
  const limits = pkg?.bot?.perCommand || {};
  const set = Object.keys(limits)
    .filter((command) => typeof limits[command] === 'number' && limits[command] !== null)
    .sort()
    .map((command) => `${command}:${limits[command]}`);
  return set.length ? set.join(' ') : 'none';
};

const packageSummary = (pkg: any): string =>
  [
    `charts=${formatAuditValue(pkg?.charts?.mode === 'all' ? 'all' : pkg?.charts?.allowed)}`,
    `themes=${formatAuditValue(pkg?.themes?.mode === 'all' ? 'all' : pkg?.themes?.allowed)}`,
    `bot=${formatAuditValue(pkg?.bot?.enabled)}`,
    // The bot's numbers and its chat switch are the fields an admin changes most and the
    // ones a member notices, so a save that moves any of them leaves a line that names it.
    `commands=${formatAuditValue(pkg?.bot?.commands)}`,
    `default=${formatAuditValue(pkg?.bot?.dailyMessages)}/day`,
    `limits=${commandLimitsSummary(pkg)}`,
    `cap=${formatAuditValue(pkg?.bot?.totalCeiling)}/day`,
    `logging=${formatAuditValue(pkg?.bot?.logWritesPerDay)}/day`,
    `chat=${formatAuditValue(pkg?.bot?.chatSurface)}`,
    `anatomy=${formatAuditValue(pkg?.anatomy?.enabled)}/${formatAuditValue(pkg?.anatomy?.maxRegions)}`,
    `reference=${formatAuditValue(pkg?.reference?.enabled)}/${formatAuditValue(pkg?.reference?.maxRegions)}`,
  ].join(', ');

/**
 * Every line an admin's save should leave behind. A save that changes nothing produces
 * no lines, which is what makes the log readable.
 */
export function diffEntitlementConfig(before: EntitlementConfig, after: EntitlementConfig): AuditDraft[] {
  const drafts: AuditDraft[] = [];

  const members = new Set<string>([
    ...Object.keys(before?.assignments || {}),
    ...Object.keys(after?.assignments || {}),
  ]);
  for (const member of [...members].sort()) {
    const was = before?.assignments?.[member];
    const now = after?.assignments?.[member];
    const changes = diffAssignment(was, now);
    if (changes.length === 0) continue;
    const removed = Boolean(was) && !now;
    drafts.push({
      action: removed ? 'entitlement.remove' : 'entitlement.assign',
      member,
      changes,
    });
  }

  const packageChanges: AuditChange[] = [];
  const pushPackage = (field: string, from: unknown, to: unknown) => {
    const a = formatAuditValue(from);
    const b = formatAuditValue(to);
    if (a !== b) packageChanges.push({ field, before: a, after: b });
  };

  pushPackage('defaultPackage', before?.defaultPackageId, after?.defaultPackageId);
  pushPackage('globalDisabled', before?.globalDisabled, after?.globalDisabled);

  const beforePackages = new Map((before?.packages || []).map((pkg) => [pkg.id, pkg]));
  const afterPackages = new Map((after?.packages || []).map((pkg) => [pkg.id, pkg]));
  for (const id of new Set([...beforePackages.keys(), ...afterPackages.keys()])) {
    const was = beforePackages.get(id);
    const now = afterPackages.get(id);
    if (was && !now) {
      packageChanges.push({ field: `package:${id}`, before: packageSummary(was), after: 'deleted' });
      continue;
    }
    if (!was && now) {
      packageChanges.push({ field: `package:${id}`, before: 'not set', after: packageSummary(now) });
      continue;
    }
    const a = packageSummary(was);
    const b = packageSummary(now);
    if (a !== b) packageChanges.push({ field: `package:${id}`, before: a, after: b });
  }

  if (packageChanges.length) {
    drafts.push({ action: 'entitlement.packages', member: null, changes: packageChanges });
  }
  return drafts;
}

/** The audit actions this module writes, so the reader and the writer cannot drift. */
export const AUDIT_ACTIONS = ENTITLEMENT_AUDIT_ACTIONS;

/** Human label for a change field, used by the fixtures and any server-side summary. */
export const auditFieldLabel = (field: string): string =>
  (OVERRIDE_FIELD_LABELS as Record<string, { en: string; ar: string }>)[field]?.en || field;
