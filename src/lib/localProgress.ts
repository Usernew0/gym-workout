/**
 * Applying the done list a write already returned.
 *
 * The transaction that saves a set reads the week's completed list fresh and hands it back. Until
 * now the screen threw that answer away and waited for the Firestore snapshot to come round again,
 * so the tick landed about a second after the write it belonged to — and in a superset, where the
 * member is already in the partner's card, that second is exactly what felt late.
 *
 * The returned list is the freshest answer the screen can have: it was read inside the transaction
 * that wrote the sets. Applying it here makes the tick land with the write, and the snapshot that
 * follows agrees with it rather than changing it.
 */
import type { WorkoutPlan } from '../types.js';

/** The plan with one week's done list replaced. Returns the same plan when nothing changes. */
export function withWeekDone(plan: WorkoutPlan, weekKeyValue: string, done: string[]): WorkoutPlan {
  const current = plan.progress?.[weekKeyValue] || [];
  if (current.length === done.length && current.every((id, index) => id === done[index])) {
    return plan;
  }
  return {
    ...plan,
    progress: { ...(plan.progress || {}), [weekKeyValue]: [...done] },
  };
}
