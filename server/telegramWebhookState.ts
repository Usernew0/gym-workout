/**
 * Durable-ish state for the Telegram webhook: update_id dedupe, a per-chat rate
 * limit, and the flag that says the webhook has been registered with a secret.
 *
 * Firestore (via firebase-admin) is the real store. When the admin SDK is not
 * configured the helpers fall back to an in-process Map, which still catches the
 * common retry that lands on the same warm serverless instance, and logs once so
 * the gap is visible instead of silent.
 *
 * Cost per update: one create (dedupe) + one read and at most one write (rate).
 */
import { getAdminDb } from './firestoreAdmin.js';

const UPDATE_COLLECTION = 'telegramUpdates';
const RATE_COLLECTION = 'telegramRateLimits';
const STATE_COLLECTION = 'telegramWebhookState';

/** Commands that mean "this person is asking to be linked". */
const CONFIRM_COMMANDS = new Set(['start', 'confirm', 'access', 'verify', 'id', 'chatid']);

export interface CapturedTelegramSender {
  chatId: string;
  username: string;
  firstName: string;
  text: string;
  date: number;
  timestamp: string;
  isConfirmedCommand: boolean;
}
const STATE_DOC = 'state';

/** Telegram retries for about a day; anything older is not worth remembering. */
const UPDATE_RETENTION_MS = 24 * 60 * 60 * 1000;
const RATE_WINDOW_MS = 60 * 1000;
const MEMORY_MAX_ENTRIES = 500;
const ARMED_CACHE_MS = 60 * 1000;

/** Commands per chat per minute before the bot answers with a short notice. */
export const TELEGRAM_RATE_LIMIT_PER_MINUTE = 20;

export type TelegramWebhookBackend = 'firestore' | 'memory' | 'none';

let warnedAboutMemory = false;
function warnMemoryFallback(what: string) {
  if (warnedAboutMemory) return;
  warnedAboutMemory = true;
  // eslint-disable-next-line no-console
  console.warn(
    `[telegram-webhook] FIREBASE_SERVICE_ACCOUNT_JSON is not usable, so ${what} falls back to in-process memory. ` +
      'Retries that land on another serverless instance will not be deduplicated.'
  );
}

async function adminDb(): Promise<any | null> {
  try {
    return await getAdminDb();
  } catch {
    return null;
  }
}

// ---------- update_id dedupe ----------
const memoryUpdates = new Map<string, number>();

function pruneMemoryUpdates(now: number) {
  if (memoryUpdates.size <= MEMORY_MAX_ENTRIES) return;
  for (const [key, at] of memoryUpdates) {
    if (now - at > UPDATE_RETENTION_MS || memoryUpdates.size > MEMORY_MAX_ENTRIES) memoryUpdates.delete(key);
    if (memoryUpdates.size <= MEMORY_MAX_ENTRIES) break;
  }
}

/**
 * Sender details captured from the update itself, so the admin panel can show a
 * chat id for a member who has messaged the bot without ever polling Telegram.
 */
export interface TelegramUpdateSender {
  username?: string;
  firstName?: string;
  text?: string;
  messageAt?: number;
}

/**
 * Atomically claims an update. `first` is false when this update_id was already
 * handled, which is what stops a Telegram retry from producing a second reply.
 * The sender details ride along on the same write so chat-id discovery never has
 * to call getUpdates (which Telegram refuses while a webhook is registered).
 */
export async function claimTelegramUpdate(
  updateId: number,
  chatId: string,
  sender?: TelegramUpdateSender
): Promise<{ first: boolean; backend: TelegramWebhookBackend }> {
  const docId = String(updateId);
  const db = await adminDb();
  if (db) {
    try {
      const now = Date.now();
      await db.collection(UPDATE_COLLECTION).doc(docId).create({
        updateId,
        chatId,
        username: sender?.username ? String(sender.username).replace(/^@/, '').toLowerCase() : '',
        firstName: sender?.firstName ? String(sender.firstName).slice(0, 128) : '',
        text: sender?.text ? String(sender.text).slice(0, 512) : '',
        messageAt: Number(sender?.messageAt || 0) || Math.floor(now / 1000),
        receivedAt: new Date(now),
        expireAt: new Date(now + UPDATE_RETENTION_MS),
      });
      return { first: true, backend: 'firestore' };
    } catch (err: any) {
      const code = err?.code;
      const message = String(err?.message || '');
      if (code === 6 || code === 'already-exists' || /already exists/i.test(message)) {
        return { first: false, backend: 'firestore' };
      }
      // eslint-disable-next-line no-console
      console.warn('[telegram-webhook] dedupe write failed, using memory for this update:', message || err);
    }
  } else {
    warnMemoryFallback('update_id dedupe');
  }

  const now = Date.now();
  pruneMemoryUpdates(now);
  const seenAt = memoryUpdates.get(docId);
  if (seenAt !== undefined && now - seenAt < UPDATE_RETENTION_MS) {
    return { first: false, backend: 'memory' };
  }
  memoryUpdates.set(docId, now);
  return { first: true, backend: 'memory' };
}

/**
 * Distinct senders seen in the last day, newest message per chat. This replaces
 * the old getUpdates polling path: with a webhook registered Telegram answers
 * getUpdates with a 409, and the old workaround deleted the webhook.
 */
