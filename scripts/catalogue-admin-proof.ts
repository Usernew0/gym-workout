/**
 * Checks for the catalogue's append-only rules and the member read path.
 *
 * These are the rules that rot silently: a rejection that comes back after a re-import,
 * a bulk approve that writes one row for five videos, a clip shown for an exercise that
 * has no approved video. Each one is asserted here rather than trusted to review.
 */
import {
  approvedClips, decisionRow, effectiveVideos, memoryRepository, parseVideoUrl, rowRef,
  undecided, videoKey,
} from '../src/lib/exerciseCatalog/library/repository';
import { SEED_VIDEO_ROWS } from '../src/lib/exerciseCatalog/library/videos';
import type { VideoDecision, VideoRow } from '../src/lib/exerciseCatalog/library/types';

let passed = 0;
const failures: string[] = [];
const eq = (name: string, actual: unknown, expected: unknown) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) passed += 1;
  else failures.push(`${name} :: ${a} vs ${e}`);
};
const ok = (name: string, value: boolean) => eq(name, value, true);

const ADMIN = 'ebrahim';
const NOW = '2026-12-13T22:10:00.000Z';
const repo = memoryRepository();

// --- the seed
eq('the seed ships seven verified rows', SEED_VIDEO_ROWS.length, 7);
eq('every seed row is verified, none approved', [...new Set(SEED_VIDEO_ROWS.map((r) => r.status))], ['verified']);
eq('every seed row names who checked it and when',
  SEED_VIDEO_ROWS.every((r) => r.reviewedBy === 'agent seed-v1' && r.checkedAt.startsWith('2026-12-13')), true);
eq('the seed covers seven distinct exercises',
  new Set(SEED_VIDEO_ROWS.map((r) => r.exerciseId)).size, 7);

// --- a rejection stays rejected
const bench = SEED_VIDEO_ROWS.find((r) => r.exerciseId === 'ex.barbell-bench-press')!;
const reject: VideoDecision = {
  key: bench.key, exerciseId: bench.exerciseId, title: bench.title, url: bench.url,
  status: 'rejected', note: 'bar path does not match the reviewed setup',
};
const rejectedRow = repo.appendVideo(decisionRow(reject, bench, ADMIN, NOW, bench.provider, bench.videoId));
eq('the rejection records the signed-in admin, not a hardcoded person', rejectedRow.reviewedBy, ADMIN);
eq('the rejection records its own timestamp', rejectedRow.checkedAt, NOW);
eq('the rejection points at the row it replaced', rejectedRow.replaces, rowRef(bench));

const afterReject = effectiveVideos(repo.allVideos(), repo.allVideos().filter((r) => r.origin === 'admin'));
eq('the effective row for that video is rejected', afterReject.find((r) => r.key === bench.key)?.status, 'rejected');
eq('the other six keep their verified status',
  afterReject.filter((r) => r.status === 'verified').length, 6);

// a re-import: the same seed, again, with a later timestamp and a new row id
const reseed: VideoRow[] = SEED_VIDEO_ROWS.map((r) =>
  r.key === bench.key ? { ...r, checkedAt: '2027-01-05T00:00:00.000Z', title: `${r.title} (re-imported)` } : r);
const afterReseed = effectiveVideos(reseed, repo.allVideos().filter((r) => r.origin === 'admin'));
eq('a later seed row does not resurrect a rejected video',
  afterReseed.find((r) => r.key === bench.key)?.status, 'rejected');
eq('and the rejected title stays the one that was rejected',
  afterReseed.find((r) => r.key === bench.key)?.title, bench.title);

// the admin changes their mind later: the newest stored decision wins, history keeps both
const later = repo.appendVideo(decisionRow({ ...reject, status: 'approved', note: 'second look, form is fine' },
  rejectedRow, ADMIN, '2026-12-20T09:00:00.000Z', bench.provider, bench.videoId));
const history = repo.history(bench.key);
eq('history keeps every decision, newest first',
  history.map((r) => r.status), ['approved', 'rejected', 'verified']);
eq('the newest decision is the effective one',
  effectiveVideos(repo.allVideos(), repo.allVideos().filter((r) => r.origin === 'admin'))
    .find((r) => r.key === bench.key)?.status, 'approved');
eq('the earlier decision still names its own reviewer and time',
  history[1].reviewedBy === ADMIN && history[1].checkedAt === NOW, true);
eq('the second decision points at the first', later.replaces, rowRef(rejectedRow));

// --- what the member screen may show
const clips = approvedClips(repo.allVideos(), null);
eq('only approved rows become clips', Object.keys(clips), ['ex.barbell-bench-press']);
eq('an exercise with no approved video has no clips at all',
  clips['ex.lat-pulldown'], undefined);
eq('a null cap means every approved clip',
  clips['ex.barbell-bench-press'].length, 1);
eq('a zero cap means none', approvedClips(repo.allVideos(), 0), {});
eq('the clip carries the title and url the row holds',
  clips['ex.barbell-bench-press'][0], { title: bench.title, url: bench.url });

// --- bulk approve: one row per video, all named
const selected = undecided(repo.allVideos()).slice(0, 3);
eq('bulk selection only offers undecided rows', selected.every((r) => r.status === 'verified' || r.status === 'proposed'), true);
const bulkRepo = memoryRepository();
const bulkNow = '2026-12-13T22:30:00.000Z';
const written = selected.map((row) =>
  bulkRepo.appendVideo(decisionRow({ key: row.key, exerciseId: row.exerciseId, title: row.title, url: row.url, status: 'approved' },
    row, ADMIN, bulkNow, row.provider, row.videoId)));
eq('bulk approve writes one row per selected video', written.length, selected.length);
eq('each row carries the same reviewer and the same timestamp',
  written.every((r) => r.reviewedBy === ADMIN && r.checkedAt === bulkNow), true);
eq('each row names its own exercise and video',
  written.map((r) => r.exerciseId), selected.map((r) => r.exerciseId));
eq('and no row is written for a video nobody selected',
  bulkRepo.allVideos().filter((r) => r.origin === 'admin').length, selected.length);

// --- urls
eq('a watch url parses to its id', parseVideoUrl('https://www.youtube.com/watch?v=vcBig73ojpE'), { provider: 'youtube', videoId: 'vcBig73ojpE' });
eq('a short url parses too', parseVideoUrl('https://youtu.be/f_OGBg2KxgY'), { provider: 'youtube', videoId: 'f_OGBg2KxgY' });
eq('a vimeo url parses to its id', parseVideoUrl('https://vimeo.com/123456789'), { provider: 'vimeo', videoId: '123456789' });
eq('an unparseable url is refused, not guessed', parseVideoUrl('not a url'), null);
eq('the key is the exercise plus the provider id', videoKey('ex.cable-fly', '60Ai9_c60xg'), 'ex.cable-fly|60Ai9_c60xg');

// --- the draft rule, as the member component sees it
const draftClips = approvedClips(SEED_VIDEO_ROWS, null);
eq('a draft exercise with only a verified video shows no Watch link', draftClips['ex.barbell-bench-press'], undefined);

console.log(`checks passed: ${passed}`);
if (failures.length) {
  console.log(`FAILURES (${failures.length}):`);
  for (const failure of failures) console.log(' - ' + failure);
  process.exitCode = 1;
}
