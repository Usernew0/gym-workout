/**
 * Lazy firebase-admin bootstrap. Works the same on Express and Vercel.
 *
 * Env (optional, but required before the Phase 2 Firestore rules are published):
 *   FIREBASE_SERVICE_ACCOUNT_JSON  - the service account JSON, raw or base64 encoded.
 *
 * When it is not set, every helper returns null and callers fall back to the
 * old behaviour (public REST reads). Nothing here ever throws to the caller.
 */
import { previewDataLocked, serviceAccountAllowed } from './previewGuard.js';

let initPromise: Promise<{ db: any; auth: any } | null> | null = null;

function parseServiceAccount(): Record<string, any> | null {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  try {
    const text = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    const json = JSON.parse(text);
    if (json && typeof json.private_key === 'string') {
      json.private_key = json.private_key.replace(/\\n/g, '\n');
    }
    return json;
  } catch {
    // eslint-disable-next-line no-console
    console.error('[firebase-admin] FIREBASE_SERVICE_ACCOUNT_JSON is set but could not be parsed');
    return null;
  }
}

async function init(): Promise<{ db: any; auth: any } | null> {
  if (previewDataLocked()) {
    // A preview must never reach the production project, even if a service
    // account was scoped to every environment by mistake.
    console.warn('[firebase-admin] preview deployment locked out of production data');
    return null;
  }
  const sa = parseServiceAccount();
  if (!sa) return null;
  if (!serviceAccountAllowed(String(sa.project_id || ''))) {
    // An inherited service account for a project the preview is not allowed to
    // use is refused here, not trusted because it parsed.
    console.warn('[firebase-admin] service account project is not allowlisted for previews');
    return null;
  }
  try {
    const appMod: any = await import('firebase-admin/app');
    const fsMod: any = await import('firebase-admin/firestore');
    const authMod: any = await import('firebase-admin/auth');
    const app = appMod.getApps().length
      ? appMod.getApps()[0]
      : appMod.initializeApp({ credential: appMod.cert(sa) });
    const db = fsMod.getFirestore(app);
    try {
      db.settings({ ignoreUndefinedProperties: true });
    } catch {
      // settings can only be called once per instance
    }
    return { db, auth: authMod.getAuth(app) };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[firebase-admin] init failed', err);
    return null;
  }
}

export function getFirebaseAdmin(): Promise<{ db: any; auth: any } | null> {
  if (!initPromise) initPromise = init();
  return initPromise;
}

export async function getAdminDb(): Promise<any | null> {
  return (await getFirebaseAdmin())?.db ?? null;
}
