/**
 * Writes that come from the chat: a set, water, body weight.
 *
 * Three rules, all of them the same as the app's:
 *   1. the bot replies only after the write landed — a rejected write says so and
 *      never says "saved";
 *   2. every value is checked here, on the server, against the member's own document;
 *   3. logging has its own daily budget (60), separate from the reply budget, so a
 *      session of ten sets cannot spend the five answers the package allows.
 *
 * The decision functions are pure; the two writers are the only Firestore calls.
 */
import { getAdminDb } from './firestoreAdmin.js';
import { dayKeyFor } from './entitlements.js';
import type { FirestoreUserRecord, FirestoreWorkoutPlanRecord } from './telegramBotEngine.js';
import type { ExerciseCandidate } from './telegramExerciseMatch.js';

export const LOG_DAILY_LIMIT = 60;
export const LOG_USAGE_COLLECTION = 'botLogUsage';

/** Sanity bounds. A value outside them is refused, not clamped. */
export const SET_LIMITS = { minWeight: 0, maxWeight: 600, minReps: 1, maxReps: 200 } as const;
export const WEIGHT_LIMITS = { min: 25, max: 400 } as const;
export const WATER_LIMITS = { maxGlasses: 40, glassMl: 250 } as const;

export interface LogBudget {
  granted: boolean;
  used: number;
  limit: number;
}

/** Takes one write from today's logging budget. Never throws: a store failure grants. */
export async function reserveLogWrite(
  username: string,
  options: { limit?: number | null; day?: Date } = {}
): Promise<LogBudget> {
  // The package's number, not a constant: an admin can raise or lower it per package.
  const limit = options.limit === null || options.limit === undefined ? LOG_DAILY_LIMIT : options.limit;
  const day = options.day || new Date();
  const who = String(username || '').trim().toLowerCase();
  if (!who) return { granted: false, used: 0, limit };
  const dayKey = dayKeyFor(day);
  try {
    const db = await getAdminDb();
    if (!db) return { granted: true, used: 0, limit };
    const ref = db.collection(LOG_USAGE_COLLECTION).doc(`${who}_${dayKey}`);
    const result = await db.runTransaction(async (tx: any) => {
      const snap = await tx.get(ref);
      const current = snap.exists ? Number(snap.data()?.count) || 0 : 0;
      const next = current + 1;
      if (next > limit) return { granted: false, used: current };
      tx.set(ref, { username: who, dayKey, count: next, updatedAt: new Date().toISOString() }, { merge: true });
      return { granted: true, used: next };
    });
    return { ...result, limit };
  } catch (err) {
    console.warn('[telegram] log budget reservation failed, treating the day as unspent', err);
    return { granted: true, used: 0, limit };
  }
}

export interface SetWriteInput {
  exercise: ExerciseCandidate;
  weight: number;
  reps: number;
  unit?: 'kg' | 'lbs';
  weekKey?: string;
  now?: Date;
}

export type SetWritePlan =
  | { ok: false; reason: 'bad_weight' | 'bad_reps' | 'no_plan' | 'no_week' }
  | {
      ok: true;
      weekKey: string;
      exerciseId: string;
      setNumber: number;
      patch: Record<string, unknown>;
    };

/** Which week a set belongs to: the one the plan is on, or an explicit week. */
export function currentWeekKey(plan: FirestoreWorkoutPlanRecord): string | null {
  const weeks = Math.max(1, plan.weeks || 1);
  const progress = plan.progress || {};
  let best: { key: string; index: number } | null = null;
  for (let i = 0; i < weeks; i += 1) {
    const key = `w${i}`;
    const done = Array.isArray(progress[key]) ? progress[key].length : 0;
    if (!best || done > 0) best = { key, index: i };
  }
  // The first week that is not complete; the last week when every one is.
  for (let i = 0; i < weeks; i += 1) {
    const key = `w${i}`;
    const done = Array.isArray(progress[key]) ? progress[key].length : 0;
    if (done < (plan.exercises || []).length) return key;
  }
  return `w${Math.max(0, weeks - 1)}`;
}

