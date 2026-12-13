/**
 * Prints the literal JSON bodies the catalogue endpoint returns, taken from a running
 * Express server (real HTTP, real signed tokens, in-memory entitlement fixture).
 *
 * Run: npx tsx scripts/catalogue-response-shapes.ts > /tmp/shapes.txt
 */
import express from 'express';
import fs from 'node:fs';
import { signToken } from '../server/security.js';
import { handleCatalogueReference } from '../server/catalogueApi.js';
import { memoryCatalogueAdminStore, setCatalogueAdminStore } from '../server/catalogueAdminStore.js';
import { EntitlementStore, saveEntitlementConfig, setEntitlementStore } from '../server/entitlements.js';

process.env.SESSION_SECRET = 'r'.repeat(48);
fs.mkdirSync('/tmp/shapes', { recursive: true });

function memoryStore(seed: any = null): EntitlementStore {
  let config = seed;
  return {
    async readConfig() { return config; },
    async writeConfig(next) { config = next; },
    async readUsage() { return 0; },
    async addUsage() {},
  };
}

const capped = {
  id: 'capped',
  nameEn: 'Capped',
  nameAr: 'محدودة',
  charts: { mode: 'all', allowed: ['volume'], max: null },
  themes: { mode: 'all', allowed: ['volt'], max: null },
  bot: { enabled: false, commands: [], dailyMessages: null, dataScope: 'summary' },
  anatomy: { enabled: true, maxRegions: 2 },
  reference: { enabled: true, maxRegions: 2, maxExercisesPerMuscle: 3, maxVideosPerExercise: 1 },
};

const token = (u: string) => signToken({ typ: 'session', sub: `acc-${u}`, u, role: 'user', src: 'userAccount' });

async function main() {
  const app = express();
  app.all('/api/catalogue/reference', handleCatalogueReference);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', () => r()));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;

  const hit = async (query: string, who?: string) => {
    const res = await fetch(`${base}/api/catalogue/reference?${query}`, {
      headers: who ? { authorization: `Bearer ${token(who)}` } : {},
    });
    const body = await res.json().catch(() => null);
    return { status: res.status, body };
  };

  // 1. capped package, tampered request
  setEntitlementStore(memoryStore());
  await saveEntitlementConfig(
    { version: 1, defaultPackageId: 'capped', packages: [capped as any], assignments: { hassan: { packageId: 'capped' } }, globalDisabled: [] },
    'admin'
  );
  const cappedRes = await hit('muscle=chest&regions=99&exercises=99&videos=99', 'hassan');
  fs.writeFileSync('/tmp/shapes/1-capped.json', JSON.stringify({ status: cappedRes.status, body: cappedRes.body }, null, 2));

  // 2. unassigned member, no config
  setEntitlementStore(memoryStore(null));
  const legacyRes = await hit('muscle=chest&regions=99&exercises=99&videos=99', 'someone_new');
  fs.writeFileSync('/tmp/shapes/2-unassigned.json', JSON.stringify({ status: legacyRes.status, body: legacyRes.body }, null, 2));

  // 3. global veto
  setEntitlementStore(memoryStore());
  await saveEntitlementConfig(
    { version: 2, defaultPackageId: 'capped', packages: [capped as any], assignments: { hassan: { packageId: 'capped' } }, globalDisabled: ['reference'] },
    'admin'
  );
  const vetoRes = await hit('muscle=chest', 'hassan');
  fs.writeFileSync('/tmp/shapes/3-veto.json', JSON.stringify({ status: vetoRes.status, body: vetoRes.body }, null, 2));

  // 4. no session
  const anonRes = await hit('muscle=chest');
  fs.writeFileSync('/tmp/shapes/4-no-session.json', JSON.stringify({ status: anonRes.status, body: anonRes.body }, null, 2));

  // 5. unknown muscle, on a package that does open the reference
  setEntitlementStore(memoryStore());
  await saveEntitlementConfig(
    { version: 3, defaultPackageId: 'capped', packages: [capped as any], assignments: { hassan: { packageId: 'capped' } }, globalDisabled: [] },
    'admin'
  );
  const unknownRes = await hit('muscle=not_a_muscle', 'hassan');
  fs.writeFileSync('/tmp/shapes/5-unknown-muscle.json', JSON.stringify({ status: unknownRes.status, body: unknownRes.body }, null, 2));

  // 6. non-GET
  const postRes = await fetch(`${base}/api/catalogue/reference?muscle=chest`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token('hassan')}`, 'content-type': 'application/json' },
    body: JSON.stringify({ muscle: 'chest' }),
  });
  const postBody = await postRes.json().catch(() => null);
  fs.writeFileSync('/tmp/shapes/6-non-get.json', JSON.stringify({ status: postRes.status, body: postBody }, null, 2));

  // 7. approved clips: two approved for the bench press, one approved for the fly, cap 1
  const approvedRow = (exerciseId: string, videoId: string, title: string, checkedAt: string, seq: number) => ({
    key: `${exerciseId}|${videoId}`,
    exerciseId,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    provider: 'youtube' as const,
    videoId,
    title,
    channel: 'Jeff Nippard',
    status: 'approved' as const,
    reviewedBy: 'ebrahim',
    checkedAt,
    origin: 'admin' as const,
    seq,
    replaces: `${exerciseId}|${videoId}#seed`,
    match: 'exact' as const,
  });
  setCatalogueAdminStore(
    memoryCatalogueAdminStore({
      videos: [
        approvedRow('ex.barbell-bench-press', 'vcBig73ojpE', 'How To Get A Huge Bench Press with Perfect Technique', '2026-12-13T01:00:00.000Z', 1),
        approvedRow('ex.barbell-bench-press', 'rT7DgCr-3pg', 'Bench Press technique, second look', '2026-12-13T02:00:00.000Z', 2),
        approvedRow('ex.cable-fly', '60Ai9_c60xg', 'Cable Flye', '2026-12-13T01:30:00.000Z', 3),
      ],
      exercises: [],
    })
  );
  setEntitlementStore(memoryStore());
  await saveEntitlementConfig(
    {
      version: 4,
      defaultPackageId: 'one-video',
      packages: [{ ...capped, id: 'one-video', nameEn: 'One video', reference: { ...capped.reference, maxVideosPerExercise: 1 } } as any],
      assignments: { hassan: { packageId: 'one-video' } },
      globalDisabled: [],
    },
    'admin'
  );
  const clipsRes = await hit('muscle=chest', 'hassan');
  fs.writeFileSync('/tmp/shapes/7-approved-clips.json', JSON.stringify({ status: clipsRes.status, body: clipsRes.body }, null, 2));
  setCatalogueAdminStore(null);

  server.close();

  for (const f of ['1-capped', '2-unassigned', '3-veto', '4-no-session', '5-unknown-muscle', '6-non-get', '7-approved-clips']) {
    const text = fs.readFileSync(`/tmp/shapes/${f}.json`, 'utf8');
    console.log(`\n===== ${f} (${text.split('\n').length} lines) =====`);
    console.log(text);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
