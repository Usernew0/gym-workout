/**
 * What a member tells us about himself before there is a single log to read.
 *
 * Three answers, nothing more:
 *   - how long he has been training (`experience`);
 *   - whether he follows a programme right now (`programme`);
 *   - his core lifts, if he knows them (`coreLifts`).
 *
 * Why it exists: a member who has never logged a set gets no analysis from the map, and a
 * member who trained for years before joining has a level the app cannot see. These three
 * answers let the report say something true on day one without inventing a history.
 *
 * What it is not: a body-fat guess, a goal, or a promise. `experience` is self-reported and
 * the app never treats it as measured. `coreLifts` is optional on purpose: not knowing your
 * numbers is normal, and an empty field must stay empty rather than be filled with a guess.
 *
 * Stored on the member's own account document (`UserAccount.trainingProfile`), next to the
 * body-weight history, because it is the member's data and nobody else's.
 */
import type { WeightUnit } from '../types.js';

/** Self-reported training age. Ordered from least to most experience. */
export type TrainingExperience = 'new' | 'under-6-months' | 'six-to-24-months' | 'over-2-years';

export const TRAINING_EXPERIENCE_IDS: readonly TrainingExperience[] = [
  'new', 'under-6-months', 'six-to-24-months', 'over-2-years',
];

/** Whether he is following a written programme today. `unsure` is a real answer. */
export type ProgrammeStatus = 'following' | 'none' | 'unsure';

export const PROGRAMME_STATUS_IDS: readonly ProgrammeStatus[] = ['following', 'none', 'unsure'];

export type CoreLiftId = 'squat' | 'bench' | 'deadlift';

export const CORE_LIFT_IDS: readonly CoreLiftId[] = ['squat', 'bench', 'deadlift'];

/** One lift as he typed it. Kept as text: "82,5" and "82.5" both mean the same lift, and
 *  an empty field must stay empty instead of turning into a zero. */
export interface CoreLiftAnswer {
  weight: string;
  unit: WeightUnit;
  reps: string;
}

export interface TrainingProfile {
  experience?: TrainingExperience;
  programme?: ProgrammeStatus;
  coreLifts?: Partial<Record<CoreLiftId, CoreLiftAnswer>>;
  /** When he answered. Written by the caller, never by the component. */
  answeredAt?: string;
}

const KG_PER_LB = 0.45359237;

/** True once the first question is answered. The panel reads the rest as optional. */
export function isTrainingProfileAnswered(profile?: TrainingProfile | null): boolean {
  return Boolean(profile && TRAINING_EXPERIENCE_IDS.includes(profile.experience as TrainingExperience));
}

/** A positive decimal typed by hand: "82,5" and "82.5" both parse, "0" and "" do not. */
export function parsePositiveNumber(value?: string | null): number | null {
  if (typeof value !== 'string') return null;
  const parsed = parseFloat(value.trim().replace(',', '.'));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export interface ParsedLift {
  /** The weight he typed, in kilograms, for arithmetic only. */
  weightKg: number;
  /** The weight as he typed it, in his own unit, for display. */
  weight: number;
  unit: WeightUnit;
  reps: number;
}

/** One lift answer as numbers, or null when it is incomplete. Nothing is estimated. */
export function parseCoreLift(answer?: CoreLiftAnswer | null): ParsedLift | null {
  if (!answer) return null;
  const weight = parsePositiveNumber(answer.weight);
  const reps = parsePositiveNumber(answer.reps);
  if (weight === null || reps === null) return null;
  const unit: WeightUnit = answer.unit === 'lbs' ? 'lbs' : 'kg';
  return {
    weight,
    unit,
    weightKg: unit === 'lbs' ? weight * KG_PER_LB : weight,
    reps,
  };
}

/**
 * Lift divided by bodyweight, the only use the bodyweight gets here.
 * It is context for the report, never a priority: a light lifter and a heavy lifter with
 * the same ratio are in the same place, and neither tells us which muscle to train.
 */
export function relativeStrength(lift: ParsedLift | null, bodyWeightKg?: number | null): number | null {
  if (!lift || !bodyWeightKg || bodyWeightKg <= 0) return null;
  return lift.weightKg / bodyWeightKg;
}

/** The bodyweight in the same unit as the lift, so one sentence never mixes kg and lbs. */
export function bodyWeightInUnit(bodyWeightKg: number | null | undefined, unit: WeightUnit): number | null {
  if (!bodyWeightKg || bodyWeightKg <= 0) return null;
  const value = unit === 'lbs' ? bodyWeightKg / KG_PER_LB : bodyWeightKg;
  return Math.round(value * 10) / 10;
}
