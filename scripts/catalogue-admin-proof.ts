/**
 * Checks for the catalogue's append-only rules, the admin API mapping, and the member
 * read path.
 *
 * These are the rules that rot silently: a rejection that comes back after a re-import,
 * a bulk approve reported as fully written when the server refused a row, a clip shown
 * for an exercise that has no approved video. Each one is asserted here.
 */
import {
  approvedClips, clipsFor, decisionRow, effectiveVideos, mapAppendFailure, mapBulkResponse,
  memoryRepository, parseVideoUrl, rowRef, undecided, videoKey,
} from '../src/lib/exerciseCatalog/library/repository';
import { SEED_VIDEO_ROWS } from '../src/lib/exerciseCatalog/library/videos';
import { parseServerReference } from '../src/lib/exerciseCatalog/referenceSource';
import type { VideoDecision, VideoRow } from '../src/lib/exerciseCatalog/library/types';

let passed = 0;
const failures: string[] = [];
const eq = (name: string, actual: unknown, expected: unknown) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) passed += 1;
  else failures.push(`${name} :: ${a} vs ${e}`);
};

const ADMIN = 'ebrahim';
const NOW = '2026-12-13T22:10:00.000Z';
const repo = memoryRepository();

// --- the seed
eq('the seed ships forty-two verified rows', SEED_VIDEO_ROWS.length, 42);
eq('every seed row is verified, none approved', [...new Set(SEED_VIDEO_ROWS.map((r) => r.status))], ['verified']);
eq('every seed row names who checked it and when',
  SEED_VIDEO_ROWS.every((r) => ['agent seed-v1', 'agent seed-v2'].includes(r.reviewedBy) && r.checkedAt.startsWith('2026-12-13')), true);
// Five, not seven: the bench press and lateral raise rows were replaced on 2026-12-13 by
// the pass that made every link land on the movement, so they carry that pass's reviewer.
eq('five of the first seven keep the first batch reviewer',
  SEED_VIDEO_ROWS.filter((r) => r.reviewedBy === 'agent seed-v1').length, 5);
eq('a row whose equipment differs is a variant that names the difference',
  SEED_VIDEO_ROWS.find((r) => r.exerciseId === 'ex.machine-chest-press')?.matchNote,
  'plate-loaded chest press, not the generic seated machine');
eq('a start second is written into the link itself',
  SEED_VIDEO_ROWS.filter((r) => r.startSeconds !== undefined).every((r) => r.url.endsWith(`&t=${r.startSeconds}`)), true);
eq('a start second never arrives without the frame check behind it',
  SEED_VIDEO_ROWS.filter((r) => r.startSeconds !== undefined).every((r) => r.frameCheck === 'passed' && r.derivedFrom !== undefined), true);
eq('a row with no demo says so instead of guessing a second',
  Boolean(SEED_VIDEO_ROWS.find((r) => r.exerciseId === 'ex.pull-up')?.note?.startsWith('needs a video:')), true);
eq('every row states whether it matches the catalogue exactly',
  SEED_VIDEO_ROWS.every((r) => r.match === 'exact' || r.match === 'variant'), true);
eq('a variant row would have to say what differs',
  SEED_VIDEO_ROWS.filter((r) => r.match === 'variant').every((r) => Boolean(r.matchNote)), true);
eq('the three precision replacements are in place',
  ['ex.pec-deck', 'ex.back-extension', 'ex.cable-lateral-raise'].map((id) => SEED_VIDEO_ROWS.find((r) => r.exerciseId === id)?.channel),
  ['LIVESTRONG', 'Rogue Fitness', 'PureGym']);
eq('a row from outside the approved three says so in its note',
  ['ex.seated-calf-raise', 'ex.cable-pullover'].map((id) => SEED_VIDEO_ROWS.find((r) => r.exerciseId === id)?.note),
  ['outside the approved three', 'outside the approved three']);
eq('every catalogue exercise now has a checked video',
  new Set(SEED_VIDEO_ROWS.map((r) => r.exerciseId)).size, 42);

// --- a rejection stays rejected
const bench = SEED_VIDEO_ROWS.find((r) => r.exerciseId === 'ex.barbell-bench-press')!;
const reject: VideoDecision = {
  key: bench.key, exerciseId: bench.exerciseId, title: bench.title, url: bench.url,
  status: 'rejected', note: 'bar path does not match the reviewed setup',
};
const rejectedResult = await repo.appendVideo(decisionRow(reject, bench, ADMIN, NOW, bench.provider, bench.videoId));
eq('the write reports that it landed', rejectedResult.ok, true);
const rejectedRow = rejectedResult.ok ? rejectedResult.row : ({} as VideoRow);
eq('the rejection records the signed-in admin', rejectedRow.reviewedBy, ADMIN);
eq('the rejection records its own timestamp', rejectedRow.checkedAt, NOW);
eq('the rejection points at the row it replaced', rejectedRow.replaces, rowRef(bench));

