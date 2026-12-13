/**
 * Server-side re-derivation for anything capped: catalogue rows, reference rows, and
 * any future chart or theme payload.
 *
 * The rule this module exists for: a count or a list that arrives from the browser is
 * a request, never a permission. The server resolves the member's package itself
 * (server/entitlements.ts), builds the catalogue policy from that answer, and returns
 * the rows the package allows. A tampered client asking for more gets the same rows as
 * an honest one, and the answer says which limits were applied so the client cannot
 * pretend otherwise.
 *
 * The catalogue modules have no React, Firebase or DOM dependency, so the server runs
 * exactly the same selection code the member screen does.
 */
import {
  CatalogAccessPolicy,
  MUSCLE_BY_ID,
  MuscleId,
  ReferenceExercise,
  ReferenceMuscleSection,
  buildCatalog,
  buildMuscleReference,
  SEED_CATALOG,
} from '../src/lib/exerciseCatalog/index.js';
import type { VideoRow } from '../src/lib/exerciseCatalog/library/types.js';
import { approvedVideoRows } from './catalogueAdminPolicy.js';
import { ResolvedEntitlements } from '../src/lib/entitlements.js';

export interface CatalogueLimits {
  regionsPerMuscle: number | null;
  exercisesPerMuscle: number | null;
  videosPerExercise: number | null;
}

export interface CatalogueAnswer {
  /** False when the package closes the surface: the caller returns 403 and no rows. */
  allowed: boolean;
  reason?: 'reference_closed' | 'unknown_muscle';
  /** Policy built only from the server's own resolution, never from the request. */
  policy: CatalogAccessPolicy;
  limits: CatalogueLimits;
  source: CatalogAccessPolicy['source'];
}

/** Infinity is not JSON; null means unlimited on the wire. */
const toWire = (value: number): number | null => (Number.isFinite(value) ? value : null);

/**
 * A requested limit can only lower the server's answer, never raise it. An absent or
 * malformed request is ignored entirely.
 */
export function clampRequestedLimit(requested: unknown, effective: number): number {
  const value = Number(requested);
  if (!Number.isFinite(value) || value < 0) return effective;
  return Math.min(Math.floor(value), effective);
}

export function cataloguePolicyFromEntitlements(
  entitlements: ResolvedEntitlements,
  requested: { regions?: unknown; exercises?: unknown; videos?: unknown } = {}
): CatalogueAnswer {
  if (!entitlements.reference.enabled) {
    return {
      allowed: false,
      reason: 'reference_closed',
      policy: {
        limits: { regionsPerMuscle: 0, exercisesPerMuscle: 0, videosPerExercise: 0 },
        source: 'default',
      },
      limits: { regionsPerMuscle: 0, exercisesPerMuscle: 0, videosPerExercise: 0 },
      source: 'default',
    };
  }

  const limit = (value: number | null) => (value === null ? Infinity : Math.max(0, Math.floor(value)));
  const policy: CatalogAccessPolicy = {
    limits: {
      regionsPerMuscle: limit(entitlements.reference.maxRegions),
      exercisesPerMuscle: limit(entitlements.reference.maxExercisesPerMuscle),
      videosPerExercise: limit(entitlements.reference.maxVideosPerExercise),
    },
    source:
      entitlements.reference.source === 'override'
        ? 'member-override'
        : entitlements.reference.source === 'package'
          ? 'package'
          : 'default',
    memberUsername: undefined,
  };

  // The request may only narrow what the package already allows. An uncapped policy is
  // reported as null (unlimited) whatever the request asked for, so a client can never
  // mistake its own number for the package's limit.
  const wire = (requested: unknown, effective: number): number | null =>
    Number.isFinite(effective) ? toWire(clampRequestedLimit(requested, effective)) : null;
  const effective: CatalogueLimits = {
    regionsPerMuscle: wire(requested.regions, policy.limits.regionsPerMuscle),
    exercisesPerMuscle: wire(requested.exercises, policy.limits.exercisesPerMuscle),
    videosPerExercise: wire(requested.videos, policy.limits.videosPerExercise),
  };

  return {
    allowed: true,
    policy,
    limits: effective,
    source: policy.source,
  };
}

/** A reference exercise with the clips the member is allowed to see on it. */
export interface ReferenceExerciseWithVideos extends ReferenceExercise {
  /**
   * Approved clips only, newest decision first, and never more than `videoSlots`.
   * `verified` or `rejected` rows are never sent to a member, and the slot count stays
   * a cap, never a floor: an exercise with no approved video gets an empty list.
   */
  videos: { title: string; url: string }[];
}

export interface ReferenceMuscleSectionWithVideos extends Omit<ReferenceMuscleSection, 'regions'> {
  regions: (Omit<ReferenceMuscleSection['regions'][number], 'angles'> & {
    angles: (Omit<ReferenceMuscleSection['regions'][number]['angles'][number], 'exercises'> & {
      exercises: ReferenceExerciseWithVideos[];
    })[];
  })[];
}

export interface CatalogueSectionAnswer extends CatalogueAnswer {
  muscle?: MuscleId;
  section?: ReferenceMuscleSectionWithVideos;
}

/**
 * Fill each exercise's `videoSlots` from the approved rows. The catalogue decides which
 * clips exist; the package decides how many of them a member sees.
 */
export function attachApprovedVideos(
  section: ReferenceMuscleSection,
  videoRows: VideoRow[],
): ReferenceMuscleSectionWithVideos {
  const approved = approvedVideoRows(videoRows);
  return {
    ...section,
    regions: section.regions.map((region) => ({
      ...region,
      angles: region.angles.map((angle) => ({
        ...angle,
        exercises: angle.exercises.map((exercise) => {
          const slots = Number.isFinite(exercise.videoSlots) ? exercise.videoSlots : null;
          const clips = approved[exercise.id] || [];
          const kept = slots === null ? clips : clips.slice(0, Math.max(0, slots));
          return { ...exercise, videos: kept.map((row) => ({ title: row.title, url: row.url })) };
        }),
      })),
    })),
  };
}

/** One muscle's reference rows, selected under the server's own policy. */
export function buildReferenceUnderPolicy(
  entitlements: ResolvedEntitlements,
  muscle: string,
  requested: { regions?: unknown; exercises?: unknown; videos?: unknown } = {},
  videoRows: VideoRow[] = []
): CatalogueSectionAnswer {
  const answer = cataloguePolicyFromEntitlements(entitlements, requested);
  if (!answer.allowed) return answer;
  const id = String(muscle || '').trim().toLowerCase();
  if (!(id in MUSCLE_BY_ID)) {
    return { ...answer, allowed: false, reason: 'unknown_muscle' };
  }
  const index = buildCatalog(SEED_CATALOG);
  const section = attachApprovedVideos(buildMuscleReference(index, id as MuscleId, answer.policy), videoRows);
  return { ...answer, muscle: id as MuscleId, section };
}
