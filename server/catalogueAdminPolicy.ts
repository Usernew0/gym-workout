/**
 * The rules behind the catalogue admin endpoint: what a decision is allowed to say,
 * what the server owns, and what counts as stale.
 *
 * Three rules, and every one of them is here rather than in the route so the fixtures
 * can call it directly:
 *
 *   - Append-only. A decision is a new row pointing at the row it replaces. Nothing is
 *     updated or deleted, so a rejection cannot be undone by a re-import or a later seed.
 *   - The server owns identity and time. `reviewedBy` is the signed-in admin's username
 *     and `checkedAt` is the server's clock. A client that sends either is ignored, not
 *     merged: the fields are dropped before the row is built, not overwritten after.
 *   - A stale decision is refused. `replaces` must name the newest row for that video,
 *     or the write is 409 `stale_decision` and the earlier decision stands. The server
 *     never silently overwrites someone else's decision.
 *
 * The contract this implements is docs/catalogue-admin-api.md.
 */
import {
  ANGLE_IDS,
  EQUIPMENT_IDS,
  MUSCLE_BY_ID,
  PATTERN_IDS,
  REGION_BY_ID,
  SEED_CATALOG,
  buildCatalog,
} from '../src/lib/exerciseCatalog/index.js';
import type { AngleId, EquipmentId, MuscleId, PatternId, RegionId } from '../src/lib/exerciseCatalog/index.js';
import type { ExerciseRow, VideoRow, VideoStatus } from '../src/lib/exerciseCatalog/library/types.js';
import { VIDEO_STATUSES } from '../src/lib/exerciseCatalog/library/types.js';
import { SEED_VIDEO_ROWS } from '../src/lib/exerciseCatalog/library/videos.js';
import { parseVideoUrl, rowRef, videoKey } from '../src/lib/exerciseCatalog/library/repository.js';
import type { CatalogueAdminRows } from './catalogueAdminStore.js';

/**
 * One catalogue-field decision. Same as the library's `ExerciseRow`, plus the two
 * fields that move an exercise between muscles, which only a reviewed decision may set.
 */
export interface AdminExerciseRow extends Omit<ExerciseRow, 'seq'> {
  muscle?: MuscleId;
  region?: RegionId;
  seq: number;
}

export const EXERCISE_STATUSES: ExerciseRow['status'][] = ['draft', 'reviewed', 'retired'];

export type AdminDecisionCode =
  | 'unknown_exercise'
  | 'invalid_video_url'
  | 'invalid_status'
  | 'invalid_field'
  | 'review_required'
  | 'region_muscle_mismatch'
  | 'stale_decision';

export interface DecisionRefusal {
  ok: boolean;
  status: number;
  code: AdminDecisionCode;
  error: string;
  /** The video key the decision was about, when the request got far enough to know it. */
  key?: string;
}

/**
 * One decision's outcome. `ok` decides which half is filled: `row` when it was accepted,
 * `status`/`code`/`error` when it was refused. Written as one shape rather than a
 * discriminated union so the route can pass the refusal straight to the response.
 */
export interface DecisionResult<T> {
  ok: boolean;
  row?: T;
  status?: number;
  code?: AdminDecisionCode;
  error?: string;
  key?: string;
}

const refuse = (status: number, code: AdminDecisionCode, error: string, key?: string): DecisionResult<any> => ({
  ok: false,
  status,
  code,
  error,
  key,
});

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** The catalogue index the endpoint validates against. Built once per process. */
let cachedIndex: ReturnType<typeof buildCatalog> | null = null;
export function catalogueIndex(): ReturnType<typeof buildCatalog> {
  if (!cachedIndex) cachedIndex = buildCatalog(SEED_CATALOG);
  return cachedIndex;
}

/** Newest first: a later decision wins; the seed only fills a gap. */
export const newestVideoFirst = (a: VideoRow, b: VideoRow): number => {
  const byTime = Date.parse(b.checkedAt) - Date.parse(a.checkedAt);
  if (byTime !== 0) return byTime;
  return (b.seq ?? 0) - (a.seq ?? 0);
};