export async function listRecentTelegramSenders(limit = 200): Promise<CapturedTelegramSender[]> {
  const db = await adminDb();
  if (!db) return [];
  try {
    const snap = await db
      .collection(UPDATE_COLLECTION)
      .orderBy('receivedAt', 'desc')
      .limit(Math.min(Math.max(1, limit), 500))
      .get();
    const byChat = new Map<string, CapturedTelegramSender>();
    snap.forEach((doc: any) => {
      const data = doc.data() || {};
      const chatId = String(data.chatId || '');
      if (!chatId || byChat.has(chatId)) return;
      const rawUser = String(data.username || '').replace(/^@/, '');
      const text = String(data.text || '');
      const firstWord =
        text.toLowerCase().split(/\s+/)[0]?.replace(/^\/+/, '').split('@')[0] || '';
      const receivedAt = data.receivedAt;
      const receivedMs =
        typeof receivedAt?.toMillis === 'function'
          ? receivedAt.toMillis()
          : typeof receivedAt === 'number'
            ? receivedAt
            : Date.now();
      byChat.set(chatId, {
        chatId,
        username: rawUser ? `@${rawUser.toLowerCase()}` : '',
        firstName: String(data.firstName || ''),
        text,
        date: Number(data.messageAt || 0) || Math.floor(receivedMs / 1000),
        timestamp: new Date(receivedMs).toISOString(),
        isConfirmedCommand: CONFIRM_COMMANDS.has(firstWord),
      });
    });
    return Array.from(byChat.values());
  } catch (err: any) {
    // eslint-disable-next-line no-console
    console.warn('[telegram-webhook] sender list read failed:', err?.message || err);
    return [];
  }
}

// ---------- per-chat rate limit ----------
const memoryRate = new Map<string, { windowStart: number; count: number; notified: boolean }>();

/**
 * Counts one message for this chat. `notify` is true only on the first blocked
 * message of a window, so a flooding chat gets one notice instead of a storm.
 */
export async function checkTelegramChatRate(
  chatId: string,
  limit: number = TELEGRAM_RATE_LIMIT_PER_MINUTE,
  windowMs: number = RATE_WINDOW_MS
): Promise<{ allowed: boolean; notify: boolean; backend: TelegramWebhookBackend }> {
  const now = Date.now();
  const db = await adminDb();
  if (db) {
    try {
      const ref = db.collection(RATE_COLLECTION).doc(String(chatId));
      const snap = await ref.get();
      const data = (snap.exists && snap.data()) || {};
      let windowStart = Number(data.windowStart || 0);
      let count = Number(data.count || 0);
      let notified = Boolean(data.notified);
      if (!windowStart || now - windowStart >= windowMs) {
        windowStart = now;
        count = 0;
        notified = false;
      }
      count += 1;
      const allowed = count <= limit;
      let notify = false;
      if (!allowed && !notified) {
        notify = true;
        notified = true;
      }
      if (allowed || notify) {
        await ref.set(
          {
            chatId: String(chatId),
            windowStart,
            count,
            notified,
            updatedAt: new Date(now),
            expireAt: new Date(now + UPDATE_RETENTION_MS),
          },
          { merge: true }
        );
      }
      return { allowed, notify, backend: 'firestore' };
    } catch (err: any) {
      // eslint-disable-next-line no-console
      console.warn('[telegram-webhook] rate limit read failed, using memory:', err?.message || err);
    }
  } else {
    warnMemoryFallback('the per-chat rate limit');
  }

  if (memoryRate.size > MEMORY_MAX_ENTRIES) memoryRate.clear();
  let entry = memoryRate.get(String(chatId));
  if (!entry || now - entry.windowStart >= windowMs) {
    entry = { windowStart: now, count: 0, notified: false };
  }
  entry.count += 1;
  const allowed = entry.count <= limit;
  let notify = false;
  if (!allowed && !entry.notified) {
    notify = true;
    entry.notified = true;
  }
  memoryRate.set(String(chatId), entry);
  return { allowed, notify, backend: 'memory' };
}

// ---------- secret-enabled registration flag ----------
let armedCache: { value: boolean; at: number } | null = null;

/**
 * True once at least one delivery arrived with a valid secret header, which can
 * only happen when the webhook was registered with a secret_token. Until then
 * the handler keeps the pre-existing behaviour so a deploy can never take the
 * bot offline.
 */
export async function isWebhookSecretArmed(): Promise<boolean> {
  if (armedCache && Date.now() - armedCache.at < ARMED_CACHE_MS) return armedCache.value;
  const db = await adminDb();
  if (!db) return false;
  try {
    const snap = await db.collection(STATE_COLLECTION).doc(STATE_DOC).get();
    const value = Boolean(snap.exists && snap.data()?.secretConfirmed);
    armedCache = { value, at: Date.now() };
    return value;
  } catch {
    return false;
  }
}

/** Records that a secret-enabled registration is live. Cheap: one write, then cached. */
export async function armWebhookSecret(): Promise<boolean> {
  if (armedCache && armedCache.value && Date.now() - armedCache.at < ARMED_CACHE_MS) return true;
  const db = await adminDb();
  if (!db) return false;
  try {
    await db
      .collection(STATE_COLLECTION)
      .doc(STATE_DOC)
      .set({ secretConfirmed: true, confirmedAt: new Date() }, { merge: true });
    armedCache = { value: true, at: Date.now() };
    return true;
  } catch {
    return false;
  }
}
