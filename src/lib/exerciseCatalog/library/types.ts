/**
 * The catalogue's home: exercises, their review state, and the video assigned to each.
 *
 * Everything here is append-only. A decision writes a new row that points at the row it
 * replaces; the earlier row stays in history and is never rewritten. That is what keeps
 * "who checked this, and when" true a year later, and what stops a rejected video coming
 * back the next time the seed is imported.
 *
 * These are records, not screen state: no React, no storage, no network. The repository
 * module owns how they are stored; the admin screen owns how they are edited.
 */
import type { AngleId, EquipmentId, PatternId } from '../taxonomy.js';

/** Where a video row stands. */
export type VideoStatus =
  /** A link exists but nobody has checked it. */
  | 'proposed'
  /** The link was checked against the exercise (movement, channel, duration). */
  | 'verified'
  /** The owner approved it for members. The only status the member screen shows. */
  | 'approved'
  /** Dropped, with a note. Never shown, and never resurrected by a re-import. */
  | 'rejected';

export const VIDEO_STATUSES: VideoStatus[] = ['proposed', 'verified', 'approved', 'rejected'];

/** One decision about one video. Never edited in place; superseded instead. */
export interface VideoRow {
  /**
   * Identity of the video for its exercise: `${exerciseId}|${videoId}`. Stable across
   * re-seeds, so a later seed row cannot pose as a new video and undo a rejection.
   */
  key: string;
  exerciseId: string;
  url: string;
  provider: 'youtube' | 'vimeo' | 'file';
  /** The provider's own id, so the same clip is recognised across URL spellings. */
  videoId: string;
  title: string;
  channel: string;
  status: VideoStatus;
  /** The signed-in admin who made this decision. Never a hardcoded person. */
  reviewedBy: string;
  /** ISO timestamp of the decision. */
  checkedAt: string;
  note?: string;
  /** The row this one supersedes, when it is a change to an existing decision. */
  replaces?: string;
  /**
   * Whether the video demonstrates the catalogue's own exercise as defined - same muscle,
   * region, angle and equipment (or an explicitly equivalent machine). `variant` says what
   * differs, so a reviewer sees it without opening the video.
   */
  match: 'exact' | 'variant';
  /** What differs, when match is 'variant'. */
  matchNote?: string;
  /**
   * Where the link should start, in seconds: a moment where the movement is visibly being
   * performed. Absent means the link opens at the beginning, which only works when the clip
   * is short enough to show the movement straight away.
   */
  startSeconds?: number;
  /** How that second was found. Recorded so a reviewer can re-check it; never a guess. */
  derivedFrom?: 'chapters' | 'description' | 'transcript' | 'frames';
  /** Whether the picture at `startSeconds` was actually looked at, and showed the movement. */
  frameCheck?: 'passed' | 'failed';
  /** Where the row came from: the shipped seed, or an admin. */
  origin: 'seed' | 'admin';
  /** Append order inside the store; seeds have none. */
  seq?: number;
}

/** One decision about one exercise's catalogue fields. Superseded, never rewritten. */
export interface ExerciseRow {
  exerciseId: string;
  name: { en: string; ar: string };
  angle: AngleId;
  pattern: PatternId;
  equipment: EquipmentId;
  primaryForMuscle: boolean;
  status: 'draft' | 'reviewed' | 'retired';
  reviewedBy: string;
  checkedAt: string;
  note?: string;
  replaces?: string;
  origin: 'seed' | 'admin';
  seq?: number;
}

/** A clip as the member screen wants it. */
export interface VideoClip {
  title: string;
  url: string;
}

/** The decision an admin is about to commit, before it is written. */
export interface VideoDecision {
  key: string;
  exerciseId: string;
  title: string;
  url: string;
  status: VideoStatus;
  note?: string;
}

/** Why a write did not land, in the terms the screen shows. */
export type AppendFailure = 'stale_decision' | 'invalid' | 'unauthorized' | 'network';

export type AppendResult =
  | { ok: true; row: VideoRow }
  | { ok: false; reason: AppendFailure; message: string };

/** One item of a bulk write: what landed, and why not when it did not. */
export interface BulkItemResult {
  key: string;
  exerciseId: string;
  status: 'written' | 'stale_decision' | 'failed';
  message?: string;
}

export interface BulkResult {
  written: number;
  results: BulkItemResult[];
}
