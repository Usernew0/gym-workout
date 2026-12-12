/**
 * The shape of the reviewed exercise catalogue.
 *
 * One rule holds the whole thing together: an exercise is attributed to a muscle
 * only when a person reviewed it. Nothing here derives a muscle from an exercise
 * name, so a name the catalogue has never seen stays unmapped and is reported to
 * the admin instead of being guessed onto the body map.
 */
import type { AngleId, EquipmentId, MuscleId, PatternId, PostureId, RegionId } from './taxonomy.js';

export type ReviewStatus = 'draft' | 'reviewed' | 'retired';

/** A muscle plus the part of it. The region is always a region of that muscle. */
export interface MuscleTarget {
  muscle: MuscleId;
  region: RegionId;
}

export interface CatalogReview {
  status: ReviewStatus;
  /** Who signed the mapping off. 'seed' means the built-in starter set. */
  reviewedBy?: string;
  /** ISO date of the sign-off. */
  reviewedAt?: string;
  /** Where the mapping came from, e.g. 'seed-v1' or a coach's note. */
  source?: string;
  note?: string;
}

export interface CatalogExercise {
  /**
   * Stable identity. Once published this never changes and is never reused, even if
   * the display name is edited, so logs and links keep pointing at the same exercise.
   */
  id: string;
  name: { en: string; ar: string };
  /** Extra spellings a plan sheet may use. Reviewed together with the mapping. */
  aliases: string[];
  /** The muscle the movement is mainly attributed to. */
  primary: MuscleTarget;
  /** Muscles commonly listed as assisting for this movement. Attribution, not a
   *  measurement, and never phrased as isolation. */
  secondary: MuscleTarget[];
  angle: AngleId;
  pattern: PatternId;
  posture?: PostureId;
  equipment: EquipmentId;
  review: CatalogReview;
  /** Deterministic display order inside a muscle/region/angle group. */
  sortOrder: number;
}

export type CatalogIssueCode =
  | 'duplicate-id'
  | 'duplicate-name'
  | 'unknown-muscle'
  | 'unknown-region'
  | 'region-muscle-mismatch'
  | 'unknown-angle'
  | 'unknown-pattern'
  | 'missing-name';

export interface CatalogIssue {
  code: CatalogIssueCode;
  /** Entry id when the issue belongs to one entry. */
  entryId?: string;
  /** The offending value, for the admin list. */
  value?: string;
}

export interface CatalogIndex {
  /** Every entry, including drafts, in display order. */
  entries: CatalogExercise[];
  /** Only entries a person signed off. These, and only these, feed the map. */
  reviewed: CatalogExercise[];
  byId: ReadonlyMap<string, CatalogExercise>;
  /** Normalized display name or alias -> entry. */
  byNameKey: ReadonlyMap<string, CatalogExercise>;
  issues: CatalogIssue[];
}

export type CatalogMatch =
  | { status: 'matched'; entry: CatalogExercise; via: 'name' | 'alias' }
  | { status: 'unmapped'; name: string; nameKey: string };

/** One reference video. `sample` marks an entry copied from the approved roadmap examples
 *  rather than a reviewed library pick, and `checkedAt` is the last availability check. */
export interface CatalogVideo {
  title: string;
  channel: string;
  url: string;
  checkedAt: string;
  sample?: boolean;
}
