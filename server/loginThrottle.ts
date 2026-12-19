/**
 * Durable login throttling and alert coalescing.
 *
 * The old counters lived in a module-level Map, so every serverless instance had
 * its own copy and a cold start reset them. This keeps the same policy (a sliding
 * 15-minute window per account and per IP) in Firestore, which every instance
 * shares. When firebase-admin is not configured the helpers fall back to the
 * in-memory behaviour, so local development still works.
 *
 * Collections written here are server-only: firestore.rules has no match for
 * `loginThrottle`, so the default deny keeps browsers out.
 */
import crypto from 'crypto';
import { getAdminDb } from './firestoreAdmin.js';

// The policy is not fixed here: the admin panel writes it to
// adminSettings/securityConfig (loginMaxAttempts, loginLockoutSeconds) and this module
// reads it, so the panel controls the real lockout. These values are only the fallback
// when that document cannot be read, and they match the shipped defaults (5 attempts,
// 15 minutes) so a database blip cannot quietly weaken the lockout.
export const DEFAULT_MAX_FAILURES_PER_ACCOUNT = 5;
export const DEFAULT_LOCKOUT_SECONDS = 15 * 60;
/** The panel's own floor for the cooldown, and a ceiling so a typo cannot lock for weeks. */
export const MIN_LOCKOUT_SECONDS = 5;
export const MAX_LOCKOUT_SECONDS = 24 * 60 * 60;
/** Per-address failures are capped separately so one shared connection cannot lock a member out. */
export const MIN_FAILURES_PER_IP = 30;

export interface ThrottlePolicy {
  maxFailuresPerAccount: number;
  maxFailuresPerIp: number;
  windowMs: number;
}

/** Read the stored policy and turn it into the numbers the throttle uses. */
export function normalizeThrottlePolicy(raw: any): ThrottlePolicy {
  const attempts = Number(raw?.loginMaxAttempts);
  const seconds = Number(raw?.loginLockoutSeconds);
  const maxFailuresPerAccount =
    Number.isFinite(attempts) && attempts >= 1
      ? Math.min(Math.round(attempts), 20)
      : DEFAULT_MAX_FAILURES_PER_ACCOUNT;
  const lockoutSeconds =
    Number.isFinite(seconds) && seconds >= MIN_LOCKOUT_SECONDS
      ? Math.min(Math.round(seconds), MAX_LOCKOUT_SECONDS)
      : DEFAULT_LOCKOUT_SECONDS;
  return {
    maxFailuresPerAccount,
    maxFailuresPerIp: Math.max(MIN_FAILURES_PER_IP, maxFailuresPerAccount * 3),
    windowMs: lockoutSeconds * 1000,
  };
}

/** Cached so a sign-in does not pay for a settings read every time, short enough that a
 *  panel change takes effect within a minute. */
const POLICY_CACHE_MS = 30 * 1000;
let policyCache: { at: number; policy: ThrottlePolicy } | null = null;
let policyOverride: ThrottlePolicy | null = null;

/** The fixtures pin a policy; production never calls this. */
export function setThrottlePolicyForTest(policy: ThrottlePolicy | null): void {
  policyOverride = policy;
  policyCache = null;
}

export async function readThrottlePolicy(now: number = Date.now()): Promise<ThrottlePolicy> {
  if (policyOverride) return policyOverride;
  if (policyCache && now - policyCache.at < POLICY_CACHE_MS) return policyCache.policy;
  let policy = normalizeThrottlePolicy(null);
  try {
    const db = await getAdminDb();
    if (db) {
      const snap = await db.collection('adminSettings').doc('securityConfig').get();
      if (snap && snap.exists) policy = normalizeThrottlePolicy(snap.data());
    }
  } catch {
    // Keep the documented defaults; a settings read must never block a sign-in.
  }
  policyCache = { at: now, policy };
  return policy;
}

/** At most one "someone tried your password" alert per account in this window. */
const ALERT_COOLDOWN_MS = 15 * 60 * 1000;
/** At most one failed-login audit entry per account in this window. */
const LOG_COOLDOWN_MS = 5 * 60 * 1000;

const COLLECTION = 'loginThrottle';
const MAX_FAILURES_KEPT = 200;

interface ThrottleEntry {
  failures: number[];
  lastAlertAt: number;
  lastLogAt: number;
}

const EMPTY: ThrottleEntry = { failures: [], lastAlertAt: 0, lastLogAt: 0 };

/** Fallback store used only when firebase-admin is unavailable. */
const memoryStore = new Map<string, ThrottleEntry>();

export interface ThrottleState {
  scope: 'account' | 'ip';
  retryAfterSeconds: number;
}

function docIdFor(key: string): string {
  const hash = crypto.createHash('sha256').update(key).digest('hex').slice(0, 40);
  return key.startsWith('ip:') ? `ip_${hash}` : `acct_${hash}`;
}

function pruneFailures(failures: number[], now: number, windowMs: number): number[] {
  const kept = (Array.isArray(failures) ? failures : []).filter(
    (at) => typeof at === 'number' && Number.isFinite(at) && now - at < windowMs
  );
  return kept.length > MAX_FAILURES_KEPT ? kept.slice(-MAX_FAILURES_KEPT) : kept;
}

