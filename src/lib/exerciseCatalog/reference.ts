/**
 * The reference side: one muscle, its regions, and the exercises at each angle.
 *
 * This is the shape the member asked for ("chest, with all of its angles"), produced
 * as one call so the reference screen does not re-implement grouping. It reads the
 * same reviewed catalogue as the map, so a draft entry is absent here for the same
 * reason it is absent there, and the package caps decide how much of it is visible.
 *
 * Videos are not stored here. Each exercise carries `videoSlots`, the number of video
 * entries the package allows for it; the reference workstream fills those slots from
 * its own reviewed video list, and a missing or removed video degrades to a link.
 */
import { ANGLE_IDS, ANGLE_LABEL, MUSCLES, MUSCLE_BY_ID } from './taxonomy.js';
import type { AngleId, BilingualLabel, BodyView, MuscleId, RegionId } from './taxonomy.js';
import type { CatalogExercise, CatalogIndex } from './types.js';
import type { CatalogAccessPolicy } from './access.js';
import { muscleAccessView } from './access.js';

export interface ReferenceExercise {
  id: string;
  name: { en: string; ar: string };
  /** Where this exercise sits in this muscle's section. */
  region: RegionId;
  angle: AngleId;
  pattern: string;
  equipment: string;
  /** True when the muscle is the movement's primary muscle, false when it assists. */
  primaryForMuscle: boolean;
  /** How many video entries this package allows for the exercise. 0 means none. */
  videoSlots: number;
}

export interface ReferenceAngleGroup {
  angle: AngleId;
  label: BilingualLabel;
  exercises: ReferenceExercise[];
}

export interface ReferenceRegionGroup {
  region: RegionId;
  label: BilingualLabel;
  labelKey: string;
  angles: ReferenceAngleGroup[];
  exerciseCount: number;
}

export interface ReferenceMuscleSection {
  muscle: MuscleId;
  label: BilingualLabel;
  labelKey: string;
  bodyView: BodyView;
  /** Visible regions only, in vocabulary order. */
  regions: ReferenceRegionGroup[];
  /** Exercises whose region is real but outside the package's region cap. */
  hiddenByRegionCap: number;
  /** Exercises dropped because the package's exercise cap was reached. */
  hiddenByExerciseCap: number;
  totalExercises: number;
  capped: boolean;
  source: CatalogAccessPolicy['source'];
}

const byAngleOrder = (a: { angle: AngleId }, b: { angle: AngleId }) =>
  ANGLE_IDS.indexOf(a.angle) - ANGLE_IDS.indexOf(b.angle);


/**
 * Build one muscle's reference section under a policy.
 *
 * An exercise appears once per muscle: under the region it trains for that muscle
 * (its primary region when the muscle is primary, the matching secondary region when
 * it assists). Exercises whose region falls outside the region cap are counted, not
 * silently dropped, so the admin can see what a cap costs.
 */
export function buildMuscleReference(
  index: CatalogIndex,
  muscle: MuscleId,
  policy: CatalogAccessPolicy,
): ReferenceMuscleSection {
  const access = muscleAccessView(index, muscle, policy);
  const visibleRegions = new Set(access.regions.map((r) => r.id));
  const definition = MUSCLE_BY_ID[muscle];

  const rows: ReferenceExercise[] = [];
  let hiddenByRegionCap = 0;

  for (const entry of index.reviewed) {
    const target = entry.primary.muscle === muscle
      ? entry.primary
      : entry.secondary.find((s) => s.muscle === muscle);
    if (!target) continue;
    if (!visibleRegions.has(target.region)) { hiddenByRegionCap += 1; continue; }
    rows.push({
      id: entry.id,
      name: entry.name,
      region: target.region,
      angle: entry.angle,
      pattern: entry.pattern,
      equipment: entry.equipment,
      primaryForMuscle: entry.primary.muscle === muscle,
      videoSlots: policy.limits.videosPerExercise,
    });
  }

  // `index.reviewed` is already in catalogue order, so the cap takes the same
  // first N entries on every read without re-sorting anything.
  const kept = rows.slice(0, access.exercises.length);
  const hiddenByExerciseCap = rows.length - kept.length;

  const regions: ReferenceRegionGroup[] = access.regions.map((region) => {
    const mine = kept.filter((r) => r.region === region.id);
    const angles: ReferenceAngleGroup[] = [...new Set(mine.map((r) => r.angle))]
      .map((angle) => ({
        angle,
        label: ANGLE_LABEL[angle],
        exercises: mine.filter((r) => r.angle === angle),
      }))
      .sort(byAngleOrder);
    return {
      region: region.id,
      label: region.label,
      labelKey: region.labelKey,
      angles,
      exerciseCount: mine.length,
    };
  }).filter((group) => group.exerciseCount > 0);

  return {
    muscle,
    label: definition.label,
    labelKey: definition.labelKey,
    bodyView: definition.bodyView,
    regions,
    hiddenByRegionCap,
    hiddenByExerciseCap,
    totalExercises: kept.length,
    capped: access.capped || hiddenByExerciseCap > 0,
    source: policy.source,
  };
}

/** Every muscle's section, in vocabulary order, including the empty ones. */
export const buildReference = (index: CatalogIndex, policy: CatalogAccessPolicy): ReferenceMuscleSection[] =>
  MUSCLES
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((muscle) => buildMuscleReference(index, muscle.id, policy));

/** Only the muscles that actually have something to show, in vocabulary order. */
export const musclesWithReference = (index: CatalogIndex, policy: CatalogAccessPolicy): ReferenceMuscleSection[] =>
  buildReference(index, policy).filter(
    (section) => section.totalExercises > 0 || section.hiddenByRegionCap > 0,
  );
