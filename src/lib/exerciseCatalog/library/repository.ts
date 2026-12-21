/**
 * How the catalogue records are stored and read back.
 *
 * Two rules carry the whole design:
 *   - Append-only. A decision adds a row; nothing is ever rewritten, so history keeps
 *     every earlier decision with its own reviewer and timestamp.
 *   - The newest decision wins, and a stored decision always beats a seed row. That is
 *     what keeps a rejected video rejected when the seed is imported again.
 *
 * Three adapters share one interface: browser storage (works today), memory (proof and
 * previews), and the admin API (docs/catalogue-admin-api.md). Every call is async so the
 * screen treats a local write and a server write the same way, and every write reports
 * what landed instead of assuming it did.
 */
import type {
  AppendFailure, AppendResult, BulkResult, ExerciseRow, VideoClip, VideoDecision, VideoRow, VideoStatus,
} from './types.js';
import { SEED_VIDEO_ROWS } from './videos.js';

export interface CatalogueRepository {
  /** The effective row per video: newest decision, seed only where nobody decided. */
  effective(): Promise<VideoRow[]>;
  /** One video's decisions, newest first. */
  history(key: string): Promise<VideoRow[]>;
  appendVideo(row: Omit<VideoRow, 'seq'>): Promise<AppendResult>;
  /** One row per decision, same reviewer and timestamp; reports each item's outcome. */
  appendMany(rows: Omit<VideoRow, 'seq'>[]): Promise<BulkResult>;
  appendExercise(row: Omit<ExerciseRow, 'seq'>): Promise<AppendResult>;
}

/** Newest first: a later decision replaces an earlier one; seeds only fill gaps. */
const newestFirst = (a: VideoRow, b: VideoRow): number => {
  const at = Date.parse(b.checkedAt) - Date.parse(a.checkedAt);
  if (at !== 0) return at;
  return (b.seq ?? 0) - (a.seq ?? 0);
};

/**
 * The effective row per video.
 *
 * Stored decisions come first by definition: a seed row is only used when no admin has
 * decided that video. So re-importing the seed cannot un-reject or un-approve anything.
 */
export function effectiveVideos(seed: VideoRow[], stored: VideoRow[]): VideoRow[] {
  const byKey = new Map<string, VideoRow>();
  const adminKeys = new Set(stored.map((row) => row.key));
  for (const row of stored) {
    const current = byKey.get(row.key);
    if (!current || newestFirst(row, current) < 0) byKey.set(row.key, row);
  }
  for (const row of seed) {
    if (adminKeys.has(row.key)) continue;
    const current = byKey.get(row.key);
    if (!current || newestFirst(row, current) < 0) byKey.set(row.key, row);
  }
  return [...byKey.values()].sort((a, b) => a.exerciseId.localeCompare(b.exerciseId));
}

/** Approved clips per exercise, capped by the package's videosPerExercise. */
export function approvedClips(rows: VideoRow[], slots: number | null): Record<string, VideoClip[]> {
  const out: Record<string, VideoClip[]> = {};
  if (slots !== null && slots <= 0) return out;
  for (const row of rows) {
    if (row.status !== 'approved') continue;
    const clips = out[row.exerciseId] || (out[row.exerciseId] = []);
    if (slots !== null && clips.length >= slots) continue;
    clips.push({ title: row.title, url: row.url });
  }
  return out;
}

/**
 * Which clips one exercise shows, given where the screen's videos come from.
 *
 * `sample` keeps the approved roadmap samples, and a server answer with empty video lists
 * cannot blank them. `library` shows only approved rows, so an exercise with nothing
 * approved shows no link at all - not a disabled one that looks clickable.
 */
export function clipsFor(
  exerciseId: string,
  source: 'sample' | 'library',
  samples: Record<string, VideoClip[]> | undefined,
  approved: Record<string, VideoClip[]> | undefined,
): VideoClip[] {
  if (source === 'library') return approved?.[exerciseId] ?? [];
  return samples?.[exerciseId] ?? [];
}

/** A stable name for one row, so a superseded decision can point at exactly what it replaced. */
export const rowRef = (row: VideoRow): string =>
  `${row.key}#${row.origin === 'seed' ? 'seed' : String(row.seq ?? 0)}`;

