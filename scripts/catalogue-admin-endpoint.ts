/**
 * The catalogue admin endpoint over real HTTP, against a real Express stack.
 *
 * The policy fixtures call the planner directly. This script does what the admin
 * screen does: mounts the handlers on Express, listens on a port, and issues real
 * fetch requests with real signed session tokens. Storage is the in-memory store, so
 * the whole chain runs without a database: HTTP -> auth -> policy -> append -> JSON.
 *
 * It covers the four cases the contract names as the ones that must not drift:
 *   - a client that sends its own reviewer and timestamp (both ignored),
 *   - a bulk where one item is stale and the rest land,
 *   - a non-admin caller (refused, nothing written),
 *   - a rejected row staying rejected when an older row is re-sent.
 *
 * Run with: npx tsx scripts/catalogue-admin-endpoint.ts
 */
import express from 'express';
import { signToken } from '../server/security.js';
import {
  handleCatalogueAdminExercises,
  handleCatalogueAdminVideoBulk,
  handleCatalogueAdminVideos,
} from '../server/catalogueAdminApi.js';
import { handleCatalogueReference } from '../server/catalogueApi.js';
import {
  CatalogueAdminStore,
  memoryCatalogueAdminStore,
  setCatalogueAdminStore,
} from '../server/catalogueAdminStore.js';
import { effectiveVideoRows, listAdminExercises } from '../server/catalogueAdminPolicy.js';
import { SEED_VIDEO_ROWS } from '../src/lib/exerciseCatalog/library/videos.js';
import { rowRef } from '../src/lib/exerciseCatalog/library/repository.js';

/**
 * The fixtures never hardcode a seed video id: the seed is the anatomy side's file and
 * it moves. A row is looked up by exercise and the ref comes from the row itself.
 */
const seedFor = (exerciseId: string) => {
  const row = SEED_VIDEO_ROWS.find((candidate) => candidate.exerciseId === exerciseId);
  if (!row) throw new Error(`no seed video row for ${exerciseId}`);
  return row;
};
const seedRef = (exerciseId: string) => rowRef(seedFor(exerciseId));
import {
  EntitlementStore,
  saveEntitlementConfig,
  setEntitlementStore,
} from '../server/entitlements.js';

process.env.SESSION_SECRET = 'q'.repeat(48);

