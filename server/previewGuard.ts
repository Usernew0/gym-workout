/**
 * Fail-closed data isolation for preview deployments.
 *
 * The rule is one sentence: this build may only talk to a backend named in
 * src/lib/previewPolicy.ts. Everything else, including the production project,
 * is treated as unavailable. There is no environment variable, inherited or
 * set, and no platform flag that can widen it, because the decision never reads
 * one. Changing what this build may reach is a reviewed source change.
 *
 * Consequence, deliberate: this branch is preview-only. It locks production too,
 * so it must never be merged to main as-is.
 */
import {
  PREVIEW_ALLOWED_FIREBASE_PROJECTS,
  PREVIEW_ALLOWED_SUPABASE_URLS,
  PREVIEW_ALLOW_TELEGRAM,
  PRODUCTION_FIREBASE_PROJECT,
  isAllowedProject,
  isAllowedSupabaseUrl,
} from '../src/lib/previewPolicy.js';

export { PRODUCTION_FIREBASE_PROJECT };

export function isPreviewDeployment(): boolean {
  // Informational only: the lock below never depends on it.
  return (process.env.VERCEL_ENV || '').trim() === 'preview';
}

export function firebaseProjectId(): string {
  return (
    (process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || '').trim() ||
    PRODUCTION_FIREBASE_PROJECT
  );
}

export function projectAllowed(projectId: string, allowed: string[] = PREVIEW_ALLOWED_FIREBASE_PROJECTS): boolean {
  return isAllowedProject(projectId, allowed);
}

/** True when Firestore must not be touched at all. */
export function previewDataLocked(): boolean {
  if ((process.env.PREVIEW_DATA_LOCK || '').trim() === '1') return true;
  return !projectAllowed(firebaseProjectId());
}

/** True when the configured service account may be used. */
export function serviceAccountAllowed(serviceAccountProjectId: string): boolean {
  return projectAllowed(serviceAccountProjectId);
}

/** True when the browser or server may talk to this Supabase project. */
export function supabaseAllowed(url: string, allowed: string[] = PREVIEW_ALLOWED_SUPABASE_URLS): boolean {
  return isAllowedSupabaseUrl(url, allowed);
}

/** True when Telegram sends and webhooks may run. */
export function telegramAllowed(allow: boolean = PREVIEW_ALLOW_TELEGRAM): boolean {
  return allow === true;
}
