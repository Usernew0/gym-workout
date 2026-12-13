/**
 * RPE/RIR column detection shared by the UI and the server-side PDF/Excel exporters.
 * Deliberately dependency-free: importing this must NOT pull in the browser Firebase
 * client, because the Vercel serverless functions load the exporters in Node.
 */
import type { WorkoutPlan, ExerciseLogEntry } from '../types.js';

export function anyLogMapHasField(
  logsMap: { [weekKey: string]: { [exerciseId: string]: ExerciseLogEntry } } | undefined,
  field: 'rpe' | 'rir'
): boolean {
  if (!logsMap) return false;
  return Object.values(logsMap).some((weekMap) =>
    Object.values(weekMap || {}).some((entry) =>
      Boolean(entry?.setEntries?.some((s) => (s?.[field] || '').trim() !== ''))
    )
  );
}

export function previousLogsHaveField(
  previousLogs: { [exerciseId: string]: ExerciseLogEntry } | undefined,
  field: 'rpe' | 'rir'
): boolean {
  if (!previousLogs) return false;
  return Object.values(previousLogs).some((entry) =>
    Boolean(entry?.setEntries?.some((s) => (s?.[field] || '').trim() !== ''))
  );
}

export function warmupLogsHaveField(
  warmupLogs: WorkoutPlan['warmupLogs'],
  field: 'rpe' | 'rir'
): boolean {
  if (!warmupLogs) return false;
  return Object.values(warmupLogs).some((weekMap) =>
    Object.values(weekMap || {}).some((entry) =>
      Boolean(entry?.setEntries?.some((s) => (s?.[field] || '').trim() !== ''))
    )
  );
}

export function planHasRpeColumn(plan?: WorkoutPlan | null): boolean {
  if (!plan) return false;
  if (typeof plan.hasRpeColumn === 'boolean') {
    if (plan.hasRpeColumn) return true;
    // Even if sheet didn't originally declare RPE, show if user logged RPE values or exercise has targetRpe
    if ((plan.exercises || []).some((e) => Boolean(e.targetRpe?.trim()))) return true;
    if (anyLogMapHasField(plan.exerciseLogs, 'rpe') || previousLogsHaveField(plan.previousLogs, 'rpe') || warmupLogsHaveField(plan.warmupLogs, 'rpe')) {
      return true;
    }
    return false;
  }
  return (
    (plan.exercises || []).some((e) => Boolean(e.targetRpe?.trim())) ||
    anyLogMapHasField(plan.exerciseLogs, 'rpe') ||
    previousLogsHaveField(plan.previousLogs, 'rpe') ||
    warmupLogsHaveField(plan.warmupLogs, 'rpe')
  );
}

export function planHasRirColumn(plan?: WorkoutPlan | null): boolean {
  if (!plan) return false;
  if (typeof plan.hasRirColumn === 'boolean') {
    if (plan.hasRirColumn) return true;
    if ((plan.exercises || []).some((e) => Boolean(e.targetRir?.trim()))) return true;
    if (anyLogMapHasField(plan.exerciseLogs, 'rir') || previousLogsHaveField(plan.previousLogs, 'rir') || warmupLogsHaveField(plan.warmupLogs, 'rir')) {
      return true;
    }
    return false;
  }
  return (
    (plan.exercises || []).some((e) => Boolean(e.targetRir?.trim())) ||
    anyLogMapHasField(plan.exerciseLogs, 'rir') ||
    previousLogsHaveField(plan.previousLogs, 'rir') ||
    warmupLogsHaveField(plan.warmupLogs, 'rir')
  );
}
