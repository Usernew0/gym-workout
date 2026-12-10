/**
 * One durable rate limiter for the API functions.
 *
 * Every bucket is a fixed window counted in Firestore, so the limit is shared by
 * all serverless instances instead of being reset by each cold start. Auth routes
 * get a much tighter bucket than the data routes. Without firebase-admin the
 * limiter falls back to per-instance memory, which is weaker but never fails open
 * into an unlimited path.
 */
import crypto from 'crypto';
import { getAdminDb } from './firestoreAdmin.js';
import { getClientIp } from './security.js';

const COLLECTION = 'apiRateLimits';

interface BucketConfig {
  /** Requests allowed inside one window. */
  limit: number;
  /** Window length in seconds. */
  windowSeconds: number;
}

export const BUCKETS = {
  /** Sign-in, 2FA and password routes: the brute-force surface. */
  auth: { limit: 30, windowSeconds: 5 * 60 },
  /** The data proxy, called by most screens. */
  data: { limit: 240, windowSeconds: 5 * 60 },
  /** Telegram sends, already capped per chat; this is the per-caller ceiling. */
  telegram: { limit: 90, windowSeconds: 5 * 60 },
  /** Admin settings and account writes. */
  admin: { limit: 120, windowSeconds: 5 * 60 },
} satisfies Record<string, BucketConfig>;

export type BucketName = keyof typeof BUCKETS;

interface MemoryCounter {
  windowStart: number;
  count: number;
}

const memoryCounters = new Map<string, MemoryCounter>();

function bucketKey(bucket: BucketName, identity: string): string {
  const hash = crypto.createHash('sha256').update(`${bucket}:${identity}`).digest('hex').slice(0, 40);
  return `${bucket}_${hash}`;
}

function memoryHit(bucket: BucketName, identity: string, now: number, cfg: BucketConfig) {
  const key = bucketKey(bucket, identity);
  const windowMs = cfg.windowSeconds * 1000;
  const windowStart = Math.floor(now / windowMs) * windowMs;
  const current = memoryCounters.get(key);
  const counter: MemoryCounter =
    current && current.windowStart === windowStart ? current : { windowStart, count: 0 };
  counter.count += 1;
  memoryCounters.set(key, counter);
  if (memoryCounters.size > 5000) {
    for (const [k, v] of memoryCounters) {
      if (now - v.windowStart >= windowMs) memoryCounters.delete(k);
      if (memoryCounters.size <= 4000) break;
    }
  }
  return {
    allowed: counter.count <= cfg.limit,
    remaining: Math.max(0, cfg.limit - counter.count),
    retryAfterSeconds: Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000)),
  };
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Count one request against `bucket` for this caller.
 * `identity` defaults to the caller IP; pass something else when the caller is known.
 */
export async function hitRateLimit(
  bucket: BucketName,
  identity: string,
  now: number = Date.now()
): Promise<RateLimitResult> {
  const cfg = BUCKETS[bucket];
  const cleanIdentity = String(identity || 'unknown').slice(0, 120);
  const db = await getAdminDb();
  if (!db) return memoryHit(bucket, cleanIdentity, now, cfg);

  const windowMs = cfg.windowSeconds * 1000;
  const windowStart = Math.floor(now / windowMs) * windowMs;
  const ref = db
    .collection(COLLECTION)
    .doc(`${bucketKey(bucket, cleanIdentity)}_${windowStart}`);

  try {
    const count = await db.runTransaction(async (tx: any) => {
      const snap = await tx.get(ref);
      const current = snap.exists ? Number(snap.data()?.count) || 0 : 0;
      const next = current + 1;
      tx.set(
        ref,
        {
          bucket,
          windowStart,
          count: next,
          // Firestore TTL can be pointed at this field to expire old windows.
          expireAt: new Date(windowStart + windowMs * 2).toISOString(),
        },
        { merge: true }
      );
      return next;
    });
    return {
      allowed: count <= cfg.limit,
      remaining: Math.max(0, cfg.limit - count),
      retryAfterSeconds: Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000)),
    };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[rate-limit] database counter failed, using the in-memory counter', err);
    return memoryHit(bucket, cleanIdentity, now, cfg);
  }
}

/**
 * Applies the bucket to a Vercel handler request. Returns false after writing the
 * 429, so the caller only has to `if (!allowed) return;`.
 */
export async function enforceRateLimit(
  req: any,
  res: any,
  bucket: BucketName,
  identity?: string
): Promise<boolean> {
  const who = identity || getClientIp(req);
  const result = await hitRateLimit(bucket, who);
  if (result.allowed) return true;
  res.setHeader?.('Retry-After', String(result.retryAfterSeconds));
  res.status(429).json({
    success: false,
    error: 'Too many requests. Try again in a moment.',
    retryAfterSeconds: result.retryAfterSeconds,
  });
  return false;
}
