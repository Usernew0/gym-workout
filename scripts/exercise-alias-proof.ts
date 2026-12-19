/**
 * What an admin decision changes, and what it must never touch.
 *
 * The dangerous half of exercise mapping is the relink: it reaches into every plan that carries a
 * name and writes to it. So the proof is mostly about what stays the same — the logged sets, the
 * ticks, the notes — and about the two properties that make the decision safe to repeat: it is
 * idempotent, and it can never take a key the catalogue already answers for.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  closestEntries,
  relinkPlans,
  toAlias,
  withAliases,
  EXERCISE_ALIAS_COLLECTION,
} from '../src/lib/exerciseCatalog/aliases';
import { buildCatalog, matchExercise } from '../src/lib/exerciseCatalog/catalog';
import { SEED_CATALOG } from '../src/lib/exerciseCatalog/catalog.seed';
import type { WorkoutPlan } from '../src/types';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) { passed += 1; return; }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};
const eq = (label: string, actual: unknown, expected: unknown) =>
  check(label, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });

const index = buildCatalog(SEED_CATALOG);
const PLAN = (over: Partial<WorkoutPlan> = {}): WorkoutPlan => ({
  id: 'plan_a',
  title: 'Workout Sheet',
  ownerUsername: 'instinct',
  defaultWeightUnit: 'kg',
  weeks: 4,
  exercises: [
    { id: 'ex1', name: '5A. T-Bar Row (Superset A)', day: 'DAY 1' },
    { id: 'ex2', name: '1. Cable Crunches', day: 'DAY 1' },
    { id: 'ex3', name: '4. Lat Pulldown', day: 'DAY 1' },
  ],
  exerciseLogs: {
    w0: {
      ex1: { setEntries: [{ setNumber: 1, weight: '60', reps: '10' }, { setNumber: 2, weight: '65', reps: '8' }] },
      ex2: { setEntries: [{ setNumber: 1, weight: '25', reps: '12' }, { setNumber: 2, weight: '', reps: '' }] },
    },
  },
  progress: { w0: ['ex1'] },
  createdAt: '2026-11-21T18:34:01.417Z',
  updatedAt: '2026-12-10T16:16:55.921Z',
  ...over,
} as WorkoutPlan);

// ---------------------------------------------------------------- the record
const alias = toAlias('5A. T-Bar Row (Superset A)', 'ex.barbell-row', { decidedBy: 'admin', decidedAt: '2026-12-17T12:00:00.000Z' });
eq('the record is keyed by the normalised name', alias.nameKey, '5a t bar row superset a');
eq('and remembers the name as it appeared', alias.name, '5A. T-Bar Row (Superset A)');
eq('and what it points at', alias.catalogueId, 'ex.barbell-row');
eq('and who decided', alias.decidedBy, 'admin');
eq('the collection has its own name', EXERCISE_ALIAS_COLLECTION, 'exerciseAliases');
check('a name that normalises to nothing is refused', (() => {
  try { toAlias('   ', 'ex.barbell-row', { decidedBy: 'admin' }); return false; } catch { return true; }
})());
check('an alias with no entry to point at is refused', (() => {
  try { toAlias('T-Bar Row', '  ', { decidedBy: 'admin' }); return false; } catch { return true; }
})());

// ---------------------------------------------------------------- the index
check('before the decision the name resolves to nothing',
  matchExercise(index, '5A. T-Bar Row (Superset A)').status === 'unmapped');
const resolved = withAliases(index, [alias]);
const after = matchExercise(resolved, '5A. T-Bar Row (Superset A)');
check('after it, the name resolves', after.status === 'matched');
eq('to the entry the admin chose', after.status === 'matched' ? after.entry.id : '', 'ex.barbell-row');
eq('and it is reported as an alias, not as the entry\'s own name',
  after.status === 'matched' ? after.via : '', 'alias');
check('the entry\'s own name still resolves to itself',
  matchExercise(resolved, 'Barbell Row').status === 'matched');
const hijack = withAliases(index, [toAlias('Lat Pulldown', 'ex.barbell-row', { decidedBy: 'admin' })]);
const latPulldown = matchExercise(hijack, 'Lat Pulldown');
eq('a decision cannot take a name the catalogue already answers for',
  latPulldown.status === 'matched' ? latPulldown.entry.id : '', 'ex.lat-pulldown');
check('and the index it came from is unchanged',
  matchExercise(index, '5A. T-Bar Row (Superset A)').status === 'unmapped');

// ---------------------------------------------------------------- the relink
const plans = [PLAN(), PLAN({ id: 'plan_b', title: 'Second sheet' })];
const relinked = relinkPlans(plans, [alias]);
eq('both plans have the exercise relinked', relinked.changes.length, 2);
eq('the count the preview shows is the exercises that change', relinked.totals.planExercises, 2);
eq('and the logged sets that join', relinked.totals.loggedSets, 4);
eq('and the plans touched', relinked.totals.plans, 2);
eq('only the named exercise carries the id',
  relinked.plans[0].exercises.map((ex) => (ex as { catalogueId?: string }).catalogueId || ''),
  ['ex.barbell-row', '', '']);

// The history is the point: nothing about it may move.
const before = JSON.parse(JSON.stringify(plans[0]));
const afterPlan = relinked.plans[0] as WorkoutPlan & { exercises: Array<{ catalogueId?: string }> };
eq('the logged sets are byte-identical', afterPlan.exerciseLogs, before.exerciseLogs);
eq('the ticks are untouched', afterPlan.progress, before.progress);
eq('the notes and the rest of the plan are untouched',
  { ...afterPlan, exercises: undefined }, { ...plans[0], exercises: undefined });
eq('the exercise keeps its name and day',
  afterPlan.exercises[0].name === '5A. T-Bar Row (Superset A)' && afterPlan.exercises[0].day === 'DAY 1', true);

const again = relinkPlans(relinked.plans, [alias]);
eq('running it twice changes nothing', again.changes.length, 0);
check('and hands back the same plan objects', again.plans[0] === relinked.plans[0]);

const otherEntry = toAlias('5A. T-Bar Row (Superset A)', 'ex.leg-curl', { decidedBy: 'admin' });
const moved = relinkPlans(relinked.plans, [otherEntry]);
eq('a second decision moves the same exercise rather than skipping it', moved.changes.length, 2);
eq('and records what it moved from', moved.changes[0].from, 'ex.barbell-row');

// ---------------------------------------------------------------- suggestions
const suggestions = closestEntries(index, '5A. T-Bar Row (Superset A)');
check('a suggestion is offered for a name the catalogue does not know', suggestions.length > 0, suggestions);
eq('the best one is the row it looks like', suggestions[0]?.entry.id, 'ex.barbell-row');
check('the score is a number between 0 and 1', suggestions.every((row) => row.score > 0 && row.score <= 1));
eq('nothing is suggested for a name with no words in common', closestEntries(index, 'zzzz qqqq').length, 0);

// ---------------------------------------------------------------- the screen's data source
const rulesText = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');
// Members read it because their own screens resolve names through it; deciding what a name
// means is an admin act, so only an admin writes it.
const blockFor = (marker: string) => {
  const start = rulesText.indexOf(`match /${marker}/`);
  if (start < 0) return '';
  const rest = rulesText.slice(start + 1);
  const nextMatch = rest.indexOf('match /');
  return nextMatch < 0 ? rest : rest.slice(0, nextMatch);
};
const aliasBlockBody = blockFor('exerciseAliases');
check('the rules carry a block for the alias collection', aliasBlockBody.length > 0);
check('members may read it', aliasBlockBody.includes('allow read: if signedIn()'), aliasBlockBody);
check('only an admin may write it', aliasBlockBody.includes('allow write: if isAdmin()'), aliasBlockBody);
const catalogueBlockBody = blockFor('exerciseCatalogue');
check('the rules carry a block for the catalogue collection', catalogueBlockBody.length > 0);
check('members may read the catalogue too', catalogueBlockBody.includes('allow read: if signedIn()'), catalogueBlockBody);
check('and only an admin may write it', catalogueBlockBody.includes('allow write: if isAdmin()'), catalogueBlockBody);

// The screen's own controls: a decision can be re-pointed, and it can be taken back.
// Removing one must not rewrite a single plan, because the plans keep the link the
// decision already gave them — a member's screen cannot change under them.
const panel = fs.readFileSync(path.join(process.cwd(), 'src/components/admin/ExerciseMappingPanel.tsx'), 'utf8');
check('the known list has a control to re-point a decision', panel.includes('data-mapping-relink'));
check('and one to remove it', panel.includes('data-mapping-delete='));
check('removing asks once more before it writes', panel.includes('data-mapping-delete-confirm'));
check('the screen says how a name gets recorded', panel.includes('data-mapping-howto') && panel.includes("'mapping.howTitle'"));
check('a name no plan uses yet can be recorded by hand', panel.includes('data-mapping-add-form'));
const store = fs.readFileSync(path.join(process.cwd(), 'src/lib/exerciseCatalog/aliasStore.ts'), 'utf8');
check('the store can delete one decision document', /export async function deleteDecision/.test(store) && store.includes('deleteDoc'));
const mapped = PLAN({
  exercises: [{ id: 'ex1', name: '5A. T-Bar Row (Superset A)', day: 'DAY 1', catalogueId: 'ex.t-bar-row' } as any],
});
eq('a plan already carrying a link is not rewritten when a decision goes', relinkPlans([mapped], []).totals, { planExercises: 0, loggedSets: 0, plans: 0 });
check('and the plan comes back as the same object', relinkPlans([mapped], []).plans[0] === mapped);

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
