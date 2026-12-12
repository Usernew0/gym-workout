/**
 * Where the packages plug in, and the only place this foundation touches them.
 *
 * The roadmap lets a package cap how much of the catalogue a member sees: how many
 * regions of a muscle, how many reference exercises per muscle, and (for the
 * reference workstream) how many videos per exercise. This module owns the meaning
 * of those caps. It does not read a package document, and nothing here is wired into
 * the admin panel, the bot or the themes: the package workstream calls these
 * functions with the limits it already resolved.
 *
 * The one decision worth writing down: a cap is a fixed visible subset, not a meter.
 * The member sees the same first N regions and the same first N exercises every time
 * they open the page, and opening or refreshing it consumes nothing. Selection is
 * deterministic (catalogue order, then id) so it cannot reshuffle between two reads
 * of the same data. If a package ever needs a per-period cap on an intentional action
 * (an export, a message), that counter belongs to the package workstream and must
 * count the action that actually happened, never a page view.
 */
import { MUSCLE_BY_ID, REGIONS } from './taxonomy.js';
import type { MuscleId, RegionDefinition } from './taxonomy.js';
import type { CatalogExercise, CatalogIndex } from './types.js';

export interface CatalogCountLimits {
  /** How many regions of one muscle the member sees. null/undefined = all. */
  regionsPerMuscle?: number | null;
  /** How many reference exercises per muscle the member sees. null/undefined = all. */
  exercisesPerMuscle?: number | null;
  /** How many videos per exercise the member sees. Read by the reference workstream. */
  videosPerExercise?: number | null;
}

export interface CatalogAccessPolicy {
  /** `unlimited` is Infinity so callers can compare without null checks. */
  limits: { regionsPerMuscle: number; exercisesPerMuscle: number; videosPerExercise: number };
  /** Which level the limits came from, for the admin label. */
  source: 'default' | 'package' | 'member-override';
  packageId?: string;
  memberUsername?: string;
}

export interface CatalogAccessInput {
  /** Limits resolved from the member's package, or undefined when the package sets none. */
  packageLimits?: CatalogCountLimits | null;
  /** An individual exception recorded for this member; replaces the package limits. */
  memberOverride?: CatalogCountLimits | null;
  packageId?: string;
  memberUsername?: string;
}

/** A cap of 0 is a real answer (the package shows none); a missing cap means all. */
const toLimit = (value: number | null | undefined): number => {
  if (value === null || value === undefined) return Infinity;
  if (!Number.isFinite(value)) return Infinity;
  return Math.max(0, Math.floor(value));
};

export const resolveCatalogAccess = (input: CatalogAccessInput = {}): CatalogAccessPolicy => {
  const override = input.memberOverride;
  const chosen = override ?? input.packageLimits ?? null;
  const source: CatalogAccessPolicy['source'] = override
    ? 'member-override'
    : input.packageLimits
      ? 'package'
      : 'default';
  return {
    limits: {
      regionsPerMuscle: toLimit(chosen?.regionsPerMuscle),
      exercisesPerMuscle: toLimit(chosen?.exercisesPerMuscle),
      videosPerExercise: toLimit(chosen?.videosPerExercise),
    },
    source,
    packageId: input.packageId,
    memberUsername: input.memberUsername,
  };
};

/** Deterministic: catalogue order, so the same cap always shows the same regions. */
export const selectRegionsForMuscle = (muscle: MuscleId, policy: CatalogAccessPolicy): RegionDefinition[] =>
  MUSCLE_BY_ID[muscle].regions.slice(0, policy.limits.regionsPerMuscle);

/** Deterministic: reviewed entries only, in catalogue order. */
export const selectExercisesForMuscle = (
  index: CatalogIndex,
  muscle: MuscleId,
  policy: CatalogAccessPolicy,
): CatalogExercise[] =>
  index.reviewed
    .filter((e) => e.primary.muscle === muscle || e.secondary.some((s) => s.muscle === muscle))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id))
    .slice(0, policy.limits.exercisesPerMuscle);

/** Everything the map needs to know about one muscle under this policy. */
export interface MuscleAccessView {
  muscle: MuscleId;
  regions: RegionDefinition[];
  hiddenRegions: number;
  exercises: CatalogExercise[];
  hiddenExercises: number;
  /** True when the cap hides something, so the member can be told why. */
  capped: boolean;
  source: CatalogAccessPolicy['source'];
}

export const muscleAccessView = (
  index: CatalogIndex,
  muscle: MuscleId,
  policy: CatalogAccessPolicy,
): MuscleAccessView => {
  const regions = selectRegionsForMuscle(muscle, policy);
  const exercises = selectExercisesForMuscle(index, muscle, policy);
  const allRegions = MUSCLE_BY_ID[muscle].regions.length;
  const allExercises = index.reviewed.filter(
    (e) => e.primary.muscle === muscle || e.secondary.some((s) => s.muscle === muscle),
  ).length;
  return {
    muscle,
    regions,
    hiddenRegions: Math.max(0, allRegions - regions.length),
    exercises,
    hiddenExercises: Math.max(0, allExercises - exercises.length),
    capped: regions.length < allRegions || exercises.length < allExercises,
    source: policy.source,
  };
};

/** Total region count, for an admin preview of what a cap actually hides. */
export const totalRegionCount = (): number => REGIONS.length;