let passed = 0;
const failures: string[] = [];
function check(name: string, ok: boolean, detail?: string) {
  if (ok) {
    passed += 1;
    console.log(`  ok   ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    failures.push(name);
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

const adminToken = signToken({
  typ: 'session',
  sub: 'acc-ebrahim',
  u: 'ebrahim',
  role: 'admin',
  src: 'adminAccount',
});
const memberToken = signToken({
  typ: 'session',
  sub: 'acc-hassan',
  u: 'hassan',
  role: 'user',
  src: 'userAccount',
});

function memoryEntitlementStore(seed: any = null): EntitlementStore {
  let config = seed;
  const usage: Record<string, number> = {};
  return {
    async readConfig() {
      return config;
    },
    async writeConfig(next) {
      config = next;
    },
    async readUsage(u, d) {
      return usage[`${u}_${d}`] || 0;
    },
    async addUsage(u, d, delta) {
      usage[`${u}_${d}`] = (usage[`${u}_${d}`] || 0) + delta;
    },
  };
}

const openPackage = (videos: number) => ({
  id: `open-${videos}`,
  nameEn: 'Open',
  nameAr: 'مفتوحة',
  charts: { mode: 'all', allowed: ['volume'], max: null },
  themes: { mode: 'all', allowed: ['volt'], max: null },
  bot: { enabled: false, commands: [], dailyMessages: null, dataScope: 'summary' },
  anatomy: { enabled: true, maxRegions: null },
  reference: { enabled: true, maxRegions: null, maxExercisesPerMuscle: null, maxVideosPerExercise: videos },
});

async function main() {
  const store: CatalogueAdminStore = memoryCatalogueAdminStore();
  setCatalogueAdminStore(store);

  const app = express();
  app.use(express.json());
  app.all('/api/catalogue/reference', handleCatalogueReference);
  app.all('/api/catalogue/admin/exercises', handleCatalogueAdminExercises);
  app.all('/api/catalogue/admin/videos/bulk', handleCatalogueAdminVideoBulk);
  app.all('/api/catalogue/admin/videos', handleCatalogueAdminVideos);

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', () => r()));
  const port = (server.address() as any).port;
  const base = `http://127.0.0.1:${port}`;

  type Call = { token?: string | null; body?: any; cookie?: string };
  const call = async (method: string, path: string, opts: Call = {}) => {
    const headers: Record<string, string> = {};
    if (opts.token) headers.authorization = `Bearer ${opts.token}`;
    if (opts.cookie) headers.cookie = opts.cookie;
    if (opts.body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    const body: any = await res.json().catch(() => null);
    return { status: res.status, body };
  };

  const admin = (method: string, path: string, body?: any) =>
    call(method, path, { token: adminToken, body });
  const history = (exerciseId: string) =>
    admin('GET', `/api/catalogue/admin/videos?exerciseId=${encodeURIComponent(exerciseId)}`);

  console.log('\n1. Who may call it');
  {
    const anon = await call('GET', '/api/catalogue/admin/exercises');
    check('no session is 401', anon.status === 401, String(anon.status));
    check('and says Unauthorized', anon.body?.error === 'Unauthorized', String(anon.body?.error));

    const member = await call('GET', '/api/catalogue/admin/exercises', { token: memberToken });
    check('a signed-in member is 403', member.status === 403, String(member.status));
    check('with the admin_only code', member.body?.code === 'admin_only', String(member.body?.code));

    const memberWrite = await call('POST', '/api/catalogue/admin/videos', {
      token: memberToken,
      body: { exerciseId: 'ex.cable-fly', url: seedFor('ex.cable-fly').url, status: 'approved' },
    });
    check('a member cannot write a decision', memberWrite.status === 403, String(memberWrite.status));
    check('and nothing was stored', (await store.read()).videos.length === 0, String((await store.read()).videos.length));

    const adminList = await admin('GET', '/api/catalogue/admin/exercises');
    check('an admin session is 200', adminList.status === 200, String(adminList.status));
    check('the list reports the catalogue total', adminList.body?.total === 42, String(adminList.body?.total));

    const viaCookie = await call('GET', '/api/catalogue/admin/exercises', { cookie: `session=${adminToken}` });
    check('the session cookie works too', viaCookie.status === 200, String(viaCookie.status));
  }

  console.log('\n2. The client cannot name the reviewer or the clock');
  {
    const before = Date.now();
    const written = await admin('POST', '/api/catalogue/admin/videos', {
      exerciseId: 'ex.cable-fly',
      url: seedFor('ex.cable-fly').url,
      title: 'Cable Flye',
      status: 'approved',
      replaces: seedRef('ex.cable-fly'),
      // Both of these are a client trying to write its own audit trail.
      reviewedBy: 'intruder',
      checkedAt: '2000-01-01T00:00:00.000Z',
    });
    const after = Date.now();
    check('the decision is stored', written.status === 201, String(written.status));
    check('reviewedBy is the signed-in admin', written.body?.row?.reviewedBy === 'ebrahim', String(written.body?.row?.reviewedBy));
    check(
      'checkedAt is the server clock, not the client value',
      written.body?.row?.checkedAt !== '2000-01-01T00:00:00.000Z' &&
        Math.abs(Date.parse(written.body?.row?.checkedAt) - (before + after) / 2) < 60_000,
      String(written.body?.row?.checkedAt)
    );
    check('the row is marked as an admin decision', written.body?.row?.origin === 'admin', String(written.body?.row?.origin));
    check('and it points at what it replaced', written.body?.row?.replaces === seedRef('ex.cable-fly'), String(written.body?.row?.replaces));
    check('the key is exercise plus provider id', written.body?.row?.key === seedFor('ex.cable-fly').key, String(written.body?.row?.key));

    const rows = await history('ex.cable-fly');
    check('history has the seed and the decision', rows.body?.rows?.length === 2, String(rows.body?.rows?.length));
    check('newest first', rows.body?.rows?.[0]?.origin === 'admin' && rows.body?.rows?.[1]?.origin === 'seed');
    check('the history keeps the server stamp', rows.body?.rows?.[0]?.checkedAt === written.body?.row?.checkedAt);
    check('the seed row is untouched', rows.body?.rows?.[1]?.reviewedBy === 'agent seed-v1', String(rows.body?.rows?.[1]?.reviewedBy));
  }

  console.log('\n3. A bulk where one item is stale and the rest land');
  {
    // The screen approved the bench press first; its newest row is now the admin one.
    const first = await admin('POST', '/api/catalogue/admin/videos', {
      exerciseId: 'ex.barbell-bench-press',
      url: seedFor('ex.barbell-bench-press').url,
      title: seedFor('ex.barbell-bench-press').title,
      status: 'approved',
      replaces: seedRef('ex.barbell-bench-press'),
    });
    check('the bench press decision lands first', first.status === 201, String(first.status));

    const bulk = await admin('POST', '/api/catalogue/admin/videos/bulk', {
      decisions: [
        {
          exerciseId: 'ex.incline-dumbbell-press',
          url: seedFor('ex.incline-dumbbell-press').url,
          title: seedFor('ex.incline-dumbbell-press').title,
          status: 'approved',
          replaces: seedRef('ex.incline-dumbbell-press'),
        },
        {
          // Stale on purpose: cable fly has already moved past its seed row.
          exerciseId: 'ex.cable-fly',
          url: seedFor('ex.cable-fly').url,
          title: 'Cable Flye',
          status: 'rejected',
          replaces: seedRef('ex.cable-fly'),
        },
        {
          exerciseId: 'ex.back-squat',
          url: seedFor('ex.back-squat').url,
          title: seedFor('ex.back-squat').title,
          status: 'approved',
          replaces: seedRef('ex.back-squat'),
          reviewedBy: 'mallory',
        },
      ],
    });
    check('the bulk answers 207', bulk.status === 207, String(bulk.status));
    check('two rows were written', bulk.body?.written === 2, String(bulk.body?.written));
    check('one result per item', bulk.body?.results?.length === 3, String(bulk.body?.results?.length));
    check(
      'the first item landed',
      bulk.body?.results?.[0]?.status === 'written' && bulk.body?.results?.[0]?.key === seedFor('ex.incline-dumbbell-press').key,
      JSON.stringify(bulk.body?.results?.[0])
    );
    check(
      'the stale item is named stale_decision',
      bulk.body?.results?.[1]?.status === 'stale_decision' && bulk.body?.results?.[1]?.key === seedFor('ex.cable-fly').key,
      JSON.stringify(bulk.body?.results?.[1])
    );
    check(
      'the third item landed despite the stale one',
      bulk.body?.results?.[2]?.status === 'written',
      JSON.stringify(bulk.body?.results?.[2])
    );

    const incline = await history('ex.incline-dumbbell-press');
    const squat = await history('ex.back-squat');
    check(
      'the batch shares one checkedAt',
      incline.body?.rows?.[0]?.checkedAt === squat.body?.rows?.[0]?.checkedAt,
      `${incline.body?.rows?.[0]?.checkedAt} vs ${squat.body?.rows?.[0]?.checkedAt}`
    );
    check('the batch shares one reviewer', incline.body?.rows?.[0]?.reviewedBy === 'ebrahim' && squat.body?.rows?.[0]?.reviewedBy === 'ebrahim');
    check('a reviewer sent inside a bulk item is ignored', squat.body?.rows?.[0]?.reviewedBy !== 'mallory', String(squat.body?.rows?.[0]?.reviewedBy));

    const fly = await history('ex.cable-fly');
    check(
      'the stale item did not overwrite the earlier decision',
      fly.body?.rows?.[0]?.status === 'approved' && fly.body?.rows?.length === 2,
      `${fly.body?.rows?.[0]?.status} / ${fly.body?.rows?.length}`
    );

    const empty = await admin('POST', '/api/catalogue/admin/videos/bulk', { decisions: [] });
    check('an empty bulk is refused', empty.status === 400, String(empty.status));
    check('with invalid_body', empty.body?.code === 'invalid_body', String(empty.body?.code));
  }

  console.log('\n4. A rejection stays rejected when an older row is re-sent');
  {
    const rejected = await admin('POST', '/api/catalogue/admin/videos', {
      exerciseId: 'ex.lat-pulldown',
      url: seedFor('ex.lat-pulldown').url,
      title: seedFor('ex.lat-pulldown').title,
      status: 'rejected',
      note: 'does not show the setup the catalogue reviews against',
      replaces: seedRef('ex.lat-pulldown'),
    });
    check('the rejection is stored', rejected.status === 201 && rejected.body?.row?.status === 'rejected', String(rejected.status));

    // The same decision, sent again from a screen that had not reloaded.
    const again = await admin('POST', '/api/catalogue/admin/videos', {
      exerciseId: 'ex.lat-pulldown',
      url: seedFor('ex.lat-pulldown').url,
      title: seedFor('ex.lat-pulldown').title,
      status: 'verified',
      replaces: seedRef('ex.lat-pulldown'),
    });
    check('the older row is refused as stale', again.status === 409, String(again.status));
    check('with stale_decision', again.body?.code === 'stale_decision', String(again.body?.code));

    const rows = await history('ex.lat-pulldown');
    check('the rejection is still the newest row', rows.body?.rows?.[0]?.status === 'rejected', String(rows.body?.rows?.[0]?.status));
    check('and the refusal wrote nothing', rows.body?.rows?.length === 2, String(rows.body?.rows?.length));

    const rejectedList = await admin('GET', '/api/catalogue/admin/exercises?videoStatus=rejected');
    const ids = (rejectedList.body?.exercises || []).map((row: any) => row.id);
    check('the rejected video is listed under rejected', ids.includes('ex.lat-pulldown'), ids.join(','));
    check('and only it', rejectedList.body?.total === 1, String(rejectedList.body?.total));

    const approvedList = await admin('GET', '/api/catalogue/admin/exercises?videoStatus=approved');
    const approvedIds = (approvedList.body?.exercises || []).map((row: any) => row.id);
    check('a rejected video is not in the approved list', !approvedIds.includes('ex.lat-pulldown'), approvedIds.join(','));
  }

  console.log('\n5. Catalogue-field decisions, and the muscle move that needs a review');
  {
    const noReview = await admin('POST', '/api/catalogue/admin/exercises', {
      exerciseId: 'ex.machine-chest-press',
      muscle: 'chest',
      region: 'chest-mid',
      status: 'reviewed',
    });
    check('a muscle move without reviewed is refused', noReview.status === 400, String(noReview.status));
    check('with review_required', noReview.body?.code === 'review_required', String(noReview.body?.code));
    const afterRefusal = await admin('GET', '/api/catalogue/admin/exercises?q=machine-chest-press');
    check('nothing was written by the refusal', afterRefusal.body?.exercises?.[0]?.status === 'draft', String(afterRefusal.body?.exercises?.[0]?.status));

    const reviewed = await admin('POST', '/api/catalogue/admin/exercises', {
      exerciseId: 'ex.machine-chest-press',
      name: { en: 'Machine Chest Press', ar: 'بنش برس جهاز' },
      muscle: 'chest',
      region: 'chest-mid',
      angle: 'flat',
      pattern: 'press',
      equipment: 'machine',
      primaryForMuscle: true,
      status: 'reviewed',
      note: 'reviewed against the machine fixed path',
      reviewed: true,
      reviewedBy: 'intruder',
      checkedAt: '2000-01-01T00:00:00.000Z',
    });
    check('a reviewed move is accepted', reviewed.status === 201, String(reviewed.status));
    check('the server owns the reviewer', reviewed.body?.row?.reviewedBy === 'ebrahim', String(reviewed.body?.row?.reviewedBy));
    check('the server owns the timestamp', reviewed.body?.row?.checkedAt !== '2000-01-01T00:00:00.000Z', String(reviewed.body?.row?.checkedAt));
    check('the decision records the muscle it moved to', reviewed.body?.row?.muscle === 'chest', String(reviewed.body?.row?.muscle));

    const listed = await admin('GET', '/api/catalogue/admin/exercises?q=machine-chest-press');
    check('the list shows the decided status', listed.body?.exercises?.[0]?.status === 'reviewed', String(listed.body?.exercises?.[0]?.status));
    check('the list shows the decided reviewer', listed.body?.exercises?.[0]?.reviewedBy === 'ebrahim', String(listed.body?.exercises?.[0]?.reviewedBy));

    const mismatch = await admin('POST', '/api/catalogue/admin/exercises', {
      exerciseId: 'ex.machine-chest-press',
      muscle: 'chest',
      region: 'back-lats',
      reviewed: true,
    });
    check('a region from another muscle is refused', mismatch.status === 400, String(mismatch.status));
    check('with region_muscle_mismatch', mismatch.body?.code === 'region_muscle_mismatch', String(mismatch.body?.code));

    const unknown = await admin('POST', '/api/catalogue/admin/exercises', { exerciseId: 'ex.not-real', status: 'reviewed' });
    check('an unknown exercise is refused', unknown.status === 400 && unknown.body?.code === 'unknown_exercise', String(unknown.status));

    const badAngle = await admin('POST', '/api/catalogue/admin/exercises', { exerciseId: 'ex.pec-deck', angle: 'sideways' });
    check('an unknown angle is refused', badAngle.status === 400 && badAngle.body?.code === 'invalid_field', String(badAngle.status));

    const badName = await admin('POST', '/api/catalogue/admin/exercises', { exerciseId: 'ex.pec-deck', name: { en: 'Pec Deck' } });
    check('a half name is refused', badName.status === 400 && badName.body?.code === 'invalid_field', String(badName.status));

    const renamed = await admin('POST', '/api/catalogue/admin/exercises', {
      exerciseId: 'ex.pec-deck',
      name: { en: 'Pec Deck Fly', ar: 'بيك ديك' },
      status: 'reviewed',
    });
    check('a field-only decision is accepted', renamed.status === 201, String(renamed.status));
    const renamedList = await admin('GET', '/api/catalogue/admin/exercises?q=pec deck');
    check('and the new name is what the list shows', renamedList.body?.exercises?.[0]?.name?.en === 'Pec Deck Fly', String(renamedList.body?.exercises?.[0]?.name?.en));

    const staleExercise = await admin('POST', '/api/catalogue/admin/exercises', {
      exerciseId: 'ex.pec-deck',
      status: 'retired',
      replaces: 'ex.pec-deck#0',
    });
    check('an exercise decision on a superseded row is refused', staleExercise.status === 409, String(staleExercise.status));

    const unknownVideo = await admin('POST', '/api/catalogue/admin/videos', {
      exerciseId: 'ex.not-real',
      url: 'https://www.youtube.com/watch?v=60Ai9_c60xg',
      status: 'approved',
    });
    check('an unknown exercise cannot get a video', unknownVideo.status === 400 && unknownVideo.body?.code === 'unknown_exercise', String(unknownVideo.status));

    const badUrl = await admin('POST', '/api/catalogue/admin/videos', {
      exerciseId: 'ex.cable-fly',
      url: 'not a link',
      status: 'approved',
    });
    check('an unrecognised URL is refused', badUrl.status === 400 && badUrl.body?.code === 'invalid_video_url', String(badUrl.status));

    const vimeo = await admin('POST', '/api/catalogue/admin/videos', {
      exerciseId: 'ex.pec-deck',
      url: 'https://vimeo.com/123456789',
      title: 'Pec Deck, coached',
      status: 'proposed',
    });
    check('a vimeo link is stored with its provider', vimeo.body?.row?.provider === 'vimeo' && vimeo.body?.row?.videoId === '123456789', JSON.stringify(vimeo.body?.row?.provider));
    const shortLink = await admin('POST', '/api/catalogue/admin/videos', {
      exerciseId: 'ex.push-up',
      url: 'https://youtu.be/abcdef12345',
      title: 'Push-Up, coached',
      status: 'proposed',
    });
    check('a youtu.be link resolves to the same provider id', shortLink.body?.row?.videoId === 'abcdef12345', String(shortLink.body?.row?.videoId));

    // The match judgement belongs to the row: a new link starts exact, an admin can say
    // it is a variant, and a later decision on the same link keeps that judgement.
    const variant = await admin('POST', '/api/catalogue/admin/videos', {
      exerciseId: 'ex.decline-bench-press',
      url: seedFor('ex.decline-bench-press').url,
      title: seedFor('ex.decline-bench-press').title,
      status: 'verified',
      match: 'variant',
      matchNote: 'feet are strapped down, the reviewed setup is not',
      replaces: seedRef('ex.decline-bench-press'),
    });
    check('an admin can record a variant', variant.body?.row?.match === 'variant', String(variant.body?.row?.match));
    check('with what differs', String(variant.body?.row?.matchNote || '').includes('strapped'), String(variant.body?.row?.matchNote));
    const kept = await admin('POST', '/api/catalogue/admin/videos', {
      exerciseId: 'ex.decline-bench-press',
      url: seedFor('ex.decline-bench-press').url,
      title: seedFor('ex.decline-bench-press').title,
      status: 'approved',
      replaces: `ex.decline-bench-press|${seedFor('ex.decline-bench-press').videoId}#${variant.body?.row?.seq}`,
    });
    check('a later decision keeps the match judgement', kept.body?.row?.match === 'variant', String(kept.body?.row?.match));
    const badMatch = await admin('POST', '/api/catalogue/admin/videos', {
      exerciseId: 'ex.pec-deck',
      url: 'https://youtu.be/zzzzz11111',
      title: 'Pec deck',
      status: 'verified',
      match: 'sideways',
    });
    check('an unknown match is refused', badMatch.status === 400 && badMatch.body?.code === 'invalid_field', String(badMatch.status));
    const freshMatch = await admin('POST', '/api/catalogue/admin/videos', {
      exerciseId: 'ex.plank',
      url: 'https://youtu.be/ppppp22222',
      title: 'Plank, coached',
      status: 'proposed',
    });
    check('a new link starts as exact', freshMatch.body?.row?.match === 'exact', String(freshMatch.body?.row?.match));
  }

  console.log('\n6. The list: filters, paging and the effective video');
  {
    const page1 = await admin('GET', '/api/catalogue/admin/exercises?limit=2');
    check('limit is honoured', page1.body?.exercises?.length === 2, String(page1.body?.exercises?.length));
    check('a cursor comes back', typeof page1.body?.cursor === 'string', String(page1.body?.cursor));
    const page2 = await admin(`GET`, `/api/catalogue/admin/exercises?limit=2&cursor=${encodeURIComponent(page1.body?.cursor || '')}`);
    const ids1 = (page1.body?.exercises || []).map((row: any) => row.id);
    const ids2 = (page2.body?.exercises || []).map((row: any) => row.id);
    check('the second page continues after the cursor', ids2.length === 2 && !ids2.some((id: string) => ids1.includes(id)), ids2.join(','));
    check('the total is the filtered total, not the page size', page1.body?.total === 42, String(page1.body?.total));

    const clamped = await admin('GET', '/api/catalogue/admin/exercises?limit=500');
    check('limit is capped at 200', clamped.body?.applied?.limit === 200, String(clamped.body?.applied?.limit));

    // Section 5 signed machine-chest-press off, so cable-pullover is the only draft left.
    const drafts = await admin('GET', '/api/catalogue/admin/exercises?status=draft');
    check('the draft that is still unreviewed is found', drafts.body?.total === 1, String(drafts.body?.total));

    const chest = await admin('GET', '/api/catalogue/admin/exercises?muscle=chest');
    check('every chest row names chest', (chest.body?.exercises || []).every((row: any) => row.muscle === 'chest'));
    check('the chest list is not empty', (chest.body?.total || 0) > 0, String(chest.body?.total));

    const search = await admin('GET', '/api/catalogue/admin/exercises?q=bench');
    check('search finds the bench movements', (search.body?.exercises || []).some((row: any) => row.id === 'ex.barbell-bench-press'));

    const none = await admin('GET', '/api/catalogue/admin/exercises?videoStatus=none');
    const seedExercises = new Set(SEED_VIDEO_ROWS.map((row) => row.exerciseId));
    check(
      'the exercises with no video are the ones the seed has no row for',
      none.body?.total === 42 - seedExercises.size,
      `${none.body?.total} vs ${42 - seedExercises.size}`
    );
    check('and none of them carries a video', (none.body?.exercises || []).every((row: any) => row.video === null));

    const approved = await admin('GET', '/api/catalogue/admin/exercises?videoStatus=approved');
    const bench = (approved.body?.exercises || []).find((row: any) => row.id === 'ex.barbell-bench-press');
    check('the effective video is the newest decision', bench?.video?.status === 'approved', String(bench?.video?.status));
    check('and it carries the server reviewer', bench?.video?.reviewedBy === 'ebrahim', String(bench?.video?.reviewedBy));

    const verifiedLeft = await admin('GET', '/api/catalogue/admin/exercises?videoStatus=verified');
    const decided = new Set((await store.read()).videos.map((row) => row.exerciseId));
    check(
      'the seed rows nobody decided are still verified',
      verifiedLeft.body?.total === seedExercises.size - decided.size,
      `${verifiedLeft.body?.total} vs ${seedExercises.size - decided.size}`
    );
  }

  console.log('\n7. Method and input guards');
  {
    const put = await admin('PUT', '/api/catalogue/admin/exercises');
    check('PUT on the exercise list is 405', put.status === 405, String(put.status));
    const putVideo = await admin('PUT', '/api/catalogue/admin/videos');
    check('PUT on the video list is 405', putVideo.status === 405, String(putVideo.status));
    const getBulk = await admin('GET', '/api/catalogue/admin/videos/bulk');
    check('GET on the bulk path is 405', getBulk.status === 405, String(getBulk.status));
    const noId = await admin('GET', '/api/catalogue/admin/videos');
    check('history without an exercise is 400', noId.status === 400, String(noId.status));
    check('with missing_exercise_id', noId.body?.code === 'missing_exercise_id', String(noId.body?.code));
    const unknownHistory = await admin('GET', '/api/catalogue/admin/videos?exerciseId=ex.not-real');
    check('history for an unknown exercise is 400', unknownHistory.status === 400 && unknownHistory.body?.code === 'unknown_exercise', String(unknownHistory.status));
  }

  console.log('\n8. What a member sees: approved clips only, inside the package cap');
  {
    setEntitlementStore(memoryEntitlementStore());
    await saveEntitlementConfig(
      {
        version: 1,
        defaultPackageId: 'open-1',
        packages: [openPackage(1) as any],
        assignments: { hassan: { packageId: 'open-1' } },
        globalDisabled: [],
      },
      'admin'
    );
    const one = await call('GET', '/api/catalogue/reference?muscle=chest', { token: memberToken });
    const exercises = (one.body?.section?.regions || []).flatMap((region: any) =>
      region.angles.flatMap((angle: any) => angle.exercises)
    );
    const benchRow = exercises.find((row: any) => row.id === 'ex.barbell-bench-press');
    check('the approved bench clip reaches the member', benchRow?.videos?.length === 1, JSON.stringify(benchRow?.videos));
    check('the cap holds at one', exercises.every((row: any) => (row.videos || []).length <= 1));
    // pec-deck's only row is proposed: a clip exists for it, but nobody approved it.
    const proposedOnly = exercises.find((row: any) => row.id === 'ex.pec-deck');
    check('a proposed clip is not sent', (proposedOnly?.videos || []).length === 0, JSON.stringify(proposedOnly?.videos));
    check('the package still reports its slot count', benchRow?.videoSlots === 1, String(benchRow?.videoSlots));

    await saveEntitlementConfig(
      {
        version: 2,
        defaultPackageId: 'open-0',
        packages: [openPackage(0) as any],
        assignments: { hassan: { packageId: 'open-0' } },
        globalDisabled: [],
      },
      'admin'
    );
    const zero = await call('GET', '/api/catalogue/reference?muscle=chest', { token: memberToken });
    const zeroExercises = (zero.body?.section?.regions || []).flatMap((region: any) =>
      region.angles.flatMap((angle: any) => angle.exercises)
    );
    check('a package with no video slots gets none', zeroExercises.every((row: any) => (row.videos || []).length === 0));
  }

  console.log('\n9. The policy without HTTP, on the same store');
  {
    const rows = await store.read();
    const effective = effectiveVideoRows(rows.videos);
    // One effective row per video: the seed's rows plus the links this script added.
    const addedKeys = new Set(rows.videos.filter((row) => !SEED_VIDEO_ROWS.some((seed) => seed.key === row.key)).map((row) => row.key));
    check(
      'one effective row per video, seed and decided alike',
      effective.length === SEED_VIDEO_ROWS.length + addedKeys.size,
      `${effective.length} vs ${SEED_VIDEO_ROWS.length + addedKeys.size}`
    );
    check('the rejected row is the effective one for its video', effective.find((row) => row.exerciseId === 'ex.lat-pulldown')?.status === 'rejected');
    const listed = listAdminExercises(rows, {});
    check('the planner lists the whole catalogue', listed.exercises.length === 42, String(listed.exercises.length));
    check('every row names the muscle it trains', listed.exercises.every((row) => Boolean(row.muscle) && Boolean(row.region)));
  }

  server.close();
  console.log(`\n${passed} checks passed, ${failures.length} failed`);
  if (failures.length) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
