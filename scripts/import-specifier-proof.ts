/**
 * Every relative import must name a .js file that exists.
 *
 * A deployed function runs on Node's ESM loader, which does not guess extensions. An import written
 * as '../src/lib/entitlementReview' resolves locally, where the type checker fills in the .ts, and
 * dies in the deployment with ERR_MODULE_NOT_FOUND before any handler runs, which Vercel reports only
 * as a generic invocation failure. That is what happened on preview/gym-2026-12-13, and this proof
 * exists to catch it without a deployment.
 *
 * It walks the graph from every entry under api/, because those are the files the deployment loads,
 * and checks two things per relative specifier: that it ends in .js, and that a file exists for it.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) { passed += 1; return; }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};

/** Every import and re-export specifier in a file. */
function specifiersIn(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  const found: string[] = [];
  const patterns = [
    /\bfrom\s+['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\bimport\s+['"]([^'"]+)['"]/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const pattern of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) found.push(match[1]);
  }
  return found;
}

const isRelative = (specifier: string) => specifier.startsWith('./') || specifier.startsWith('../');

/** The file a specifier names, trying the forms the tree uses. */
function resolveTarget(from: string, specifier: string): string | null {
  if (specifier.endsWith('.json')) {
    const literal = resolve(dirname(from), specifier);
    return existsSync(literal) ? literal : null;
  }
  const base = resolve(dirname(from), specifier.replace(/\.js$/, ''));
  // Only an exact file counts. A specifier that lands on a directory, even one with an index.ts,
  // is a module the deployed runtime cannot resolve, so it is reported rather than accepted.
  const candidates = [`${base}.ts`, `${base}.tsx`, `${base}.d.ts`];
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/** The entries the deployment actually loads. */
const entries: string[] = [];
const collectEntries = (dir: string) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) collectEntries(full);
    else if (entry.name.endsWith('.ts')) entries.push(full);
  }
};
collectEntries(join(root, 'api'));

const visited = new Set<string>();
const missingExtension: string[] = [];
const wrongExtension: string[] = [];
const unresolved: string[] = [];

const walk = (file: string) => {
  if (visited.has(file)) return;
  visited.add(file);
  for (const specifier of specifiersIn(file)) {
    if (!isRelative(specifier)) continue;
    const where = `${relative(root, file)} -> ${specifier}`;
    if (/\.tsx?$/.test(specifier)) wrongExtension.push(where);
    else if (!specifier.endsWith('.js') && !specifier.endsWith('.json') && !specifier.endsWith('.mjs')) missingExtension.push(where);
    const target = resolveTarget(file, specifier);
    if (!target) unresolved.push(where);
    else if (!specifier.endsWith('.json')) walk(target);
  }
};
for (const entry of entries) walk(entry);

check('api entries were found to walk', entries.length > 0, entries.length);
check('every relative import the entries reach names a .js file', missingExtension.length === 0, missingExtension);
check('none of them names a .ts or .tsx file', wrongExtension.length === 0, wrongExtension);
check('and every one of them resolves to a file in the tree', unresolved.length === 0, unresolved);
check('the walk reached the server and src modules the entries use',
  [...visited].some((file) => file.startsWith(join(root, 'server'))) &&
  [...visited].some((file) => file.startsWith(join(root, 'src'))),
  visited.size);

console.log(`files walked: ${visited.size}`);
console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
