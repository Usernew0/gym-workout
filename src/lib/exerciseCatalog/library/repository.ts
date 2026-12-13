/**
 * How the catalogue records are stored and read back.
 *
 * Two rules carry the whole design:
 *   - Append-only. A decision adds a row; nothing is ever rewritten, so history keeps
 *     every earlier decision with its own reviewer and timestamp.
 *   - The newest decision wins, and a stored decision always beats a seed row. That is
 *     what keeps a rejected video rejected when the seed is imported again.
 *
 * `localRepository` stores rows in the browser, which is enough while there is no admin
 * write endpoint. `apiRepository` is the same interface against the contract in
 * docs/catalogue-admin-api.md; swapping it changes nothing above this module.
 */
import type { ExerciseRow, VideoClip, VideoDecision, VideoRow, VideoStatus } from './types';
import { SEED_VIDEO_ROWS } from './videos';

export interface CatalogueRepository {
  /** Every row: seeds and admin decisions, in append order. */
  allVideos(): VideoRow[];
  /** One exercise's decisions, newest first. */
  history(key: string): VideoRow[];
  /** Append one decision. Returns the stored row, with its sequence. */
  appendVideo(row: Omit<VideoRow, 'seq'>): VideoRow;
  /** Exercise field decisions, if the admin made any. */
  allExercises(): ExerciseRow[];
  appendExercise(row: Omit<ExerciseRow, 'seq'>): ExerciseRow;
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
export function approvedClips(
  rows: VideoRow[],
  slots: number | null,
): Record<string, VideoClip[]> {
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

/** The effective rows for a repository, without the caller having to split seed from admin. */
export function effectiveFor(repository: CatalogueRepository): VideoRow[] {
  const all = repository.allVideos();
  return effectiveVideos(all.filter((row) => row.origin === 'seed'), all.filter((row) => row.origin === 'admin'));
}

/** What an exercise's row is called in the admin list. */
export function videoStatusOf(rows: VideoRow[], exerciseId: string): VideoStatus | 'none' {
  const row = rows.find((candidate) => candidate.exerciseId === exerciseId);
  return row ? row.status : 'none';
}

/** Rows the admin can act on in bulk: verified or proposed, never decided. */
export const undecided = (rows: VideoRow[]): VideoRow[] =>
  rows.filter((row) => row.status === 'verified' || row.status === 'proposed');

const STORAGE_KEY = 'gym_catalogue_v1';

interface StoredShape {
  videos: VideoRow[];
  exercises: ExerciseRow[];
}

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

/** Browser storage. Enough for one admin on one device until the server endpoint exists. */
export function localRepository(storage: Storage): CatalogueRepository {
  const write = (shape: StoredShape) => storage.setItem(STORAGE_KEY, JSON.stringify(shape));
  const nextSeq = (shape: StoredShape) =>
    [...shape.videos, ...shape.exercises].reduce((max, row) => Math.max(max, row.seq ?? 0), 0) + 1;
  return {
    allVideos: () => [...SEED_VIDEO_ROWS, ...readShape(storage).videos],
    history: (key) =>
      [...SEED_VIDEO_ROWS, ...readShape(storage).videos]
        .filter((row) => row.key === key)
        .sort(newestFirst),
    appendVideo: (row) => {
      const shape = readShape(storage);
      const stored: VideoRow = { ...row, seq: nextSeq(shape) };
      shape.videos.push(stored);
      write(shape);
      return stored;
    },
    allExercises: () => readShape(storage).exercises,
    appendExercise: (row) => {
      const shape = readShape(storage);
      const stored: ExerciseRow = { ...row, seq: nextSeq(shape) };
      shape.exercises.push(stored);
      write(shape);
      return stored;
    },
  };
}

/** In-memory store: the proof script and the harness use this, and tests can reset it. */
export function memoryRepository(seedVideos: VideoRow[] = SEED_VIDEO_ROWS): CatalogueRepository {
  const shape = emptyShape();
  let seq = 0;
  return {
    allVideos: () => [...seedVideos, ...shape.videos],
    history: (key) => [...seedVideos, ...shape.videos].filter((row) => row.key === key).sort(newestFirst),
    appendVideo: (row) => {
      const stored = { ...row, seq: ++seq };
      shape.videos.push(stored);
      return stored;
    },
    allExercises: () => shape.exercises,
    appendExercise: (row) => {
      const stored = { ...row, seq: ++seq };
      shape.exercises.push(stored);
      return stored;
    },
  };
}

/**
 * The server adapter. Same interface, no behaviour until the endpoint exists; it refuses
 * loudly rather than pretending a write landed.
 */
export function apiRepository(_baseUrl: string): CatalogueRepository {
  const refuse = (): never => {
    throw new Error('catalogue admin API is not configured yet: see docs/catalogue-admin-api.md');
  };
  return {
    allVideos: refuse,
    history: refuse,
    appendVideo: refuse,
    allExercises: refuse,
    appendExercise: refuse,
  };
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