/** Every video row: the shipped seed plus stored decisions, newest first. */
export function allVideoRows(stored: VideoRow[]): VideoRow[] {
  return [...SEED_VIDEO_ROWS, ...stored].sort(newestVideoFirst);
}

/**
 * The newest row per video key. A stored decision always beats a seed row for the same
 * key, so re-importing the seed cannot un-reject or un-approve anything.
 */
export function effectiveVideoRows(stored: VideoRow[]): VideoRow[] {
  const byKey = new Map<string, VideoRow>();
  for (const row of allVideoRows(stored)) {
    if (!byKey.has(row.key)) byKey.set(row.key, row);
  }
  return [...byKey.values()].sort((a, b) => a.exerciseId.localeCompare(b.exerciseId));
}

export function effectiveVideoFor(stored: VideoRow[], exerciseId: string): VideoRow | undefined {
  return effectiveVideoRows(stored).find((row) => row.exerciseId === exerciseId);
}

/**
 * Approved clips per exercise, newest decision first.
 *
 * The order is the contract the screen renders against, so it is sorted here rather
 * than inherited from whatever order the store handed back: `checkedAt` first, then
 * the append sequence, which is the same rule that picks the newest row for a key.
 */
export function approvedVideoRows(stored: VideoRow[]): Record<string, VideoRow[]> {
  const out: Record<string, VideoRow[]> = {};
  for (const row of effectiveVideoRows(stored)) {
    if (row.status !== 'approved') continue;
    (out[row.exerciseId] || (out[row.exerciseId] = [])).push(row);
  }
  for (const key of Object.keys(out)) out[key].sort(newestVideoFirst);
  return out;
}

/** One exercise's decision history, newest first: seed rows included. */
export function videoHistory(stored: VideoRow[], exerciseId: string): VideoRow[] {
  return allVideoRows(stored).filter((row) => row.exerciseId === exerciseId);
}

/** A row's own ref, so a superseded decision can point at exactly what it replaced. */
export const exerciseRowRef = (row: Pick<AdminExerciseRow, 'exerciseId' | 'seq' | 'origin'>): string =>
  `${row.exerciseId}#${row.origin === 'seed' ? 'seed' : String(row.seq ?? 0)}`;

/** The newest stored decision for one exercise, if the admin made one. */
export function newestExerciseRow(rows: AdminExerciseRow[], exerciseId: string): AdminExerciseRow | undefined {
  return rows
    .filter((row) => row.exerciseId === exerciseId)
    .sort((a, b) => {
      const byTime = Date.parse(b.checkedAt) - Date.parse(a.checkedAt);
      return byTime !== 0 ? byTime : (b.seq ?? 0) - (a.seq ?? 0);
    })[0];
}

// ---------------------------------------------------------------------------
// Video decisions
// ---------------------------------------------------------------------------

export interface VideoDecisionInput {
  exerciseId?: unknown;
  url?: unknown;
  title?: unknown;
  status?: unknown;
  note?: unknown;
  replaces?: unknown;
  /** Whether the clip shows the reviewed movement exactly or a variant of it. */
  match?: unknown;
  matchNote?: unknown;
  /**
   * Present only to prove they are ignored. The route drops them; they are listed here
   * so a reader of the type can see the server is the only source of either.
   */
  reviewedBy?: unknown;
  checkedAt?: unknown;
}