function readMemory(key: string, now: number, windowMs: number): ThrottleEntry {
  const entry = memoryStore.get(key) || EMPTY;
  const pruned: ThrottleEntry = {
    failures: pruneFailures(entry.failures, now, windowMs),
    lastAlertAt: entry.lastAlertAt || 0,
    lastLogAt: entry.lastLogAt || 0,
  };
  if (pruned.failures.length) memoryStore.set(key, pruned);
  else memoryStore.delete(key);
  return pruned;
}

/**
 * Read-modify-write one throttle document. A transaction keeps two instances from
 * overwriting each other's count, which is the whole point of moving it to the DB.
 */
async function updateEntry(
  key: string,
  now: number,
  mutate: (entry: ThrottleEntry) => ThrottleEntry,
  windowMs: number
): Promise<ThrottleEntry> {
  const db = await getAdminDb();
  if (!db) {
    const next = mutate(readMemory(key, now, windowMs));
    // Store the result either way: a cleared entry has to actually disappear, otherwise a
    // successful sign-in would leave the old failures in place in this fallback mode.
    if (next.failures.length || next.lastAlertAt || next.lastLogAt) memoryStore.set(key, next);
    else memoryStore.delete(key);
    return next;
  }

  const ref = db.collection(COLLECTION).doc(docIdFor(key));
  try {
    return await db.runTransaction(async (tx: any) => {
      const snap = await tx.get(ref);
      const raw = (snap.exists && snap.data()) || {};
      const current: ThrottleEntry = {
        failures: pruneFailures(raw.failures, now, windowMs),
        lastAlertAt: Number(raw.lastAlertAt) || 0,
        lastLogAt: Number(raw.lastLogAt) || 0,
      };
      const next = mutate(current);
      tx.set(
        ref,
        {
          failures: next.failures,
          lastAlertAt: next.lastAlertAt,
          lastLogAt: next.lastLogAt,
          updatedAt: new Date(now).toISOString(),
        },
        { merge: true }
      );
      return next;
    });
  } catch (err) {
    // Never let a throttle bookkeeping failure block a sign-in.
    // eslint-disable-next-line no-console
    console.error('[login-throttle] database write failed, using the in-memory counter', err);
    const next = mutate(readMemory(key, now, windowMs));
    memoryStore.set(key, next);
    return next;
  }
}

/** Null when the caller may try a password; otherwise how long they must wait. */
export async function getThrottleState(
  accountKey: string,
  ipKey: string,
  now: number = Date.now()
): Promise<ThrottleState | null> {
  const policy = await readThrottlePolicy(now);
  const [account, ip] = await Promise.all([
    updateEntry(accountKey, now, (entry) => entry, policy.windowMs),
    updateEntry(ipKey, now, (entry) => entry, policy.windowMs),
  ]);

  const accountBlocked = account.failures.length >= policy.maxFailuresPerAccount;
  const ipBlocked = ip.failures.length >= policy.maxFailuresPerIp;
  if (!accountBlocked && !ipBlocked) return null;

  const relevant = accountBlocked ? account.failures : ip.failures;
  const oldest = relevant[0] || now;
  return {
    scope: accountBlocked ? 'account' : 'ip',
    retryAfterSeconds: Math.max(1, Math.ceil((policy.windowMs - (now - oldest)) / 1000)),
  };
}

export async function recordLoginFailure(
  accountKey: string,
  ipKey: string,
  now: number = Date.now()
): Promise<void> {
  const policy = await readThrottlePolicy(now);
  await Promise.all([
    updateEntry(accountKey, now, (entry) => ({ ...entry, failures: [...entry.failures, now] }), policy.windowMs),
    updateEntry(ipKey, now, (entry) => ({ ...entry, failures: [...entry.failures, now] }), policy.windowMs),
  ]);
}

export async function clearLoginFailures(
  accountKey: string,
  ipKey: string,
  now: number = Date.now()
): Promise<void> {
  const policy = await readThrottlePolicy(now);
  await Promise.all([
    updateEntry(accountKey, now, () => ({ ...EMPTY }), policy.windowMs),
    updateEntry(ipKey, now, () => ({ ...EMPTY }), policy.windowMs),
  ]);
}

/**
 * True when this failure should notify the account holder. Coalesced per account so
 * an attacker cannot flood the owner's Telegram by hammering the login form.
 */
export async function claimFailureAlert(
  accountKey: string,
  now: number = Date.now()
): Promise<boolean> {
  const policy = await readThrottlePolicy(now);
  let claimed = false;
  await updateEntry(
    accountKey,
    now,
    (entry) => {
      if (entry.lastAlertAt && now - entry.lastAlertAt < ALERT_COOLDOWN_MS) return entry;
      claimed = true;
      return { ...entry, lastAlertAt: now };
    },
    policy.windowMs
  );
  return claimed;
}

/** True when this failure should also be written to the audit trail (rate-limited). */
export async function claimFailureLog(
  accountKey: string,
  now: number = Date.now()
): Promise<boolean> {
  const policy = await readThrottlePolicy(now);
  let claimed = false;
  await updateEntry(
    accountKey,
    now,
    (entry) => {
      if (entry.lastLogAt && now - entry.lastLogAt < LOG_COOLDOWN_MS) return entry;
      claimed = true;
      return { ...entry, lastLogAt: now };
    },
    policy.windowMs
  );
  return claimed;
}