/** The set row the write will append, or the reason it will not. */
export function planSetWrite(
  plan: FirestoreWorkoutPlanRecord | null,
  input: SetWriteInput
): SetWritePlan {
  if (!plan) return { ok: false, reason: 'no_plan' };
  const { weight, reps } = input;
  if (!Number.isFinite(weight) || weight < SET_LIMITS.minWeight || weight > SET_LIMITS.maxWeight) {
    return { ok: false, reason: 'bad_weight' };
  }
  if (!Number.isInteger(reps) || reps < SET_LIMITS.minReps || reps > SET_LIMITS.maxReps) {
    return { ok: false, reason: 'bad_reps' };
  }
  const weekKey = input.weekKey || currentWeekKey(plan);
  if (!weekKey) return { ok: false, reason: 'no_week' };
  const existing: any = (plan.exerciseLogs || {})[weekKey]?.[input.exercise.id];
  const entries: any[] = Array.isArray(existing?.setEntries) ? existing.setEntries : [];
  const setNumber = entries.reduce((max, s) => Math.max(max, Number(s?.setNumber) || 0), 0) + 1;
  const unit = input.unit || plan.defaultWeightUnit || 'kg';
  const now = (input.now || new Date()).toISOString();
  const setEntry = { setNumber, weight: String(weight), unit, reps: String(reps) };
  return {
    ok: true,
    weekKey,
    exerciseId: input.exercise.id,
    setNumber,
    patch: {
      [`exerciseLogs.${weekKey}.${input.exercise.id}`]: {
        ...(existing || {}),
        setEntries: [...entries, setEntry],
        updatedAt: now,
      },
      updatedAt: now,
    },
  };
}

export async function writePlanPatch(planId: string, patch: Record<string, unknown>): Promise<boolean> {
  try {
    const db = await getAdminDb();
    if (!db) return false;
    await db.collection('workoutPlans').doc(planId).update(patch);
    return true;
  } catch (err) {
    console.warn('[telegram] plan write failed', err);
    return false;
  }
}

export interface WaterPlan {
  ok: boolean;
  glasses: number;
  patch: Record<string, unknown>;
}

/** Water is stored in glasses of 250ml, dated in the member's own day. */
export function planWaterWrite(
  account: FirestoreUserRecord | null,
  input: { glasses?: number; liters?: number },
  now: Date = new Date()
): WaterPlan {
  const current = account?.waterIntake || {};
  const offset = Number(current.timezoneOffsetMinutes);
  const shifted = new Date(now.getTime() + (Number.isFinite(offset) ? offset : 0) * 60_000);
  const dateKey = shifted.toISOString().slice(0, 10);
  const sameDay = current.date === dateKey;
  const base = sameDay ? Number(current.glasses) || 0 : 0;
  const add =
    typeof input.liters === 'number'
      ? Math.round((input.liters * 1000) / WATER_LIMITS.glassMl)
      : Math.max(0, Math.round(Number(input.glasses) || 0));
  const glasses = Math.min(WATER_LIMITS.maxGlasses, base + add);
  return {
    ok: add > 0,
    glasses,
    patch: {
      waterIntake: {
        ...current,
        date: dateKey,
        glasses,
        updatedAt: now.toISOString(),
      },
    },
  };
}

export interface WeightPlan {
  ok: boolean;
  weight: number;
  unit: 'kg' | 'lbs';
  patch: Record<string, unknown>;
}

/** One weight per day: today's entry is replaced, not duplicated. */
export function planWeightWrite(
  account: FirestoreUserRecord | null,
  input: { value: number; unit?: 'kg' | 'lbs' },
  now: Date = new Date()
): WeightPlan {
  const value = Number(input.value);
  const unit: 'kg' | 'lbs' = input.unit || 'kg';
  const ok = Number.isFinite(value) && value >= WEIGHT_LIMITS.min && value <= WEIGHT_LIMITS.max;
  const dateKey = now.toISOString().slice(0, 10);
  const history = Array.isArray(account?.bodyWeightHistory) ? account!.bodyWeightHistory! : [];
  const withoutToday = history.filter((e) => e?.date !== dateKey);
  const next = [...withoutToday, { id: `bw_${dateKey}`, date: dateKey, weight: value, unit, updatedAt: now.toISOString() }]
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  return { ok, weight: value, unit, patch: { bodyWeightHistory: next } };
}

export async function writeAccountPatch(accountId: string, patch: Record<string, unknown>): Promise<boolean> {
  try {
    const db = await getAdminDb();
    if (!db) return false;
    await db.collection('userAccounts').doc(accountId).update(patch);
    return true;
  } catch (err) {
    console.warn('[telegram] account write failed', err);
    return false;
  }
}