export function planVideoDecision(
  stored: VideoRow[],
  input: VideoDecisionInput,
  admin: string,
  now: string,
): DecisionResult<Omit<VideoRow, 'seq'>> {
  const exerciseId = text(input.exerciseId);
  const index = catalogueIndex();
  if (!exerciseId || !index.byId.has(exerciseId)) {
    return refuse(400, 'unknown_exercise', 'Unknown exercise');
  }

  const parsed = parseVideoUrl(text(input.url));
  if (!parsed) return refuse(400, 'invalid_video_url', 'Unrecognised video URL');

  const status = text(input.status) as VideoStatus;
  if (!VIDEO_STATUSES.includes(status)) {
    return refuse(400, 'invalid_status', 'A decision must be proposed, verified, approved or rejected');
  }

  const key = videoKey(exerciseId, parsed.videoId);
  const current = effectiveVideoRows(stored).find((row) => row.key === key);
  const requested = text(input.replaces);

  // A decision has to name what it replaces. When a row exists and the client named
  // something else (or nothing), the screen was looking at an older answer.
  if (current && requested !== rowRef(current)) {
    return refuse(409, 'stale_decision', 'That decision has been superseded', key);
  }
  if (!current && requested) {
    return refuse(409, 'stale_decision', 'That decision has been superseded', key);
  }

  const title = text(input.title) || current?.title || '';
  if (!title) return refuse(400, 'invalid_field', 'A video decision needs a title');

  // The match judgement belongs to the catalogue row, not to the decision: a decision on
  // a video already on the row keeps it, and a new link starts as exact until someone
  // says what differs. An explicit value from the admin is accepted and validated.
  const requestedMatch = text(input.match);
  if (requestedMatch && requestedMatch !== 'exact' && requestedMatch !== 'variant') {
    return refuse(400, 'invalid_field', 'A match is either exact or variant');
  }
  const match: VideoRow['match'] =
    (requestedMatch as VideoRow['match']) || current?.match || 'exact';
  const matchNote = text(input.matchNote) || (match === 'variant' ? current?.matchNote : undefined);

  return {
    ok: true,
    row: {
      key,
      exerciseId,
      url: text(input.url),
      provider: parsed.provider,
      videoId: parsed.videoId,
      title,
      channel: current?.channel ?? '',
      status,
      reviewedBy: admin,
      checkedAt: now,
      note: text(input.note) || undefined,
      replaces: current ? rowRef(current) : undefined,
      origin: 'admin',
      match,
      matchNote,
    },
  };
}

// ---------------------------------------------------------------------------
// Exercise decisions
// ---------------------------------------------------------------------------

export interface ExerciseDecisionInput {
  exerciseId?: unknown;
  name?: unknown;
  muscle?: unknown;
  region?: unknown;
  angle?: unknown;
  pattern?: unknown;
  equipment?: unknown;
  primaryForMuscle?: unknown;
  status?: unknown;
  note?: unknown;
  replaces?: unknown;
  /** Muscle and region move what the body map credits, so they need this. */
  reviewed?: unknown;
}

const oneOf = <T extends string>(value: unknown, allowed: readonly T[]): T | null => {
  const candidate = text(value) as T;
  return allowed.includes(candidate) ? candidate : null;
};

