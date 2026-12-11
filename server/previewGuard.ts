/**
 * Fail-closed data isolation for preview deployments.
 *
 * The client config and the server REST fallbacks both default to the production
 * Firebase project. A preview deployment that is not explicitly pointed at a
 * disposable project would therefore read (and, through the admin SDK, write)
 * live gym data. This guard makes the safe answer the default: on a Vercel
 * preview, anything that resolves to the production project is treated as
 * unavailable instead of trusted.
 *
 * Set FIREBASE_PROJECT_ID (and the client override VITE_FIREBASE_CONFIG_JSON) to
 * a disposable project to let a preview use real data. Set PREVIEW_DATA_LOCK=1
 * to force the lock regardless of the project id.
 */
export const PRODUCTION_FIREBASE_PROJECT = 'gym-workout-d621e';

export function isPreviewDeployment(): boolean {
  return (process.env.VERCEL_ENV || '').trim() === 'preview';
}

export function firebaseProjectId(): string {
  return (
    (process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || '').trim() ||
    PRODUCTION_FIREBASE_PROJECT
  );
}

export function previewDataLocked(): boolean {
  if ((process.env.PREVIEW_DATA_LOCK || '').trim() === '1') return true;
  if (!isPreviewDeployment()) return false;
  return firebaseProjectId() === PRODUCTION_FIREBASE_PROJECT;
}
