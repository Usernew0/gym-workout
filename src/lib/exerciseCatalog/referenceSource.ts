/**
 * Where the reference's rows and its limits come from.
 *
 * The screen must never widen past what the server allowed. So a view carries the limits
 * the source says it applied, and the screen renders those, not the numbers it asked for.
 * A closed reference arrives as a 403 from the server, and the same closed state is shown
 * when the member's entitlement is off, so both paths agree visually and in behaviour.
 *
 * `parseServerReference` is the single adapter from the endpoint's JSON (docs/catalogue-api.md)
 * to this shape. When there is no server answer, or it fails, the screen uses the local
 * bundle cut by the same policy, which keeps the reference working offline.
 */
import { buildReference } from './reference.js';
import { resolveCatalogAccess } from './access.js';
import type { CatalogAccessPolicy } from './access.js';
import type { CatalogIndex } from './types.js';
import type { ReferenceMuscleSection } from './reference.js';

/** The caps a source says it applied. null means unlimited, 0 means none. */
export interface AppliedLimits {
  regionsPerMuscle: number | null;
  exercisesPerMuscle: number | null;
  videosPerExercise: number | null;
}

export interface ReferencePayload {
  /** Who produced these rows. */
  source: 'server' | 'local';
  /** Approved clips per exercise, when the source sends them. */
  approvedVideos?: Record<string, { title: string; url: string }[]>;
  /** What the source applied, and which level answered (package, member override...). */
  applied: { limits: AppliedLimits; source: string; packageId?: string };
  /** One entry for the server (it answers per muscle), the whole catalogue for the bundle. */
  sections: ReferenceMuscleSection[];
}

export type ReferenceView =
  | { status: 'open'; payload: ReferencePayload }
  | { status: 'closed'; reason: 'entitlement' | 'forbidden' };

const toLimit = (value: number): number | null => (Number.isFinite(value) ? value : null);

/** The limits a policy represents, in the shape a response reports them. */
export const limitsFromPolicy = (policy: CatalogAccessPolicy): AppliedLimits => ({
  regionsPerMuscle: toLimit(policy.limits.regionsPerMuscle),
  exercisesPerMuscle: toLimit(policy.limits.exercisesPerMuscle),
  videosPerExercise: toLimit(policy.limits.videosPerExercise),
});

/**
 * The limits to show. The applied side wins whenever it is tighter, so a screen that asked
 * for more can never display or imply more than it was granted.
 */
export const displayLimits = (requested: AppliedLimits, applied: AppliedLimits): AppliedLimits => {
  const tighter = (a: number | null, b: number | null): number | null => {
    if (a === null) return b;
    if (b === null) return a;
    return Math.min(a, b);
  };
  return {
    regionsPerMuscle: tighter(requested.regionsPerMuscle, applied.regionsPerMuscle),
    exercisesPerMuscle: tighter(requested.exercisesPerMuscle, applied.exercisesPerMuscle),
    videosPerExercise: tighter(requested.videosPerExercise, applied.videosPerExercise),
  };
};

/** The offline path: the same sections, cut locally by the member's policy. */
export const localReferencePayload = (index: CatalogIndex, policy: CatalogAccessPolicy): ReferencePayload => ({
  source: 'local',
  // The bundle carries no approved videos: approval lives in the library, not in the seed.
  approvedVideos: {},
  applied: { limits: limitsFromPolicy(policy), source: policy.source },
  sections: buildReference(index, policy),
});

/**
 * Decide what the reference surface shows.
 *
 * `response` is the server's answer when there is one: a 403 closes the surface with the
 * same reason an entitlement does, any other failure falls back to the local bundle rather
 * than showing an error page for a reference.
 */
export function referenceView(input: {
  entitlementEnabled: boolean;
  response?: { status: number; payload?: ReferencePayload } | null;
  local: () => ReferencePayload;
}): ReferenceView {
  if (!input.entitlementEnabled) return { status: 'closed', reason: 'entitlement' };
  if (input.response) {
    if (input.response.status === 403) return { status: 'closed', reason: 'forbidden' };
    if (input.response.status === 200 && input.response.payload) {
      return { status: 'open', payload: input.response.payload };
    }
  }
  // No server answer, or one that failed: the bundle is the fallback, never a widening.
  return { status: 'open', payload: input.local() };
}

/**
 * Bind the endpoint's JSON to this module's shape.
 *
 * Shape taken from docs/catalogue-api.md: `body.section` is one muscle's section (its
 * regions, each with angles, each with exercise rows), and `body.applied` states the
 * limits the server enforced. A refusal carries neither, so it parses to null and the
 * caller falls back rather than inventing rows.
 */
export function parseServerReference(body: unknown): ReferencePayload | null {
  if (!body || typeof body !== 'object') return null;
  const record = body as Record<string, unknown>;
  if (record.success === false) return null;

  const section = record.section as ReferenceMuscleSection | undefined;
  if (!section || typeof section !== 'object' || !Array.isArray(section.regions)) return null;

  const applied = (record.applied ?? {}) as Record<string, unknown>;
  const limits = (applied.limits ?? {}) as Record<string, unknown>;
  const read = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) ? value : null;

  // Approved clips ride on each exercise as `videos: [{ title, url }]`, already capped by
  // videosPerExercise on the server. One shape, no second guess: anything that is not a
  // string title and url is dropped rather than shown as a broken link.
  const approvedVideos: Record<string, { title: string; url: string }[]> = {};
  for (const region of section.regions ?? []) {
    for (const angle of region.angles ?? []) {
      for (const exercise of angle.exercises ?? []) {
        const list = (exercise as unknown as { videos?: unknown }).videos;
        if (!Array.isArray(list)) continue;
        const clips = list
          .map((item) => item as { title?: unknown; url?: unknown })
          .filter((item) => typeof item.title === 'string' && typeof item.url === 'string')
          .map((item) => ({ title: item.title as string, url: item.url as string }));
        if (clips.length > 0) approvedVideos[exercise.id] = clips;
      }
    }
  }

  return {
    source: 'server',
    approvedVideos,
    applied: {
      limits: {
        regionsPerMuscle: read(limits.regionsPerMuscle),
        exercisesPerMuscle: read(limits.exercisesPerMuscle),
        videosPerExercise: read(limits.videosPerExercise),
      },
      source: typeof applied.source === 'string' ? applied.source : section.source || 'server',
      packageId: typeof applied.packageId === 'string' ? applied.packageId : undefined,
    },
    sections: [section],
  };
}

/** The section a payload holds for one muscle, if it holds one. */
export const sectionForMuscle = (payload: ReferencePayload, muscle: string): ReferenceMuscleSection | null =>
  payload.sections.find((section) => section.muscle === muscle) || null;

/** The policy the local fallback should cut with, from the same limits a response reports. */
export const policyFromApplied = (applied: AppliedLimits): CatalogAccessPolicy =>
  resolveCatalogAccess({
    packageLimits: {
      regionsPerMuscle: applied.regionsPerMuscle,
      exercisesPerMuscle: applied.exercisesPerMuscle,
      videosPerExercise: applied.videosPerExercise,
    },
  });
