/**
 * How many documents each Firestore collection the app uses actually holds.
 *
 * The diagnostics section could only ever speak about Supabase: its grid inspects the five
 * PostgreSQL tables, and the sync rows name four Firestore collections. Everything added this
 * month (free sessions, the exercise aliases, the member-readable settings mirror) was invisible
 * to it, and so was every collection no browser rule opens at all.
 *
 * This answers the Firestore half. It runs with the admin SDK, so a collection the rules keep
 * shut to browsers (userAccounts, user_secrets, the telegram bookkeeping) is counted like any
 * other, and a collection that does not exist yet reads as zero rather than as an error.
 *
 * One aggregation per collection: Firestore bills a count query as one read per thousand
 * matched documents, so the whole list is cheaper than opening one plan.
 */
import { requireAuth } from './security.js';
import { getAdminDb } from './firestoreAdmin.js';

export interface CollectionHealthSpec {
  /** The Firestore collection id, exactly as the rules and the app name it. */
  name: string;
  /** Translation key for the row's label, so the panel shows it in the panel's language. */
  labelKey: string;
  /** Where the collection stands relative to a browser: no rule opens it, or members read it. */
  access: 'member' | 'admin' | 'server';
}

/**
 * Every collection the app reads or writes.
 *
 * Keep this in step with `firestore.rules`: scripts/db-health-proof.ts fails when a collection the
 * rules name is missing here, and when a name here is not a collection the code touches.
 */
export const FIRESTORE_COLLECTIONS: CollectionHealthSpec[] = [
  { name: 'userAccounts', labelKey: 'db.coll.userAccounts', access: 'member' },
  { name: 'adminSettings', labelKey: 'db.coll.adminSettings', access: 'admin' },
  { name: 'publicSettings', labelKey: 'db.coll.publicSettings', access: 'member' },
  { name: 'workoutPlans', labelKey: 'db.coll.workoutPlans', access: 'member' },
  { name: 'freeSessions', labelKey: 'db.coll.freeSessions', access: 'member' },
  { name: 'exerciseAliases', labelKey: 'db.coll.exerciseAliases', access: 'member' },
  { name: 'exerciseCatalogue', labelKey: 'db.coll.exerciseCatalogue', access: 'member' },
  { name: 'activityLogs', labelKey: 'db.coll.activityLogs', access: 'admin' },
  { name: 'user_secrets', labelKey: 'db.coll.userSecrets', access: 'server' },
  { name: 'entitlementUsage', labelKey: 'db.coll.entitlementUsage', access: 'server' },
  { name: 'telegramUpdates', labelKey: 'db.coll.telegramUpdates', access: 'server' },
  { name: 'telegramRateLimits', labelKey: 'db.coll.telegramRateLimits', access: 'server' },
  { name: 'telegramWebhookState', labelKey: 'db.coll.telegramWebhookState', access: 'server' },
  { name: '_connection_test_metadata_', labelKey: 'db.coll.connectionTest', access: 'member' },
  { name: 'seo_settings', labelKey: 'db.coll.seo_settings', access: 'server' },
];

export interface CollectionHealthRow {
  collection: string;
  labelKey: string;
  access: CollectionHealthSpec['access'];
  count: number | null;
  status: 'active' | 'error';
  error?: string;
}

export async function handleDbHealth(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }
  const claims = requireAuth(req, res, { admin: true });
  if (!claims) return;

  const db = await getAdminDb();
  if (!db) {
    // The panel keeps working without this: it says so instead of showing zeros that look real.
    return res.status(503).json({
      success: false,
      error: 'Firestore admin credentials are not configured on the server.',
      checkedAt: new Date().toISOString(),
      collections: [],
    });
  }

  const collections: CollectionHealthRow[] = await Promise.all(
    FIRESTORE_COLLECTIONS.map(async (spec) => {
      try {
        const snapshot = await db.collection(spec.name).count().get();
        return {
          collection: spec.name,
          labelKey: spec.labelKey,
          access: spec.access,
          count: Number(snapshot.data().count) || 0,
          status: 'active' as const,
        };
      } catch (err: any) {
        return {
          collection: spec.name,
          labelKey: spec.labelKey,
          access: spec.access,
          count: null,
          status: 'error' as const,
          error: String(err?.message || err).slice(0, 200),
        };
      }
    })
  );

  return res.status(200).json({
    success: true,
    checkedAt: new Date().toISOString(),
    collections,
  });
}
