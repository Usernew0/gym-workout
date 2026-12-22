/**
 * The guard that refused every catalogue decision, and the guard still working.
 *
 * A video decision names the row it replaces, and the server refuses the write when that name
 * is not its newest row. The list endpoint nested each video without its origin or sequence
 * number, so the screen named the row "key#0" while the server held "key#seed" or "key#3": every
 * approve and every reject came back 409 «superseded - reload and decide again», on a row nobody
 * else had touched.
 *
 * This file pins both halves: the payload now carries what the name is built from, so a decision
 * on the newest row writes; and a decision that really was superseded is still refused.
 *
 * Run with: npx tsx scripts/catalogue-decision-proof.ts
 */
import { SEED_VIDEO_ROWS } from '../src/lib/exerciseCatalog/library/videos.js';
import { apiRepository, decisionRow, rowRef } from '../src/lib/exerciseCatalog/library/repository.js';
import { effectiveVideoRows, listAdminExercises, planVideoDecision } from '../server/catalogueAdminPolicy.js';
import type { VideoRow } from '../src/lib/exerciseCatalog/library/types.js';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};

const ADMIN = 'ebrahim';
const NOW = '2026-12-21T19:00:00.000Z';
const EXERCISE = 'ex.barbell-bench-press';
const VIDEO_URL = 'https://www.youtube.com/watch?v=EUjh50tLlBo';

/** The screen's own path: the list endpoint, then the rows a client would hold. */
const clientRows = async (stored: VideoRow[]): Promise<VideoRow[]> => {
  const answer = listAdminExercises({ videos: stored, exercises: [] } as never, { limit: '200' });
  const body = JSON.stringify({ success: true, exercises: answer.exercises, cursor: answer.cursor });
  const repository = apiRepository('http://proof.local/api/catalogue/admin', (async () =>
    new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } })) as unknown as typeof fetch);
  return repository.effective();
};

const decide = (
  stored: VideoRow[],
  row: VideoRow | undefined,
  status: 'approved' | 'rejected',
) =>
  planVideoDecision(
    stored,
    decisionRow(
      { key: row?.key ?? `${EXERCISE}|EUjh50tLlBo`, exerciseId: EXERCISE, title: 'How to Do a Barbell Bench Press', url: VIDEO_URL, status },
      row,
      ADMIN,
      NOW,
    ) as never,
    ADMIN,
    NOW,
  );

/* 1. The payload carries what the row's name is built from. */
console.log('\n1. The list says which row it is');
{
  const rows = await clientRows(SEED_VIDEO_ROWS);
  const row = rows.find((candidate) => candidate.exerciseId === EXERCISE);
  check('the client holds a row for the exercise', Boolean(row));
  check('and it knows the row is a seed row', row?.origin === 'seed', row?.origin);
  const server = effectiveVideoRows(SEED_VIDEO_ROWS).find((candidate) => candidate.key === row?.key);
  check('the name the client builds is the name the server holds', rowRef(row!) === rowRef(server!), {
    client: rowRef(row!),
    server: rowRef(server!),
  });
}

/* 2. An approve writes through the guard. */
console.log('\n2. Approve');
let afterApprove: VideoRow[] = [];
{
  const rows = await clientRows(SEED_VIDEO_ROWS);
  const row = rows.find((candidate) => candidate.exerciseId === EXERCISE);
  const result = decide(SEED_VIDEO_ROWS, row, 'approved');
  check('an approve on the newest row is accepted', result.ok, result);
  check('and it carries the seed row it replaced', Boolean(result.row?.replaces), result.row?.replaces);
  afterApprove = result.row ? [{ ...result.row, seq: 1 } as VideoRow] : [];
  check('the stored row is now the newest', effectiveVideoRows(afterApprove).find((r) => r.exerciseId === EXERCISE)?.status === 'approved');
}

/* 3. A reject on the row that approve produced also writes. */
console.log('\n3. Reject, after the approve');
{
  const rows = await clientRows(afterApprove);
  const row = rows.find((candidate) => candidate.exerciseId === EXERCISE);
  check('the client now holds the admin row, not the seed', row?.origin === 'admin' && row?.seq === 1, { origin: row?.origin, seq: row?.seq });
  const result = decide(afterApprove, row, 'rejected');
  check('a reject on the newest row is accepted', result.ok, result);
  check('and it names the row it replaced', result.row?.replaces === rowRef(row!), { replaces: result.row?.replaces, expected: rowRef(row!) });
}

/* 4. The case the guard was built for is still refused. */
console.log('\n4. A genuinely superseded decision');
{
  const rows = await clientRows(afterApprove);
  const stale = rows.find((candidate) => candidate.exerciseId === EXERCISE);
  // A screen that loaded before the approve would still hold the seed row. Point it at the
  // stored history that already has the approve, which is what the server reads.
  const seedRow = SEED_VIDEO_ROWS.find((candidate) => candidate.exerciseId === EXERCISE);
  const result = planVideoDecision(
    afterApprove,
    decisionRow(
      { key: seedRow!.key, exerciseId: EXERCISE, title: seedRow!.title, url: seedRow!.url, status: 'rejected' },
      seedRow,
      ADMIN,
      NOW,
    ) as never,
    ADMIN,
    NOW,
  );
  check('a decision naming an older row is refused', !result.ok, result);
  check('and it is refused as superseded', result.code === 'stale_decision', result.code);
  check('with the row it was about', result.key === seedRow!.key, result.key);
  check('the newest row is still the one that was written', effectiveVideoRows(afterApprove).find((r) => r.exerciseId === EXERCISE)?.seq === 1);
  void stale;
}

/* 5. A decision that names nothing on a row that exists is refused too. */
console.log('\n5. A decision that names nothing');
{
  const result = planVideoDecision(
    afterApprove,
    decisionRow(
      { key: `${EXERCISE}|EUjh50tLlBo`, exerciseId: EXERCISE, title: 't', url: VIDEO_URL, status: 'approved' },
      undefined,
      ADMIN,
      NOW,
    ) as never,
    ADMIN,
    NOW,
  );
  check('naming nothing while a row exists is refused', !result.ok && result.code === 'stale_decision', result);
}

console.log(`\nchecks passed: ${passed}`);
if (failures.length > 0) {
  console.log(`FAILED (${failures.length}):`);
  failures.forEach((failure) => console.log(`  - ${failure}`));
  process.exit(1);
}
console.log('catalogue-decision-proof: all checks passed');
