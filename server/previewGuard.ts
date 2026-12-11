/**
 * PREVIEW-ONLY BRANCH: HARD DATA LOCK. Do not merge this commit to main.
 *
 * Fail-closed data isolation for preview deployments.
 *
 * The client config and the server REST fallbacks both default to the production
 * Firebase project. A preview deployment that is not explicitly pointed at a
 * disposable project would therefore read (and, through the admin SDK, write)
 * live gym data. This guard makes the safe answer the default: on a Vercel
 * preview, anything that resolves to the production project is treated as
 * unavailable instead of trusted.
 *
 * The lock is compiled in: PREVIEW_HARD_LOCK is a source constant, so no
 * environment variable, inherited or set, can turn it off. The env checks below
 * only widen it. A preview that needs real data would need a different build,
 * not a setting.
 */
export const PREVIEW_HARD_LOCK = true;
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
  if (PREVIEW_HARD_LOCK) return true;
  if ((process.env.PREVIEW_DATA_LOCK || '').trim() === '1') return true;
  if (!isPreviewDeployment()) return false;
  return firebaseProjectId() === PRODUCTION_FIREBASE_PROJECT;
}