/** One decision row, with the reviewer and timestamp the caller supplies. */
export function decisionRow(
  decision: VideoDecision,
  existing: VideoRow | undefined,
  admin: string,
  now: string,
  provider: VideoRow['provider'] = 'youtube',
  videoId = '',
): Omit<VideoRow, 'seq'> {
  return {
    key: decision.key,
    exerciseId: decision.exerciseId,
    url: decision.url,
    provider,
    videoId,
    title: decision.title,
    channel: existing?.channel ?? '',
    status: decision.status,
    reviewedBy: admin,
    checkedAt: now,
    note: decision.note,
    replaces: existing ? rowRef(existing) : undefined,
    origin: 'admin',
    // An admin decision on a video already on the row keeps its match judgement; a new
    // link starts as exact until someone says what differs.
    match: existing?.match ?? 'exact',
    matchNote: existing?.matchNote,
  };
}

/** Pull the provider id out of the URL shapes the approved examples use. */
export function parseVideoUrl(url: string): { provider: VideoRow['provider']; videoId: string } | null {
  const trimmed = url.trim();
  const yt = /(?:youtube\.com\/watch\?v=|youtu\.be\/)([A-Za-z0-9_-]{6,})/.exec(trimmed);
  if (yt) return { provider: 'youtube', videoId: yt[1] };
  const vimeo = /vimeo\.com\/(\d+)/.exec(trimmed);
  if (vimeo) return { provider: 'vimeo', videoId: vimeo[1] };
  return null;
}

export const videoKey = (exerciseId: string, videoId: string): string => `${exerciseId}|${videoId}`;

const STORAGE_KEY = 'gym_catalogue_v1';

interface StoredShape { videos: VideoRow[]; exercises: ExerciseRow[] }

const emptyShape = (): StoredShape => ({ videos: [], exercises: [] });

function readShape(storage: Storage): StoredShape {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return emptyShape();
    const parsed = JSON.parse(raw) as Partial<StoredShape>;
    return {
      videos: Array.isArray(parsed.videos) ? parsed.videos : [],
      exercises: Array.isArray(parsed.exercises) ? parsed.exercises : [],
    };
  } catch {
    // A corrupt store must not take the catalogue down: fall back to the seed.
    return emptyShape();
  }
}

const written = (row: VideoRow): AppendResult => ({ ok: true, row });

/** Browser storage. Enough for one admin on one device until the server endpoint exists. */
export function localRepository(storage: Storage): CatalogueRepository {
  const write = (shape: StoredShape) => storage.setItem(STORAGE_KEY, JSON.stringify(shape));
  const nextSeq = (shape: StoredShape) =>
    [...shape.videos, ...shape.exercises].reduce((max, row) => Math.max(max, row.seq ?? 0), 0) + 1;
  const appendVideo = (row: Omit<VideoRow, 'seq'>): VideoRow => {
    const shape = readShape(storage);
    const stored: VideoRow = { ...row, seq: nextSeq(shape) };
    shape.videos.push(stored);
    write(shape);
    return stored;
  };
  return {
    effective: async () => effectiveVideos(SEED_VIDEO_ROWS, readShape(storage).videos),
    history: async (key) =>
      [...SEED_VIDEO_ROWS, ...readShape(storage).videos].filter((row) => row.key === key).sort(newestFirst),
    appendVideo: async (row) => written(appendVideo(row)),
    appendMany: async (rows) => {
      const stored = rows.map(appendVideo);
      return { written: stored.length, results: stored.map((row) => ({ key: row.key, exerciseId: row.exerciseId, status: 'written' as const })) };
    },
    appendExercise: async (row) => {
      const shape = readShape(storage);
      const stored: ExerciseRow = { ...row, seq: nextSeq(shape) };
      shape.exercises.push(stored);
      write(shape);
      return written(stored as unknown as VideoRow);
    },
  };
}

