/**
 * The diagnostics section has to speak for every collection the app uses.
 *
 * The failure this guards against is a collection that quietly falls out of the section: the panel
 * keeps saying "all active" while a whole feature's data goes uncounted. So the checks are about
 * coverage rather than about any one number — every collection the rules name must be counted, the
 * count must reach the panel, and the endpoint that produces it must be reachable from both the dev
 * server and the Vercel function.
 */
import fs from 'node:fs';
import path from 'node:path';
import { FIRESTORE_COLLECTIONS } from '../server/dbHealth';
import { strings } from '../src/lib/i18n';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};

const read = (relative: string) => fs.readFileSync(path.join(process.cwd(), relative), 'utf8');
const rules = read('firestore.rules');
const panel = read('src/components/AdminPanel.tsx');
const appApi = read('api/app.ts');
const vercel = JSON.parse(read('vercel.json'));
const devServer = read('server.ts');

const names = FIRESTORE_COLLECTIONS.map((row) => row.name);

// ---------------------------------------------------------------- what the rules open
const rulesCollections = [...rules.matchAll(/match \/([A-Za-z0-9_]+)\//g)]
  .map((m) => m[1])
  .filter((name) => name !== 'databases' && name !== '{document=**}' && name !== '{database}');

check('the rules name some collections', rulesCollections.length > 0, rulesCollections);
for (const collection of rulesCollections) {
  check(`the section counts ${collection}, which the rules name`, names.includes(collection), {
    missing: collection,
  });
}

// ---------------------------------------------------------------- what the app gained this month
for (const collection of ['freeSessions', 'exerciseAliases', 'exerciseCatalogue', 'publicSettings']) {
  check(`${collection} is counted`, names.includes(collection));
}

// ---------------------------------------------------------------- the list itself
check('no collection is listed twice', new Set(names).size === names.length);
for (const row of FIRESTORE_COLLECTIONS) {
  check(`${row.name} is a real collection id`, /^[A-Za-z0-9_]+$/.test(row.name), row.name);
  const entry = strings[row.labelKey];
  check(`${row.name} has a label in both languages`, Boolean(entry && entry.en && entry.ar), row.labelKey);
  check(`${row.name} says who may reach it`, ['member', 'admin', 'server'].includes(row.access), row.access);
}

// ---------------------------------------------------------------- the count is a count
const handler = read('server/dbHealth.ts');
check('the count is an aggregation, not a document read', handler.includes('.count().get()'));
check('the endpoint is admin-only', handler.includes('requireAuth(req, res, { admin: true })'));
check('a missing server credential is reported instead of zeroed', handler.includes('503'));

// ---------------------------------------------------------------- it is reachable everywhere
check('the Vercel function knows the action', appApi.includes("'db.health': handleDbHealth"));
check('the dev server mounts the same route', devServer.includes("app.get('/api/db/health', handleDbHealth)"));
const rewrite = (vercel.rewrites || []).find((row: any) => row.source === '/api/db/health');
check('the deployed rewrite exists', Boolean(rewrite) && rewrite.destination === '/api/app?action=db.health', rewrite);

// ---------------------------------------------------------------- the panel shows it
check('the panel asks for the counts', panel.includes("authFetch('/api/db/health')"));
check('the panel renders one row per collection', panel.includes('firestoreHealth.collections.map'));
check('the panel labels each row from the server key', panel.includes('t(row.labelKey)'));

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
