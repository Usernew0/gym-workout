/**
 * Server side of package entitlements: the reads, the writes and the gates.
 *
 * All the decision logic lives in `src/lib/entitlements.ts` and is pure. This file
 * only answers "where is the config stored", "how much has this member spent
 * today", and "who may change it". The bot and the API call the gates here, so a
 * hidden button in the browser is never what stops a member: the server refuses.
 *
 * Storage:
 *   adminSettings/entitlements   packages, default package, global disable list and
 *                                the per-member assignments. Admin-only in the
 *                                published rules and written only through the server.
 *   entitlementUsage/{user}_{day} one counter per member per UTC day.
 *
 * A member document cannot open anything: the browser never reads this config and
 * never writes it, so editing your own account in devtools changes nothing.
 */
import { getAdminDb } from './firestoreAdmin.js';
import { writeActivityLog } from './activityLog.js';
import { diffEntitlementConfig } from './entitlementAudit.js';
import { SubscriptionAction, STOP_REASON_MAX, applySubscriptionAction } from '../src/lib/subscriptionLedger.js';
import {
  EntitlementConfig,
  EntitlementFeature,
  PackageDefinition,
  ResolvedEntitlements,
  emptyEntitlementConfig,
  gateBotCommand,
  normalizeEntitlementConfig,
  normalizeOverride,
  normalizeDate,
  normalizePackage,
  resolveEntitlements,
  gateMemberSend,
  gateBotNotification,
  MemberSendGate,
  GatedNotificationKind,
  BotGateResult,
} from '../src/lib/entitlements.js';

export const ENTITLEMENT_SETTINGS_DOC = 'entitlements';
export const ENTITLEMENT_USAGE_COLLECTION = 'entitlementUsage';

export interface EntitlementStore {
  readConfig(): Promise<any | null>;
  writeConfig(next: any): Promise<void>;
  readUsage(username: string, dayKey: string): Promise<number>;
  addUsage(username: string, dayKey: string, delta: number): Promise<void>;
  /**
   * Atomically takes one reply from today's budget. `granted` is false when the
   * budget is already spent, and `used` is the count after the attempt. Two commands
   * arriving at the same moment cannot both pass a cap of one: the read and the write
   * happen in one transaction.
   */
  reserveUsage?(username: string, dayKey: string, limit: number): Promise<{ granted: boolean; used: number }>;
  /** Same reservation, on the member-send counter (a separate budget). */
  reserveSend?(username: string, dayKey: string, limit: number): Promise<{ granted: boolean; used: number }>;
  /** A reservation on one command's own counter, separate from the shared pool. */
  reserveScoped?(username: string, dayKey: string, scope: string, limit: number): Promise<{ granted: boolean; used: number }>;
  /** Gives a scoped reservation back when the other ceiling refuses the use. */
  releaseScoped?(username: string, dayKey: string, scope: string): Promise<void>;
  readSendUsage?(username: string, dayKey: string): Promise<number>;
}

