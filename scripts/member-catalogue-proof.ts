/**
 * The member's screen has to see the admin's catalogue decisions, and must not break when it
 * cannot read them.
 *
 * The failure this guards: the aliases and created entries were written and relinked, but only
 * the admin's mapping screen loaded them, so a member's cards, body map and reference kept
 * resolving against the built-in list and kept saying the exercise was not in the catalogue.
 */
import fs from 'node:fs';
import path from 'node:path';
import { mergeMemberCatalogue } from '../src/lib/exerciseCatalog/memberMerge';
import { matchExercise } from '../src/lib/exerciseCatalog/catalog';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) passed += 1;
  else failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};
const read = (relative: string) => fs.readFileSync(path.join(process.cwd(), relative), 'utf8');

const written = JSON.parse(fs.readFileSync('/tmp/catalogue-write.json', 'utf8'));
const plan = JSON.parse(fs.readFileSync('/tmp/plan-exercises-clean.json', 'utf8'))[0];
const names: string[] = plan.exercises.map((e: any) => e.name);

// ---------- without decisions the screen is exactly what it was ----------
const seedOnly = mergeMemberCatalogue();
const seedMissed = names.filter((n) => (matchExercise(seedOnly, n) as any).status !== 'matched');
check('the built-in catalogue alone still misses most of his names', seedMissed.length >= 20, seedMissed.length);

// ---------- with the written decisions, every name resolves ----------
const merged = mergeMemberCatalogue(written.created, written.aliases);
const stillMissed = names.filter((n) => (matchExercise(merged, n) as any).status !== 'matched');
check('every one of his 33 names resolves once the decisions are merged', stillMissed.length === 0, stillMissed);
check('the merged index is bigger than the built-in one', merged.reviewed.length > seedOnly.reviewed.length,
  { merged: merged.reviewed.length, seed: seedOnly.reviewed.length });

// ---------- a decision that points nowhere cannot break the merge ----------
const broken = mergeMemberCatalogue(written.created, [...written.aliases, { nameKey: 'x', name: 'x', catalogueId: 'ex.nope', source: 'link', decidedBy: 't', decidedAt: 't' }]);
check('an alias pointing at a missing entry is ignored', (matchExercise(broken, 'x') as any).status !== 'matched');
check('and the rest of the catalogue still resolves', names.every((n) => (matchExercise(broken, n) as any).status === 'matched'));

// ---------- an empty or failed read degrades to the built-in catalogue ----------
check('an empty read is the built-in catalogue', mergeMemberCatalogue([], []).reviewed.length === seedOnly.reviewed.length);

const hook = read('src/lib/exerciseCatalog/memberIndex.ts');
check('a failed read falls back to the built-in catalogue', /catch\(\(\) => seedIndex\)/.test(hook));
check('the first paint is never empty', hook.includes('useState<CatalogIndex>(cached || seedIndex)'));
check('both collections are loaded once and shared', hook.includes('loadCreatedEntries()') && hook.includes('loadAliases()') && hook.includes('if (cached) return'));
check('the merge itself is the shared pure function', hook.includes('mergeMemberCatalogue(created, aliases)'));

for (const file of ['src/components/gym/GymApp.tsx', 'src/components/gym/anatomy/AnatomyScreen.tsx', 'src/components/gym/MuscleSetsSection.tsx']) {
  const source = read(file);
  check(`${file} reads the merged index`, source.includes('useMemberCatalogIndex()'));
  check(`${file} no longer builds the index from the seed alone`, !source.includes('buildCatalog(SEED_CATALOG)'));
}

// ---------- a reviewed copy of a shipped entry replaces the shipped one ----------
const shipped = mergeMemberCatalogue([], written.aliases).byId.get('ex.cable-pullover') as any;
check('the shipped pullover entry is still a draft', shipped?.review?.status === 'draft', shipped?.review?.status);
const reviewedCopy = { ...shipped, review: { status: 'reviewed', reviewedBy: 'proof', reviewedAt: '2026-12-19', source: 'proof' } };
const withCopy = mergeMemberCatalogue([reviewedCopy], written.aliases);
const nowReviewed = withCopy.byId.get('ex.cable-pullover') as any;
check('a reviewed copy with the same id replaces the shipped entry', nowReviewed?.review?.status === 'reviewed', nowReviewed?.review?.status);
check(
  'so his straight-arm pulldown resolves to a reviewed entry',
  (matchExercise(withCopy, '3. Straight-Arm Lat Pulldown (Cable Pullover)') as any).entry?.review?.status === 'reviewed'
);

if (failures.length) {
  console.error(`member-catalogue-proof: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`member-catalogue-proof: ${passed} checks passed`);
