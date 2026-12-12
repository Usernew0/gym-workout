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

export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_MAX_FAILURES_PER_ACCOUNT = 10;
export const LOGIN_MAX_FAILURES_PER_IP = 30;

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

/** Removes the counters for one account and one IP. Test fixtures use this to leave no trace. */
export async function clearLoginThrottle(username: string, ip = 'unknown'): Promise<void> {
  const db = await getAdminDb();
  const keys = [`acct:${String(username).trim().toLowerCase()}`, `ip:${String(ip).slice(0, 64)}`];
  if (!db) {
    for (const key of keys) memoryStore.delete(key);
    return;
  }
  for (const key of keys) {
    memoryStore.delete(key);
    await db.collection(COLLECTION).doc(docIdFor(key)).delete().catch(() => {});
  }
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

function pruneFailures(failures: number[], now: number): number[] {
  const kept = (Array.isArray(failures) ? failures : []).filter(
    (at) => typeof at === 'number' && Number.isFinite(at) && now - at < LOGIN_WINDOW_MS
  );
  return kept.length > MAX_FAILURES_KEPT ? kept.slice(-MAX_FAILURES_KEPT) : kept;
}

function readMemory(key: string, now: number): ThrottleEntry {
  const entry = memoryStore.get(key) || EMPTY;
  const pruned: ThrottleEntry = {
    failures: pruneFailures(entry.failures, now),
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
  mutate: (entry: ThrottleEntry) => ThrottleEntry
): Promise<ThrottleEntry> {
  const db = await getAdminDb();
  if (!db) {
    const next = mutate(readMemory(key, now));
    if (next.failures.length || next.lastAlertAt || next.lastLogAt) memoryStore.set(key, next);
    return next;
  }

  const ref = db.collection(COLLECTION).doc(docIdFor(key));
  try {
    return await db.runTransaction(async (tx: any) => {
      const snap = await tx.get(ref);
      const raw = (snap.exists && snap.data()) || {};
      const current: ThrottleEntry = {
        failures: pruneFailures(raw.failures, now),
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
    const next = mutate(readMemory(key, now));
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
  const [account, ip] = await Promise.all([
    updateEntry(accountKey, now, (entry) => entry),
    updateEntry(ipKey, now, (entry) => entry),
  ]);

  const accountBlocked = account.failures.length >= LOGIN_MAX_FAILURES_PER_ACCOUNT;
  const ipBlocked = ip.failures.length >= LOGIN_MAX_FAILURES_PER_IP;
  if (!accountBlocked && !ipBlocked) return null;

  const relevant = accountBlocked ? account.failures : ip.failures;
  const oldest = relevant[0] || now;
  return {
    scope: accountBlocked ? 'account' : 'ip',
    retryAfterSeconds: Math.max(1, Math.ceil((LOGIN_WINDOW_MS - (now - oldest)) / 1000)),
  };
}

export async function recordLoginFailure(
  accountKey: string,
  ipKey: string,
  now: number = Date.now()
): Promise<void> {
  await Promise.all([
    updateEntry(accountKey, now, (entry) => ({ ...entry, failures: [...entry.failures, now] })),
    updateEntry(ipKey, now, (entry) => ({ ...entry, failures: [...entry.failures, now] })),
  ]);
}

export async function clearLoginFailures(
  accountKey: string,
  ipKey: string,
  now: number = Date.now()
): Promise<void> {
  await Promise.all([
    updateEntry(accountKey, now, () => ({ ...EMPTY })),
    updateEntry(ipKey, now, () => ({ ...EMPTY })),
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
  let claimed = false;
  await updateEntry(accountKey, now, (entry) => {
    if (entry.lastAlertAt && now - entry.lastAlertAt < ALERT_COOLDOWN_MS) return entry;
    claimed = true;
    return { ...entry, lastAlertAt: now };
  });
  return claimed;
}

/** True when this failure should also be written to the audit trail (rate-limited). */
export async function claimFailureLog(
  accountKey: string,
  now: number = Date.now()
): Promise<boolean> {
  let claimed = false;
  await updateEntry(accountKey, now, (entry) => {
    if (entry.lastLogAt && now - entry.lastLogAt < LOG_COOLDOWN_MS) return entry;
    claimed = true;
    return { ...entry, lastLogAt: now };
  });
  return claimed;
}
