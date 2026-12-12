/**
 * The catalogue endpoint over real HTTP, against a real Express stack.
 *
 * The unit fixtures call the handler function directly. This script does what a
 * browser does: mounts the handler on Express, listens on a port, and issues real
 * fetch requests with real signed session tokens. It also covers the cases a
 * Firestore-less local run cannot reach (a capped package, a global veto) by pointing
 * the entitlement store at an in-memory fixture, so the whole chain is exercised:
 * HTTP -> auth -> server-side resolution -> catalogue selection -> JSON.
 *
 * Run with: npx tsx scripts/catalogue-endpoint-live.ts
 */
import express from 'express';
import { signToken } from '../server/security.js';
import { handleCatalogueReference } from '../server/catalogueApi.js';
import {
  EntitlementStore,
  saveEntitlementConfig,
  setEntitlementStore,
} from '../server/entitlements.js';

process.env.SESSION_SECRET = 'z'.repeat(48);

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

function memoryStore(seed: any = null): EntitlementStore {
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

const cappedPackage = {
  id: 'capped',
  nameEn: 'Capped',
  nameAr: 'محدودة',
  charts: { mode: 'all', allowed: ['volume'], max: null },
  themes: { mode: 'all', allowed: ['volt'], max: null },
  bot: { enabled: false, commands: [], dailyMessages: null, dataScope: 'summary' },
  anatomy: { enabled: true, maxRegions: 2 },
  reference: { enabled: true, maxRegions: 2, maxExercisesPerMuscle: 3, maxVideosPerExercise: 1 },
};

const closedPackage = {
  ...cappedPackage,
  id: 'closed',
  nameEn: 'Closed',
  nameAr: 'مقفولة',
  anatomy: { enabled: false, maxRegions: null },
  reference: { enabled: false, maxRegions: null, maxExercisesPerMuscle: null, maxVideosPerExercise: null },
};

const memberToken = (username: string) =>
  signToken({ typ: 'session', sub: `acc-${username}`, u: username, role: 'user', src: 'userAccount' });

async function main() {
  const app = express();
  app.use(express.json());
  app.get('/api/catalogue/reference', handleCatalogueReference);
  app.post('/api/catalogue/reference', handleCatalogueReference);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', () => r()));
  const port = (server.address() as any).port;
  const base = `http://127.0.0.1:${port}`;

  const get = async (query: string, token?: string) => {
    const res = await fetch(`${base}/api/catalogue/reference?${query}`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    const body: any = await res.json().catch(() => null);
    return { status: res.status, body };
  };

  console.log('\n1. A capped package, with a tampered request');
  setEntitlementStore(memoryStore());
  await saveEntitlementConfig(
    {
      version: 1,
      defaultPackageId: 'capped',
      packages: [cappedPackage as any, closedPackage as any],
      assignments: { hassan: { packageId: 'capped' }, nour: { packageId: 'closed' } },
      globalDisabled: [],
    },
    'admin'
  );
  {
    const r = await get('muscle=chest&regions=99&exercises=99&videos=99', memberToken('hassan'));
    console.log('   status', r.status, 'applied', JSON.stringify(r.body?.applied?.limits));
    check('status 200', r.status === 200);
    check('applied limits are the package caps', r.body?.applied?.limits?.regionsPerMuscle === 2 && r.body?.applied?.limits?.exercisesPerMuscle === 3 && r.body?.applied?.limits?.videosPerExercise === 1, JSON.stringify(r.body?.applied?.limits));
    check('the package is named in the answer', r.body?.applied?.packageId === 'capped');
    check('the rows respect the cap', (r.body?.section?.totalExercises ?? 99) <= 3, String(r.body?.section?.totalExercises));
  }

  console.log('\n2. An unassigned member with no config at all');
  {
    setEntitlementStore(memoryStore(null));
    const r = await get('muscle=chest&regions=99&exercises=99&videos=99', memberToken('someone_new'));
    console.log('   status', r.status, 'applied', JSON.stringify(r.body?.applied?.limits));
    check('status 200', r.status === 200);
    check('unlimited is reported as null, not the requested number', r.body?.applied?.limits?.regionsPerMuscle === null, String(r.body?.applied?.limits?.regionsPerMuscle));
    check('the answer says the default package decided', r.body?.applied?.source === 'default', String(r.body?.applied?.source));
    check('rows are returned', (r.body?.section?.totalExercises ?? 0) > 0);
  }

  console.log('\n3. A globally vetoed reference');
  {
    setEntitlementStore(memoryStore());
    await saveEntitlementConfig(
      {
        version: 2,
        defaultPackageId: 'capped',
        packages: [cappedPackage as any],
        assignments: { hassan: { packageId: 'capped' } },
        globalDisabled: ['reference'],
      },
      'admin'
    );
    const r = await get('muscle=chest', memberToken('hassan'));
    console.log('   status', r.status, 'body', JSON.stringify(r.body));
    check('status 403', r.status === 403, String(r.status));
    check('code is reference_closed', r.body?.code === 'reference_closed');
    check('no rows in the body', !r.body?.section);
  }

  console.log('\n4. A package that closes the reference');
  {
    setEntitlementStore(memoryStore());
    await saveEntitlementConfig(
      {
        version: 3,
        defaultPackageId: 'capped',
        packages: [cappedPackage as any, closedPackage as any],
        assignments: { hassan: { packageId: 'capped' }, nour: { packageId: 'closed' } },
        globalDisabled: [],
      },
      'admin'
    );
    const r = await get('muscle=chest', memberToken('nour'));
    check('status 403', r.status === 403, String(r.status));
    check('code is reference_closed', r.body?.code === 'reference_closed');
  }

  console.log('\n5. Method and input guards on the real server');
  {
    const post = await fetch(`${base}/api/catalogue/reference?muscle=chest`, {
      method: 'POST',
      headers: { authorization: `Bearer ${memberToken('hassan')}`, 'content-type': 'application/json' },
      body: JSON.stringify({ muscle: 'chest' }),
    });
    check('POST is refused with 405', post.status === 405, String(post.status));

    const unknown = await get('muscle=not_a_muscle', memberToken('hassan'));
    console.log('   unknown muscle status', unknown.status, 'code', unknown.body?.code);
    check('an unknown muscle is 400', unknown.status === 400, String(unknown.status));
    check('and it says why', unknown.body?.code === 'unknown_muscle');

    const anon = await get('muscle=chest');
    check('no session is 401', anon.status === 401, String(anon.status));

    const other = await get('muscle=chest', memberToken('someone_else'));
    check('another member gets their own answer, not hassan\'s', other.status === 200 && other.body?.applied?.packageId === 'capped');
  }

  server.close();
  console.log(`\n${passed} checks passed, ${failures.length} failed`);
  if (failures.length) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
