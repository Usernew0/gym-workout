/**
 * Source-level allowlists for preview deployments.
 *
 * A preview must never reach a live backend by accident, and an environment
 * variable must never be able to open one. So the only way to point a preview
 * at a real backend is to add it here, in reviewed source.
 *
 * Both the browser bundle and the server functions import this file, so the
 * client and the server always agree on what a preview may touch.
 */
export const PRODUCTION_FIREBASE_PROJECT = 'gym-workout-d621e';

/** Disposable Firebase projects a preview may use. Add one to make a data preview possible. */
export const PREVIEW_ALLOWED_FIREBASE_PROJECTS: string[] = [
  'backup-home-1f9c5',
];

/** Disposable Supabase projects a preview may use, by URL. */
export const PREVIEW_ALLOWED_SUPABASE_URLS: string[] = [];

/** Telegram stays off on every preview: there is no disposable bot to point it at. */
export const PREVIEW_ALLOW_TELEGRAM = false;

/** The one predicate both the browser and the server use. */
export function isAllowedProject(projectId: string, allowed: string[] = PREVIEW_ALLOWED_FIREBASE_PROJECTS): boolean {
  return allowed.includes(String(projectId || '').trim());
}

export function isAllowedSupabaseUrl(url: string, allowed: string[] = PREVIEW_ALLOWED_SUPABASE_URLS): boolean {
  return allowed.includes(String(url || '').trim());
}
