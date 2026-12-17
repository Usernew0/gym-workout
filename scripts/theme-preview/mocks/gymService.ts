// @ts-nocheck
/* Preview stub: renders the member screens from sample data instead of Firestore. */
import { previewPlans } from './data';

const clone = (v: any) => JSON.parse(JSON.stringify(v));

/**
 * A proof run may hand this stub its own plans through `window.__PREVIEW_SCENARIO.plans`
 * (set before the bundle loads), the same way the entitlements stub takes its config. That
 * is how the progress screen is shot with four weeks of real logs instead of the sample day.
 */
const scenario = (globalThis as any).__PREVIEW_SCENARIO || {};

export function subscribeToWorkoutPlans(cb: any) {
  const plans = Array.isArray(scenario.plans) ? scenario.plans : previewPlans;
  const id = setTimeout(() => cb(clone(plans)), 0);
  return () => clearTimeout(id);
}
export function onWorkoutPlansSyncState() { return () => {}; }
export async function saveWorkoutPlanDoc(plan: any) { return plan; }
export async function saveExerciseSetLog() { return undefined; }
export async function patchExerciseLogEntry() { return undefined; }
export async function patchWorkoutPlanFields() { return undefined; }
export async function setExerciseCompletion() { return undefined; }
export async function deleteWorkoutPlanDoc() { return undefined; }
export async function mergeUpdatedWorksheetIntoPlan() { return undefined; }
export function planHasRpeColumn() { return true; }
export function planHasRirColumn() { return false; }
export function buildWorkoutPlan(x: any) { return x; }
export function newId(prefix = 'wp') { return `${prefix}_preview`; }

/* Auto-added stubs so the preview bundle resolves every import. */
export const saveExerciseLogEntry = (..._a: any[]) => undefined;
export const applyWorksheetChanges = (..._a: any[]) => undefined;