export function planExerciseDecision(
  rows: CatalogueAdminRows,
  input: ExerciseDecisionInput,
  admin: string,
  now: string,
): DecisionResult<Omit<AdminExerciseRow, 'seq'>> {
  const exerciseId = text(input.exerciseId);
  const index = catalogueIndex();
  const base = index.byId.get(exerciseId);
  if (!base) return refuse(400, 'unknown_exercise', 'Unknown exercise');

  const current = newestExerciseRow(rows.exercises, exerciseId);
  const requested = text(input.replaces);
  if (requested && current && requested !== exerciseRowRef(current)) {
    return refuse(409, 'stale_decision', 'That decision has been superseded');
  }
  if (requested && !current) {
    return refuse(409, 'stale_decision', 'That decision has been superseded');
  }

  const hasMuscle = input.muscle !== undefined && input.muscle !== null && text(input.muscle) !== '';
  const hasRegion = input.region !== undefined && input.region !== null && text(input.region) !== '';
  if ((hasMuscle || hasRegion) && input.reviewed !== true) {
    return refuse(
      400,
      'review_required',
      'Moving an exercise between muscles or regions needs "reviewed": true',
    );
  }

  let name = current?.name ?? base.name;
  if (input.name !== undefined) {
    const raw = input.name as any;
    const en = text(raw?.en);
    const ar = text(raw?.ar);
    if (!en || !ar) return refuse(400, 'invalid_field', 'A name needs both English and Arabic');
    name = { en, ar };
  }

  const angle: AngleId | undefined =
    input.angle === undefined ? current?.angle ?? base.angle : oneOf(input.angle, ANGLE_IDS) ?? undefined;
  if (input.angle !== undefined && !angle) return refuse(400, 'invalid_field', 'Unknown angle');

  const pattern: PatternId | undefined =
    input.pattern === undefined ? current?.pattern ?? base.pattern : oneOf(input.pattern, PATTERN_IDS) ?? undefined;
  if (input.pattern !== undefined && !pattern) return refuse(400, 'invalid_field', 'Unknown pattern');

  const equipment: EquipmentId | undefined =
    input.equipment === undefined
      ? current?.equipment ?? base.equipment
      : oneOf(input.equipment, EQUIPMENT_IDS) ?? undefined;
  if (input.equipment !== undefined && !equipment) return refuse(400, 'invalid_field', 'Unknown equipment');

  const status = input.status === undefined
    ? current?.status ?? base.review.status
    : oneOf(input.status, EXERCISE_STATUSES) ?? undefined;
  if (!status) return refuse(400, 'invalid_status', 'A status must be draft, reviewed or retired');

  let muscle = hasMuscle ? (text(input.muscle) as MuscleId) : current?.muscle;
  let region = hasRegion ? (text(input.region) as RegionId) : current?.region;
  if (hasMuscle && !(muscle! in MUSCLE_BY_ID)) return refuse(400, 'invalid_field', 'Unknown muscle');
  if (hasRegion && !(region! in REGION_BY_ID)) return refuse(400, 'invalid_field', 'Unknown region');
  // A region always belongs to exactly one muscle; a pair that disagrees would put the
  // exercise's volume on a body part it does not train.
  const muscleOfRegion = region ? REGION_BY_ID[region].muscle : undefined;
  if (hasMuscle && hasRegion && muscleOfRegion !== muscle) {
    return refuse(400, 'region_muscle_mismatch', 'That region is not part of that muscle');
  }
  if (!hasMuscle && hasRegion) muscle = muscleOfRegion;
  if (hasMuscle && !hasRegion) region = undefined;

  return {
    ok: true,
    row: {
      exerciseId,
      name,
      angle: angle!,
      pattern: pattern!,
      equipment: equipment!,
      primaryForMuscle:
        input.primaryForMuscle === undefined ? current?.primaryForMuscle ?? true : Boolean(input.primaryForMuscle),
      status,
      reviewedBy: admin,
      checkedAt: now,
      note: text(input.note) || undefined,
      replaces: current ? exerciseRowRef(current) : undefined,
      origin: 'admin',
      muscle,
      region,
    },
  };
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export interface AdminExerciseView {
  id: string;
  name: { en: string; ar: string };
  muscle: string;
  region: string;
  angle: string;
  pattern: string;
  equipment: string;
  primaryForMuscle: boolean;
  status: string;
  reviewedBy: string | null;
  checkedAt: string | null;
  video: {
    /** The exercise this video belongs to. The list nests it, and a client that reads the
     *  row out of the nesting must still know which exercise it came from. */
    exerciseId: string;
    /**
     * What the row IS, not what it says: a seed row or an admin decision, and which decision.
     * A write has to name the row it replaces, and the name is built from these two, so a
     * list that left them out made every decision look superseded before it was sent.
     */
    origin: string;
    seq?: number;
    key: string;
    url: string;
    title: string;
    channel: string;
    status: string;
    reviewedBy: string;
    checkedAt: string;
  } | null;
}

export interface AdminExerciseListQuery {
  muscle?: unknown;
  status?: unknown;
  videoStatus?: unknown;
  q?: unknown;
  limit?: unknown;
  cursor?: unknown;
}

export interface AdminExerciseListAnswer {
  total: number;
  exercises: AdminExerciseView[];
  cursor: string | null;
  applied: { limit: number; filters: { muscle: string | null; status: string | null; videoStatus: string | null; q: string | null } };
}

export const MAX_LIST_LIMIT = 200;
export const DEFAULT_LIST_LIMIT = 50;

/** `limit` from a query string: absent is the default, and it can never exceed 200. */
export function listLimit(requested: unknown): number {
  const value = Number(requested);
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_LIST_LIMIT;
  return Math.min(Math.floor(value), MAX_LIST_LIMIT);
}

/**
 * The admin list. A stored exercise decision is merged over the shipped entry, so the
 * list shows the catalogue as the admin has shaped it, not as the seed shipped it.
 */
export function listAdminExercises(rows: CatalogueAdminRows, query: AdminExerciseListQuery = {}): AdminExerciseListAnswer {
  const index = catalogueIndex();
  const videos = effectiveVideoRows(rows.videos);
  const muscle = text(query.muscle) || null;
  const status = text(query.status) || null;
  const videoStatus = text(query.videoStatus) || null;
  const q = text(query.q).toLowerCase() || null;
  const limit = listLimit(query.limit);

  const views: AdminExerciseView[] = [];
  for (const entry of index.entries) {
    const decided = newestExerciseRow(rows.exercises, entry.id);
    const target = muscle
      ? entry.primary.muscle === muscle
        ? entry.primary
        : entry.secondary.find((candidate) => candidate.muscle === muscle)
      : entry.primary;
    if (muscle && !target) continue;

    const video = videos.find((row) => row.exerciseId === entry.id) ?? null;
    const view: AdminExerciseView = {
      id: entry.id,
      name: decided?.name ?? entry.name,
      muscle: decided?.muscle ?? target!.muscle,
      region: decided?.region ?? target!.region,
      angle: decided?.angle ?? entry.angle,
      pattern: decided?.pattern ?? entry.pattern,
      equipment: decided?.equipment ?? entry.equipment,
      primaryForMuscle: decided?.primaryForMuscle ?? entry.primary.muscle === (muscle ?? entry.primary.muscle),
      status: decided?.status ?? entry.review.status,
      reviewedBy: decided?.reviewedBy ?? entry.review.reviewedBy ?? null,
      checkedAt: decided?.checkedAt ?? entry.review.reviewedAt ?? null,
      video: video
        ? {
            exerciseId: entry.id,
            origin: video.origin,
            ...(typeof video.seq === 'number' ? { seq: video.seq } : {}),
            key: video.key,
            url: video.url,
            title: video.title,
            channel: video.channel,
            status: video.status,
            reviewedBy: video.reviewedBy,
            checkedAt: video.checkedAt,
          }
        : null,
    };

    if (status && view.status !== status) continue;
    if (videoStatus && (view.video?.status ?? 'none') !== videoStatus) continue;
    if (q) {
      const haystack = [view.id, view.name.en, view.name.ar, ...entry.aliases].join(' ').toLowerCase();
      if (!haystack.includes(q)) continue;
    }
    views.push(view);
  }

  const total = views.length;
  const cursorId = text(query.cursor);
  const start = cursorId ? Math.max(0, views.findIndex((view) => view.id === cursorId) + 1) : 0;
  const page = views.slice(start, start + limit);
  const nextCursor = start + page.length < total && page.length > 0 ? page[page.length - 1].id : null;

  return {
    total,
    exercises: page,
    cursor: nextCursor,
    applied: { limit, filters: { muscle, status, videoStatus, q } },
  };
}

/** One exercise's history, newest first, as the contract's row shape. */
export function videoHistoryRows(stored: VideoRow[], exerciseId: string) {
  return videoHistory(stored, exerciseId).map((row) => ({
    key: row.key,
    url: row.url,
    title: row.title,
    status: row.status,
    reviewedBy: row.reviewedBy,
    checkedAt: row.checkedAt,
    note: row.note ?? null,
    replaces: row.replaces ?? null,
    origin: row.origin,
    seq: row.seq ?? null,
  }));
}

export type { CatalogueAdminRows };