const afterReject = await repo.effective();
eq('the effective row for that video is rejected', afterReject.find((r) => r.key === bench.key)?.status, 'rejected');
eq('the other forty-one keep their verified status', afterReject.filter((r) => r.status === 'verified').length, 41);

// a re-import: the same seed, again, with a later timestamp and a changed title
const reseed: VideoRow[] = SEED_VIDEO_ROWS.map((r) =>
  r.key === bench.key ? { ...r, checkedAt: '2027-01-05T00:00:00.000Z', title: `${r.title} (re-imported)` } : r);
const storedOnly = (await repo.history(bench.key)).filter((row) => row.origin === 'admin');
const afterReseed = effectiveVideos(reseed, storedOnly);
eq('a later seed row does not resurrect a rejected video', afterReseed.find((r) => r.key === bench.key)?.status, 'rejected');
eq('and the rejected title stays the one that was rejected', afterReseed.find((r) => r.key === bench.key)?.title, bench.title);

// the admin changes their mind later
const later = await repo.appendVideo(decisionRow({ ...reject, status: 'approved', note: 'second look, form is fine' },
  rejectedRow, ADMIN, '2026-12-20T09:00:00.000Z', bench.provider, bench.videoId));
const history = await repo.history(bench.key);
eq('history keeps every decision, newest first', history.map((r) => r.status), ['approved', 'rejected', 'verified']);
eq('the newest decision is the effective one', (await repo.effective()).find((r) => r.key === bench.key)?.status, 'approved');
eq('the earlier decision still names its own reviewer and time', history[1].reviewedBy === ADMIN && history[1].checkedAt === NOW, true);
eq('the second decision points at the first', later.ok ? later.row.replaces : '', rowRef(rejectedRow));

// --- what the member screen may show
const clips = approvedClips(await repo.effective(), null);
eq('only approved rows become clips', Object.keys(clips), ['ex.barbell-bench-press']);
eq('an exercise with no approved video has no clips at all', clips['ex.lat-pulldown'], undefined);
eq('a zero cap means none', approvedClips(await repo.effective(), 0), {});
eq('the clip carries the title and url the row holds',
  clips['ex.barbell-bench-press'][0], { title: bench.title, url: bench.url });

// --- the seam: sample versus library
const samples = { 'ex.lat-pulldown': [{ title: 'sample lat pulldown', url: 'https://example.test/s' }] };
const approvedEmpty = {};
const approvedOne = { 'ex.lat-pulldown': [{ title: 'reviewed lat pulldown', url: 'https://example.test/r' }] };
eq('sample mode keeps the sample clip when the server has none',
  clipsFor('ex.lat-pulldown', 'sample', samples, approvedEmpty), samples['ex.lat-pulldown']);
eq('sample mode is not blanked by an empty server list',
  clipsFor('ex.lat-pulldown', 'sample', samples, { 'ex.lat-pulldown': [] }), samples['ex.lat-pulldown']);
eq('library mode shows only the approved row',
  clipsFor('ex.lat-pulldown', 'library', samples, approvedOne), approvedOne['ex.lat-pulldown']);
eq('library mode shows nothing when nothing is approved',
  clipsFor('ex.lat-pulldown', 'library', samples, approvedEmpty), []);
eq('library mode never falls back to a sample',
  clipsFor('ex.barbell-bench-press', 'library', { 'ex.barbell-bench-press': [{ title: 's', url: 'u' }] }, {}), []);

// --- bulk approve
const selected = undecided(await repo.effective()).slice(0, 3);
eq('bulk selection only offers undecided rows',
  selected.every((r) => r.status === 'verified' || r.status === 'proposed'), true);
const bulkRepo = memoryRepository();
const bulkNow = '2026-12-13T22:30:00.000Z';
const bulkResult = await bulkRepo.appendMany(selected.map((row) =>
  decisionRow({ key: row.key, exerciseId: row.exerciseId, title: row.title, url: row.url, status: 'approved' },
    row, ADMIN, bulkNow, row.provider, row.videoId)));
eq('bulk approve writes one row per selected video', bulkResult.written, selected.length);
eq('every item is reported written', bulkResult.results.map((r) => r.status), selected.map(() => 'written'));
eq('each row names its own exercise', bulkResult.results.map((r) => r.exerciseId), selected.map((r) => r.exerciseId));

// --- the server's refusals, mapped honestly
const stale = mapAppendFailure(409, { code: 'stale_decision', error: 'That decision has been superseded' });
eq('409 is a stale decision, not a generic failure', stale.ok === false ? stale.reason : '', 'stale_decision');
const forbidden = mapAppendFailure(403, { error: 'Admin access required' });
eq('403 is an authorization refusal', forbidden.ok === false ? forbidden.reason : '', 'unauthorized');
const badUrl = mapAppendFailure(400, { code: 'invalid_video_url', error: 'Unrecognised video URL' });
eq('400 keeps the server reason', badUrl.ok === false ? [badUrl.reason, badUrl.message] : [], ['invalid', 'Unrecognised video URL']);