/** UTC day key. The bot is a server process; one day is one UTC day. */
export function dayKeyFor(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function usageDocId(username: string, dayKey: string): string {
  return `${username.trim().toLowerCase()}_${dayKey}`;
}

/** Firestore-backed store. Falls back to "no data" when the admin SDK is absent. */
export function firestoreEntitlementStore(): EntitlementStore {
  return {
    async readConfig() {
      const db = await getAdminDb();
      if (!db) return null;
      const snap = await db.collection('adminSettings').doc(ENTITLEMENT_SETTINGS_DOC).get();
      return snap.exists ? snap.data() : null;
    },
    async writeConfig(next) {
      const db = await getAdminDb();
      if (!db) throw new Error('Database unavailable');
      await db.collection('adminSettings').doc(ENTITLEMENT_SETTINGS_DOC).set(next, { merge: false });
    },
    async readUsage(username, dayKey) {
      const db = await getAdminDb();
      if (!db) return 0;
      const snap = await db.collection(ENTITLEMENT_USAGE_COLLECTION).doc(usageDocId(username, dayKey)).get();
      if (!snap.exists) return 0;
      const value = Number(snap.data()?.count);
      return Number.isFinite(value) ? value : 0;
    },
    async reserveUsage(username, dayKey, limit) {
      const db = await getAdminDb();
      if (!db) return { granted: true, used: 0 };
      const ref = db.collection(ENTITLEMENT_USAGE_COLLECTION).doc(usageDocId(username, dayKey));
      return db.runTransaction(async (tx: any) => {
        const snap = await tx.get(ref);
        const used = snap.exists ? Number(snap.data()?.count) || 0 : 0;
        if (used >= limit) return { granted: false, used };
        tx.set(ref, { count: used + 1, username: username.toLowerCase(), day: dayKey }, { merge: true });
        return { granted: true, used: used + 1 };
      });
    },
    async reserveSend(username, dayKey, limit) {
      const db = await getAdminDb();
      if (!db) return { granted: true, used: 0 };
      const ref = db.collection(ENTITLEMENT_USAGE_COLLECTION).doc(usageDocId(username, dayKey));
      return db.runTransaction(async (tx: any) => {
        const snap = await tx.get(ref);
        const used = snap.exists ? Number(snap.data()?.sends) || 0 : 0;
        if (used >= limit) return { granted: false, used };
        tx.set(ref, { sends: used + 1, username: username.toLowerCase(), day: dayKey }, { merge: true });
        return { granted: true, used: used + 1 };
      });
    },
    async reserveScoped(username, dayKey, scope, limit) {
      const db = await getAdminDb();
      if (!db) return { granted: true, used: 0 };
      const ref = db
        .collection(ENTITLEMENT_USAGE_COLLECTION)
        .doc(`${usageDocId(username, dayKey)}_${scope}`);
      return db.runTransaction(async (tx: any) => {
        const snap = await tx.get(ref);
        const used = snap.exists ? Number(snap.data()?.count) || 0 : 0;
        if (used >= limit) return { granted: false, used };
        tx.set(
          ref,
          { count: used + 1, username: username.toLowerCase(), day: dayKey, scope },
          { merge: true }
        );
        return { granted: true, used: used + 1 };
      });
    },
    async releaseScoped(username, dayKey, scope) {
      const db = await getAdminDb();
      if (!db) return;
      const FieldValue = (await import('firebase-admin/firestore')).FieldValue;
      await db
        .collection(ENTITLEMENT_USAGE_COLLECTION)
        .doc(`${usageDocId(username, dayKey)}_${scope}`)
        .set({ count: FieldValue.increment(-1) }, { merge: true });
    },
    async readSendUsage(username, dayKey) {
      const db = await getAdminDb();
      if (!db) return 0;
      const snap = await db.collection(ENTITLEMENT_USAGE_COLLECTION).doc(usageDocId(username, dayKey)).get();
      const value = snap.exists ? Number(snap.data()?.sends) : 0;
      return Number.isFinite(value) ? value : 0;
    },
    async addUsage(username, dayKey, delta) {
      const db = await getAdminDb();
      if (!db) return;
      const FieldValue = (await import('firebase-admin/firestore')).FieldValue;
      await db
        .collection(ENTITLEMENT_USAGE_COLLECTION)
        .doc(usageDocId(username, dayKey))
        .set({ count: FieldValue.increment(delta), username: username.toLowerCase(), day: dayKey }, { merge: true });
    },
  };
}

let activeStore: EntitlementStore | null = null;

/** Tests point this at an in-memory store; production never calls it. */
export function setEntitlementStore(store: EntitlementStore | null): void {
  activeStore = store;
  cachedConfig = null;
  cachedAt = 0;
}

function store(): EntitlementStore {
  if (!activeStore) activeStore = firestoreEntitlementStore();
  return activeStore;
}

// A bot message must not cost a Firestore read for the config every time. 30s is
// short enough that an admin's save is visible almost immediately (and a save
// through this module clears the cache outright).
const CONFIG_TTL_MS = 30_000;
let cachedConfig: EntitlementConfig | null = null;
let cachedAt = 0;

export async function loadEntitlementConfig(options: { fresh?: boolean } = {}): Promise<{
  config: EntitlementConfig;
  /** True when the document could not be read: members keep the legacy full package. */
  degraded: boolean;
}> {
  const now = Date.now();
  if (!options.fresh && cachedConfig && now - cachedAt < CONFIG_TTL_MS) {
    return { config: cachedConfig, degraded: false };
  }
  try {
    const raw = await store().readConfig();
    const config = normalizeEntitlementConfig(raw || emptyEntitlementConfig());
    cachedConfig = config;
    cachedAt = now;
    return { config, degraded: false };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[entitlements] config read failed, members keep the legacy package', err);
    return { config: normalizeEntitlementConfig(emptyEntitlementConfig()), degraded: true };
  }
}

export function invalidateEntitlementCache(): void {
  cachedConfig = null;
  cachedAt = 0;
}

/** What this member's package allows, resolved for one username. */
export async function resolveMemberEntitlements(
  username: string | null | undefined
): Promise<ResolvedEntitlements> {
  const { config } = await loadEntitlementConfig();
  return resolveEntitlements(config, username);
}

/**
 * The chat half of the bot (free text, buttons, logging from the chat) is per package.
 * A package that has not opened it keeps exactly the behaviour the bot has today:
 * the commands answer, and anything else gets the menu.
 */
export async function isChatSurfaceOpen(
  username: string | null | undefined
): Promise<boolean> {
  const entitlements = await resolveMemberEntitlements(username);
  return entitlements.bot.chatSurface === true;
}

export interface BotEntitlementDecision {
  gate: BotGateResult;
  entitlements: ResolvedEntitlements;
  dayKey: string;
}

/**
 * The gate the bot asks before it answers a command. Free commands skip the usage
 * read entirely, so /id and /help never cost a Firestore read.
 */
export async function checkBotCommandEntitlement(
  username: string | null | undefined,
  command: string,
  options: { day?: Date } = {}
): Promise<BotEntitlementDecision> {
  const dayKey = dayKeyFor(options.day);
  const entitlements = await resolveMemberEntitlements(username);
  const probe = gateBotCommand(entitlements, command, 0);

  // The command's own number, or the package default when its field is empty. It is a
  // default, not a shared pool: two commands with the default each get the whole number.
  const commandLimit = entitlements.bot.perCommand?.[probe.canonical] ?? entitlements.bot.dailyMessages;
  // Optional cap on the sum across every metered command. Empty means nothing caps it.
  const ceiling = entitlements.bot.totalCeiling ?? null;

  // Free commands, refused commands, and a package that limits nothing never touch a
  // counter.
  if (!probe.metered || !probe.allowed || (commandLimit === null && ceiling === null)) {
    return { gate: probe, entitlements, dayKey };
  }

  // A package that sets no command field and no cap keeps the single shared budget the
  // bot has always had: one number for the whole day across every metered command. That
  // is what a package saved before these fields existed resolves to, so nothing a member
  // sees today changes until an admin gives a command its own number.
  const commandFields = entitlements.bot.perCommand || ({} as Record<string, number | null>);
  const anyCommandSet = Object.keys(commandFields).some(
    (command) => typeof commandFields[command] === 'number' && commandFields[command] !== null
  );
  const sharedBudget = !anyCommandSet && ceiling === null;

  const who = String(username || '');
  const current = store();
  let granted = true;
  let used = 0;
  let blockedBy: 'command' | 'ceiling' | null = null;

  const takeCeiling = async (): Promise<{ granted: boolean; used: number }> => {
    if (ceiling === null) return { granted: true, used: 0 };
    if (current.reserveUsage) return current.reserveUsage(who, dayKey, ceiling);
    const next = (await current.readUsage(who, dayKey)) + 1;
    if (next > ceiling) return { granted: false, used: next - 1 };
    await current.addUsage(who, dayKey, 1);
    return { granted: true, used: next };
  };

  /** The old single pool: one counter for the day, whatever the command. */
  const takeShared = async (): Promise<{ granted: boolean; used: number }> => {
    if (commandLimit === null) return { granted: true, used: 0 };
    if (current.reserveUsage) return current.reserveUsage(who, dayKey, commandLimit);
    const next = (await current.readUsage(who, dayKey)) + 1;
    if (next > commandLimit) return { granted: false, used: next - 1 };
    await current.addUsage(who, dayKey, 1);
    return { granted: true, used: next };
  };

  const takeCommand = async (): Promise<{ granted: boolean; used: number }> => {
    if (commandLimit === null) return { granted: true, used: 0 };
    if (current.reserveScoped) return current.reserveScoped(who, dayKey, probe.canonical, commandLimit);
    return { granted: true, used: 0 };
  };

  try {
    if (sharedBudget) {
      const shared = await takeShared();
      granted = shared.granted;
      used = shared.used;
      blockedBy = shared.granted ? null : 'command';
    } else {
      // The command's own number goes first: when it refuses, the sum has not been spent,
      // so a member blocked on /pdf has not used up the room the other commands need.
      const scoped = await takeCommand();
      if (!scoped.granted) {
        granted = false;
        blockedBy = 'command';
        used = scoped.used;
      } else {
        const total = await takeCeiling();
        if (!total.granted) {
          granted = false;
          blockedBy = 'ceiling';
          used = total.used;
          // The use did not happen, so its slot goes back.
          if (commandLimit !== null && current.releaseScoped) {
            await current.releaseScoped(who, dayKey, probe.canonical).catch(() => undefined);
          }
        } else {
          used = commandLimit !== null ? scoped.used : total.used;
        }
      }
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[entitlements] usage reservation failed, treating the day as unspent', err);
    granted = true;
    used = 0;
    blockedBy = null;
  }

  // What the member sees is the number that decided: the command's own, or the sum cap.
  const reportingLimit =
    blockedBy === 'command'
      ? (commandLimit as number)
      : blockedBy === 'ceiling'
        ? (ceiling as number)
        : commandLimit !== null && ceiling !== null
          ? Math.min(commandLimit, ceiling)
          : (commandLimit ?? ceiling ?? 0);

  if (!granted) {
    return {
      gate: {
        allowed: false,
        reason: 'quota_exhausted',
        canonical: probe.canonical,
        metered: true,
        limit: reportingLimit,
        used,
        remaining: 0,
      },
      entitlements,
      dayKey,
    };
  }

  return {
    gate: {
      allowed: true,
      canonical: probe.canonical,
      metered: true,
      limit: reportingLimit,
      used,
      remaining: Math.max(0, reportingLimit - used),
    },
    entitlements,
    dayKey,
  };
}

/** How many metered replies this member has spent today (UTC). */
export async function readBotUsageToday(username: string | null | undefined, day: Date = new Date()): Promise<number> {
  if (!username) return 0;
  try {
    return await store().readUsage(String(username), dayKeyFor(day));
  } catch {
    return 0;
  }
}

export interface MemberSendDecision {
  gate: MemberSendGate;
  entitlements: ResolvedEntitlements;
  dayKey: string;
}

/**
 * The gate behind /api/telegram/send for a message the member sends themselves.
 * The counter is the member-send budget, not the reply budget: a member asking the
 * bot for something does not use up their own outbound messages, or the reverse.
 */
export async function checkMemberSendEntitlement(
  username: string | null | undefined,
  options: { day?: Date } = {}
): Promise<MemberSendDecision> {
  const dayKey = dayKeyFor(options.day);
  const entitlements = await resolveMemberEntitlements(username);
  const probe = gateMemberSend(entitlements, 0);
  if (!probe.allowed || entitlements.bot.memberSend.perDay === null) {
    return { gate: probe, entitlements, dayKey };
  }
  const limit = entitlements.bot.memberSend.perDay;
  const who = String(username || '');
  try {
    const current = store();
    if (current.reserveSend) {
      const reservation = await current.reserveSend(who, dayKey, limit);
      return {
        gate: reservation.granted
          ? { allowed: true, limit, used: reservation.used, remaining: Math.max(0, limit - reservation.used) }
          : { allowed: false, reason: 'send_quota_exhausted', limit, used: reservation.used, remaining: 0 },
        entitlements,
        dayKey,
      };
    }
    const used = (await current.readSendUsage?.(who, dayKey) ?? 0) + 1;
    const granted = used <= limit;
    return {
      gate: granted
        ? { allowed: true, limit, used, remaining: Math.max(0, limit - used) }
        : { allowed: false, reason: 'send_quota_exhausted', limit, used, remaining: 0 },
      entitlements,
      dayKey,
    };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[entitlements] send reservation failed, allowing the send', err);
    return { gate: { allowed: true, limit, used: 0, remaining: limit }, entitlements, dayKey };
  }
}

/** Is this bot push part of the member's package? Security/account pushes never ask. */
export async function checkBotNotificationEntitlement(
  username: string | null | undefined,
  kind: GatedNotificationKind
): Promise<{ allowed: boolean; entitlements: ResolvedEntitlements }> {
  const entitlements = await resolveMemberEntitlements(username);
  return { allowed: gateBotNotification(entitlements, kind).allowed, entitlements };
}

export interface EntitlementConfigInput {
  version?: number;
  defaultPackageId?: string;
  packages?: PackageDefinition[];
  globalDisabled?: EntitlementFeature[];
  assignments?: Record<
    string,
    {
      packageId?: string;
      overrides?: any;
      startsAt?: string | null;
      expiresAt?: string | null;
      stoppedAt?: string | null;
      stoppedBy?: string | null;
      stopReason?: string | null;
    }
  >;
}

/**
 * Validates and stores a config sent by the admin panel. Invalid packages are
 * dropped rather than saved half-formed, and an assignment that names a package
 * which is not in the same payload is refused, so the panel cannot strand members
 * on a package that does not exist.
 */
export async function saveEntitlementConfig(
  input: EntitlementConfigInput,
  updatedBy: string
): Promise<{ ok: true; config: EntitlementConfig } | { ok: false; error: string }> {
  const packages = Array.isArray(input.packages)
    ? (input.packages.map(normalizePackage).filter(Boolean) as PackageDefinition[])
    : [];
  const ids = new Set(packages.map((p) => p.id));
  if (ids.size !== packages.length) {
    return { ok: false, error: 'Two packages share the same id.' };
  }
  const defaultPackageId = String(input.defaultPackageId || '').trim();
  if (!defaultPackageId || !ids.has(defaultPackageId)) {
    return { ok: false, error: 'The default package must be one of the saved packages.' };
  }
  const assignments: Record<string, any> = {};
  const rawAssignments = input.assignments && typeof input.assignments === 'object' ? input.assignments : {};
  for (const key of Object.keys(rawAssignments)) {
    const username = String(key || '').trim().toLowerCase();
    const entry = rawAssignments[key];
    if (!username || !entry) continue;
    const packageId = String(entry.packageId || '').trim();
    if (!packageId) continue; // no package named = remove the assignment
    if (!ids.has(packageId)) {
      return { ok: false, error: `The package "${packageId}" assigned to ${username} is not in this save.` };
    }
    const savedAt = new Date().toISOString();
    // A stop is only a stop when it carries the moment it happened: a reason on its own
    // must never end someone's access, so the record is dropped rather than half-stored.
    const stoppedAt = normalizeDate(entry.stoppedAt ?? undefined);
    assignments[username] = {
      packageId,
      overrides: normalizeOverride(entry.overrides),
      updatedAt: savedAt,
      updatedBy,
      // Both optional: a package with no end date behaves exactly as before.
      startsAt: normalizeDate(entry.startsAt ?? undefined),
      expiresAt: normalizeDate(entry.expiresAt ?? undefined),
      ...(stoppedAt
        ? {
            stoppedAt,
            stoppedBy: String(entry.stoppedBy || '').trim() || undefined,
            stopReason: String(entry.stopReason || '').trim().slice(0, STOP_REASON_MAX) || undefined,
          }
        : {}),
    };
  }
  const next = {
    version: Number(input.version) || 0,
    defaultPackageId,
    packages,
    globalDisabled: Array.isArray(input.globalDisabled) ? input.globalDisabled : [],
    assignments,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  // The change log is taken from the stored config before it is replaced. A read that
  // fails (no database, a broken document) means there is nothing trustworthy to
  // compare against, so the save goes through and no audit line is invented.
  const previous = await loadEntitlementConfig({ fresh: true });
  await store().writeConfig(next);
  invalidateEntitlementCache();
  const saved = normalizeEntitlementConfig(next);
  if (!previous.degraded) {
    await writeEntitlementAudit(previous.config, saved, updatedBy);
  }
  return { ok: true, config: saved };
}

/**
 * One activity entry per changed member, plus one for the package list itself. The
 * review screen reads these back as the override log, so the entry has to carry the
 * value before the change, not only after it.
 */
async function writeEntitlementAudit(
  before: EntitlementConfig,
  after: EntitlementConfig,
  actor: string
): Promise<void> {
  try {
    const drafts = diffEntitlementConfig(before, after);
    for (const draft of drafts) {
      await writeActivityLog({
        username: actor,
        action: draft.action,
        details: JSON.stringify({ member: draft.member, changes: draft.changes }),
      });
    }
  } catch (err) {
    // An audit write that fails must not fail the save: the config is already stored,
    // and the panel would otherwise report a save that actually landed as an error.
    // eslint-disable-next-line no-console
    console.error('[entitlements] audit write failed', err);
  }
}

export interface SubscriptionChangeResult {
  ok: boolean;
  config?: EntitlementConfig;
  error?: string;
  /** HTTP status the API should answer with when this failed. */
  status?: number;
}

/**
 * One admin action on one member's subscription: renew, stop or resume.
 *
 * Read, apply, save. The decision itself is the pure function in
 * `src/lib/subscriptionLedger.ts`; this only moves the config through the same
 * `saveEntitlementConfig` every other admin change uses, which is what puts the value
 * before the change into the trail. Saving the whole config (rather than patching one
 * document) keeps the packages and the assignments consistent with each other, exactly
 * as the panel's own save does.
 */
export async function applySubscriptionChange(
  username: string,
  input: { action: SubscriptionAction; months?: number; reason?: string },
  actor: string
): Promise<SubscriptionChangeResult> {
  const previous = await loadEntitlementConfig({ fresh: true });
  if (previous.degraded) {
    // Without a trustworthy read there is nothing to change and no before-value to
    // record, so nothing is written at all.
    return { ok: false, error: 'The stored config could not be read, so nothing was changed.', status: 503 };
  }
  const applied = applySubscriptionAction(previous.config, username, {
    action: input.action,
    months: input.months,
    reason: input.reason,
    actor,
  });
  if (!applied.ok || !applied.config) {
    return { ok: false, error: applied.error || 'The change was refused.', status: 400 };
  }
  const saved = await saveEntitlementConfig(applied.config, actor);
  if ('error' in saved) return { ok: false, error: saved.error, status: 400 };
  return { ok: true, config: saved.config };
}