/** In-memory store: the proof script and the harness use this, and tests can reset it. */
export function memoryRepository(seedVideos: VideoRow[] = SEED_VIDEO_ROWS): CatalogueRepository {
  const shape = emptyShape();
  let seq = 0;
  const appendVideo = (row: Omit<VideoRow, 'seq'>): VideoRow => {
    const stored = { ...row, seq: ++seq };
    shape.videos.push(stored);
    return stored;
  };
  return {
    effective: async () => effectiveVideos(seedVideos, shape.videos),
    history: async (key) => [...seedVideos, ...shape.videos].filter((row) => row.key === key).sort(newestFirst),
    appendVideo: async (row) => written(appendVideo(row)),
    appendMany: async (rows) => {
      const stored = rows.map(appendVideo);
      return { written: stored.length, results: stored.map((row) => ({ key: row.key, exerciseId: row.exerciseId, status: 'written' as const })) };
    },
    appendExercise: async (row) => {
      const stored: ExerciseRow = { ...row, seq: ++seq };
      shape.exercises.push(stored);
      return written(stored as unknown as VideoRow);
    },
  };
}

/** The fields a client may send. Reviewer and clock belong to the server. */
const writeBody = (row: Omit<VideoRow, 'seq'>) => ({
  exerciseId: row.exerciseId,
  url: row.url,
  title: row.title,
  status: row.status,
  note: row.note,
  replaces: row.replaces,
});

const failure = (reason: AppendFailure, message: string): AppendResult => ({ ok: false, reason, message });

/** Rows an admin can still act on: checked or proposed, never decided. */
export const undecided = (rows: VideoRow[]): VideoRow[] =>
  rows.filter((row) => row.status === 'verified' || row.status === 'proposed');

/**
 * The screen's view of a refused write. 409 is the one that is not an error in the usual
 * sense: someone decided that video first, so the admin reloads and decides again.
 */
export function mapAppendFailure(status: number, body: { code?: string; error?: string }): AppendResult {
  if (status === 409 || body.code === 'stale_decision') {
    return failure('stale_decision', body.error || 'That decision was superseded.');
  }
  if (status === 401 || status === 403) return failure('unauthorized', body.error || 'Admin access required.');
  if (status === 400) return failure('invalid', body.error || 'The server refused that decision.');
  return failure('network', body.error || `The server answered ${status}.`);
}

/**
 * The screen's view of a 207: which rows landed and which did not, one entry per row it
 * sent, so nothing is reported as written that the server did not confirm.
 */
export function mapBulkResponse(
  rows: Omit<VideoRow, 'seq'>[],
  status: number,
  body: { results?: { key?: string; exerciseId?: string; status?: string; message?: string }[]; code?: string; error?: string },
): BulkResult {
  if (status === 401 || status === 403) {
    const refused = mapAppendFailure(status, body);
    const message = 'reason' in refused ? refused.message : '';
    return { written: 0, results: rows.map((row) => ({ key: row.key, exerciseId: row.exerciseId, status: 'failed' as const, message })) };
  }
  const results = body.results ?? [];
  return {
    written: results.filter((item) => item.status === 'written').length,
    results: rows.map((row, index) => {
      const item = results[index];
      if (!item) return { key: row.key, exerciseId: row.exerciseId, status: 'failed' as const, message: body.error || 'The server did not report this row.' };
      const mapped = item.status === 'written' ? 'written' : item.status === 'stale_decision' ? 'stale_decision' : 'failed';
      return { key: item.key ?? row.key, exerciseId: item.exerciseId ?? row.exerciseId, status: mapped as 'written' | 'stale_decision' | 'failed', message: item.message };
    }),
  };
}

/**
 * The admin API (docs/catalogue-admin-api.md).
 *
 * The server owns `reviewedBy` and `checkedAt`, so they are never sent. A refusal comes
 * back as a reason the screen can show: `stale_decision` means someone decided that video
 * first, and the admin has to reload before deciding again.
 */
/**
 * `fetchImpl` exists because the admin panel authenticates with a bearer token, not a
 * cookie: the panel passes its own authenticated fetch and the repository never has to
 * know how the session is carried.
 */