const bulkRows = selected.map((row) => decisionRow({ key: row.key, exerciseId: row.exerciseId, title: row.title, url: row.url, status: 'approved' }, row, ADMIN, bulkNow, row.provider, row.videoId));
const partial = mapBulkResponse(bulkRows, 207, {
  results: [
    { key: bulkRows[0].key, exerciseId: bulkRows[0].exerciseId, status: 'written' },
    { key: bulkRows[1].key, exerciseId: bulkRows[1].exerciseId, status: 'stale_decision', message: 'superseded' },
    { key: bulkRows[2].key, exerciseId: bulkRows[2].exerciseId, status: 'failed', message: 'unknown exercise' },
  ],
});
eq('a partial 207 reports how many landed', partial.written, 1);
eq('and names each row that did not, with its reason',
  partial.results.map((r) => [r.exerciseId, r.status]), [
    [bulkRows[0].exerciseId, 'written'], [bulkRows[1].exerciseId, 'stale_decision'], [bulkRows[2].exerciseId, 'failed'],
  ]);
const refusedBulk = mapBulkResponse(bulkRows, 403, { error: 'Admin access required' });
eq('a refused bulk writes nothing and says so for every row',
  [refusedBulk.written, refusedBulk.results.map((r) => r.status)], [0, bulkRows.map(() => 'failed')]);
eq('a 207 missing a row does not report it as written',
  mapBulkResponse(bulkRows, 207, { results: [{ key: bulkRows[0].key, status: 'written' }] }).results[1].status, 'failed');

// --- urls
eq('a watch url parses to its id', parseVideoUrl('https://www.youtube.com/watch?v=vcBig73ojpE'), { provider: 'youtube', videoId: 'vcBig73ojpE' });
eq('a short url parses too', parseVideoUrl('https://youtu.be/f_OGBg2KxgY'), { provider: 'youtube', videoId: 'f_OGBg2KxgY' });
eq('an unparseable url is refused, not guessed', parseVideoUrl('not a url'), null);
eq('the key is the exercise plus the provider id', videoKey('ex.cable-fly', '60Ai9_c60xg'), 'ex.cable-fly|60Ai9_c60xg');

// --- the documented shape: exercise.videos on a reference answer
const documentedBody = {
  success: true,
  muscle: 'chest',
  section: {
    muscle: 'chest',
    label: { en: 'Chest', ar: 'الصدر' },
    labelKey: 'catalog.muscle.chest',
    bodyView: 'front',
    regions: [{
      region: 'chest-mid',
      label: { en: 'Mid chest', ar: 'منتصف الصدر' },
      labelKey: 'catalog.region.chest-mid',
      angles: [{
        angle: 'flat',
        label: { en: 'Flat', ar: 'مستوي' },
        exercises: [
          {
            id: 'ex.barbell-bench-press', name: { en: 'Barbell Bench Press', ar: 'بنش برس بالبار' },
            region: 'chest-mid', angle: 'flat', pattern: 'press', equipment: 'barbell',
            primaryForMuscle: true, videoSlots: 1,
            videos: [{ title: 'How To Get A Huge Bench Press with Perfect Technique', url: 'https://www.youtube.com/watch?v=vcBig73ojpE' }],
          },
          {
            id: 'ex.push-up', name: { en: 'Push-Up', ar: 'ضغط' },
            region: 'chest-mid', angle: 'flat', pattern: 'press', equipment: 'bodyweight',
            primaryForMuscle: true, videoSlots: 1, videos: [],
          },
        ],
      }],
      exerciseCount: 2,
    }],
    hiddenByRegionCap: 0,
    hiddenByExerciseCap: 0,
    totalExercises: 2,
    capped: false,
    source: 'default',
  },
  applied: { limits: { regionsPerMuscle: null, exercisesPerMuscle: null, videosPerExercise: 1 }, source: 'default', packageId: 'legacy_full' },
};
const documented = parseServerReference(documentedBody);
eq('the documented shape carries approved clips per exercise',
  documented?.approvedVideos, { 'ex.barbell-bench-press': [{ title: 'How To Get A Huge Bench Press with Perfect Technique', url: 'https://www.youtube.com/watch?v=vcBig73ojpE' }] });
eq('an exercise with an empty videos array carries no entry',
  Object.keys(documented?.approvedVideos ?? {}), ['ex.barbell-bench-press']);
eq('the same body feeds the library view for that exercise',
  clipsFor('ex.barbell-bench-press', 'library', {}, documented?.approvedVideos), documented?.approvedVideos?.['ex.barbell-bench-press']);
eq('and no clip for the exercise the server left empty',
  clipsFor('ex.push-up', 'library', { 'ex.push-up': [{ title: 's', url: 'u' }] }, documented?.approvedVideos), []);

// --- the draft rule
eq('a draft exercise with only a verified video shows no Watch link',
  approvedClips(SEED_VIDEO_ROWS, null)['ex.barbell-bench-press'], undefined);

console.log(`checks passed: ${passed}`);
if (failures.length) {
  console.log(`FAILURES (${failures.length}):`);
  for (const failure of failures) console.log(' - ' + failure);
  process.exitCode = 1;
}
