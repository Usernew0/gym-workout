/**
 * vercel.json is configuration, not code: nothing runs it in the tree, so a bad byte in it only
 * shows up at deploy time, or worse, as a route that quietly stops existing. This proof reads the
 * file itself and checks the parts a deploy depends on.
 *
 * It exists because the file once ended with a literal backslash and n instead of a newline, which
 * made it invalid JSON, and no proof noticed.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const path = join(root, 'vercel.json');
const raw = readFileSync(path, 'utf8');

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) { passed += 1; return; }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};

let config: any = null;
try {
  config = JSON.parse(raw);
} catch (error) {
  check('vercel.json parses as JSON', false, error instanceof Error ? error.message : String(error));
}

check('vercel.json parses as JSON', config !== null);
check('and ends with one newline, with no stray characters after the closing brace',
  raw.endsWith('}\n') && !raw.includes('\\n'), JSON.stringify(raw.slice(-8)));

const crons = Array.isArray(config?.crons) ? config.crons : [];
check('it carries a crons array', Array.isArray(config?.crons));
check('with the monthly summary on it at 22:05 UTC daily, which is 00:05 in Cairo, through the one api function',
  crons.length === 1 && crons[0]?.path === '/api/app?action=monthly' && crons[0]?.schedule === '5 22 * * *',
  crons);

/** The api file a path names, the way this repo lays them out: /api/name -> api/name.ts. */
const apiFile = (value: unknown): string | null => {
  const target = String(value || '').split('?')[0].trim();
  if (!target.startsWith('/api/')) return null;
  const name = target.slice('/api/'.length);
  return name ? join(root, 'api', `${name}.ts`) : null;
};

check('every cron path names a route that exists in api/',
  crons.every((entry: any) => { const file = apiFile(entry?.path); return !!file && existsSync(file); }),
  crons.map((entry: any) => [entry?.path, apiFile(entry?.path)]));

const rewrites = Array.isArray(config?.rewrites) ? config.rewrites : [];
// The catch-all rewrite names a pattern rather than a file, so it is not a path to check.
const literalApiRewrites = rewrites.filter((row: any) =>
  String(row?.destination || '').startsWith('/api/') && !String(row.destination).includes('$'));
check('every rewrite that points at a named api file names one that exists',
  literalApiRewrites.every((row: any) => { const file = apiFile(row.destination); return !!file && existsSync(file); }),
  literalApiRewrites.map((row: any) => [row.destination, apiFile(row.destination)])
    .filter(([, file]: any) => !file || !existsSync(file)));
check('and the catch-all that forwards the rest is still there',
  rewrites.some((row: any) => row?.source === '/api/(.*)' && row?.destination === '/api/$1'));

const sources = rewrites.map((row: any) => String(row?.source || ''));
check('no rewrite source is listed twice', new Set(sources).size === sources.length,
  sources.filter((source: string, index: number) => sources.indexOf(source) !== index));

const functions = config?.functions && typeof config.functions === 'object' ? Object.keys(config.functions) : [];
check('every function entry names a file that exists',
  functions.every((name) => existsSync(join(root, name))), functions);

// Vercel's Hobby plan allows twelve bundled Serverless Functions per deployment and counts every
// file at the top level of api/ as one. The thirteenth does not fail the build: the build stays
// green, the deployment fails, and the reason is only in the deployment record. That cost this
// project four deployments to find, so it is a proof now.
const apiFiles: string[] = [];
const walk = (dir: string) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith('.ts')) apiFiles.push(relative(root, full));
  }
};
walk(join(root, 'api'));
check('api/ holds no more than twelve function files, the Hobby plan limit', apiFiles.length <= 12,
  apiFiles.sort());

check('the catch-all still sends everything else through the app shell',
  rewrites.some((row: any) => row?.source === '/((?!api/).*)' && row?.destination === '/api/seo?action=html'));

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