export function apiRepository(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch
): CatalogueRepository {
  const requireBase = (): string => {
    if (!baseUrl.trim()) throw new Error('catalogue admin API is not configured: see docs/catalogue-admin-api.md');
    return baseUrl.replace(/\/$/, '');
  };
  const call = async (path: string, init?: RequestInit): Promise<Response> => {
    try {
      return await fetchImpl(`${requireBase()}${path}`, {
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        ...init,
      });
    } catch (error) {
      throw new Error(`catalogue admin API unreachable: ${(error as Error).message}`);
    }
  };
  /**
   * One row out of the API's own shape.
   *
   * The list nests each video under the exercise it belongs to and does not repeat the
   * exercise id inside it, so a row read out of that nesting has to take the id from the
   * exercise above it. Trusting only the nested field left every row with an empty id: the
   * screen then counted 42 rows as "with a video" while no exercise matched any of them,
   * and the «فيه فيديو» filter returned nothing.
   */
  const asRow = (raw: Record<string, unknown>, fallbackExerciseId = ''): VideoRow => {
    const exerciseId = String(raw.exerciseId ?? '') || fallbackExerciseId;
    const videoId = String(raw.videoId ?? '');
    return {
      key: String(raw.key ?? '') || (exerciseId ? videoKey(exerciseId, videoId) : ''),
      exerciseId,
      url: String(raw.url ?? ''),
    provider: (raw.provider as VideoRow['provider']) ?? 'youtube',
      videoId,
      title: String(raw.title ?? ''),
      channel: String(raw.channel ?? ''),
      status: (raw.status as VideoStatus) ?? 'proposed',
      reviewedBy: String(raw.reviewedBy ?? ''),
      checkedAt: String(raw.checkedAt ?? ''),
      note: typeof raw.note === 'string' ? raw.note : undefined,
      replaces: typeof raw.replaces === 'string' ? raw.replaces : undefined,
      origin: (raw.origin as VideoRow['origin']) ?? 'admin',
      match: (raw.match as VideoRow['match']) ?? 'exact',
      matchNote: typeof raw.matchNote === 'string' ? raw.matchNote : undefined,
      seq: typeof raw.seq === 'number' ? raw.seq : undefined,
    };
  };

  return {
    effective: async () => {
      const rows: VideoRow[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 20; page += 1) {
        const query = new URLSearchParams({ limit: '200' });
        if (cursor) query.set('cursor', cursor);
        const response = await call(`/exercises?${query.toString()}`);
        const body = await response.json() as { exercises?: { video?: Record<string, unknown> | null }[]; cursor?: string };
        if (!response.ok) throw new Error(`catalogue admin API refused the list: ${response.status}`);
        for (const exercise of body.exercises ?? []) {
          if (exercise.video) rows.push(asRow(exercise.video, String(exercise.id ?? '')));
        }
        if (!body.cursor) break;
        cursor = body.cursor;
      }
      return rows;
    },
    history: async (key) => {
      const exerciseId = key.split('|')[0];
      const response = await call(`/videos?exerciseId=${encodeURIComponent(exerciseId)}`);
      const body = await response.json() as { rows?: Record<string, unknown>[] };
      if (!response.ok) throw new Error(`catalogue admin API refused the history: ${response.status}`);
      return (body.rows ?? []).map(asRow);
    },
    appendVideo: async (row) => {
      const response = await call('/videos', { method: 'POST', body: JSON.stringify(writeBody(row)) });
      const body = await response.json() as { success?: boolean; row?: Record<string, unknown>; code?: string; error?: string };
      if (response.ok && body.row) return written(asRow(body.row));
      return mapAppendFailure(response.status, body);
    },
    appendMany: async (rows) => {
      const response = await call('/videos/bulk', {
        method: 'POST',
        body: JSON.stringify({ decisions: rows.map(writeBody) }),
      });
      const body = await response.json() as {
        results?: { key?: string; exerciseId?: string; status?: string; message?: string }[];
        code?: string; error?: string;
      };
      return mapBulkResponse(rows, response.status, body);
    },
    appendExercise: async (row) => {
      const response = await call('/exercises', {
        method: 'POST',
        body: JSON.stringify({
          exerciseId: row.exerciseId, name: row.name, angle: row.angle, pattern: row.pattern,
          equipment: row.equipment, primaryForMuscle: row.primaryForMuscle, status: row.status, note: row.note,
        }),
      });
      const body = await response.json() as { row?: Record<string, unknown>; code?: string; error?: string };
      if (response.ok && body.row) return { ok: true, row: asRow(body.row) };
      return mapAppendFailure(response.status, body);
    },
  };
}
