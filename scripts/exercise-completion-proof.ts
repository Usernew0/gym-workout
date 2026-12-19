/**
 * What marks an exercise done, and what the Save button says when it is pressed.
 *
 * The rule he asked for is three cases with one answer: the weights row complete, the reps row
 * complete, or both. The checks below pin each case on its own, then the two that must still keep
 * an exercise open — a row with neither column filled, and a plan row the member never touched.
 *
 * The last group is structural: the Save button has to reach the handler that writes and then says
 * so, because the complaint was silence, not a wrong write.
 */
import fs from 'node:fs';
import path from 'node:path';
import { heldSetCount, isColumnComplete, isExerciseComplete } from '../src/lib/exerciseCompletion';
import { withWeekDone } from '../src/lib/localProgress';
import type { SetLogEntry } from '../src/types';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};

const row = (weight: string, reps: string): SetLogEntry => ({ setNumber: 1, weight, unit: 'kg', reps, rpe: '', rir: '' });

// ---------------------------------------------------------------- his three cases
const weightsOnly = [row('60', ''), row('62.5', ''), row('65', '')];
const repsOnly = [row('', '10'), row('', '9'), row('', '8')];
const both = [row('60', '10'), row('62.5', '9'), row('65', '8')];

check('the weights row complete marks the exercise done', isExerciseComplete(weightsOnly));
check('the reps row complete marks the exercise done', isExerciseComplete(repsOnly));
check('both rows complete marks it done once', isExerciseComplete(both));
check('the weights row is seen as complete on its own', isColumnComplete(weightsOnly, 'weight'));
check('and the reps column of that same exercise is not', !isColumnComplete(weightsOnly, 'reps'));

// ---------------------------------------------------------------- what must stay open
check('a row with neither column filled keeps it open', !isExerciseComplete([row('60', '10'), row('', '')]));
check('an exercise with no rows at all is not done', !isExerciseComplete([]));
check('whitespace is not a value in a column', !isColumnComplete([row('  ', '10'), row(' ', '10')], 'weight'));
check('and a row that is only whitespace holds nothing', heldSetCount([row('  ', '  ')]) === 0);
check(
  'one row with only a weight and another with only reps leaves both columns short',
  !isExerciseComplete([row('60', ''), row('', '10')]),
  [row('60', ''), row('', '10')],
);
// His sheet asks for 4 sets on some rows; a row nobody touched is still an empty row.
const hisShape = [row('60', '10'), row('60', '10'), row('60', '10'), row('', '')];
check('three filled rows of a four-row exercise leave it open', !isExerciseComplete(hisShape));
check('filling the fourth weight alone finishes it', isExerciseComplete([...hisShape.slice(0, 3), row('60', '')]));

// ---------------------------------------------------------------- the superset strip
check('a set counts as held when it carries a weight only', heldSetCount(weightsOnly) === 3);
check('a set counts as held when it carries reps only', heldSetCount(repsOnly) === 3);
check('an empty row is not a held set', heldSetCount([row('60', ''), row('', '')]) === 1);
check('held sets never exceed the rows', heldSetCount(both) === both.length);

// ---------------------------------------------------------------- the screen uses one rule
const app = fs.readFileSync(path.join(process.cwd(), 'src/components/gym/GymApp.tsx'), 'utf8');
check('the screen calls the shared rule', app.includes('isExerciseComplete(entries)'));
check('the superset strip counts held sets with it too', app.includes('heldSetCount(entry?.setEntries'));
check('nothing is left on the old both-columns test', !app.includes("(s.weight || '').trim() !== '' && (s.reps || '').trim() !== ''"));

const service = fs.readFileSync(path.join(process.cwd(), 'src/lib/gymService.ts'), 'utf8');
check('the sheet import marks done by the same rule', service.includes('const allSetsComplete = isExerciseComplete(mergedSets)'));
check('and the legacy row path too', service.includes('if (isExerciseComplete(mergedSets) && row.completed !== false)'));

// ---------------------------------------------------------------- the Save button speaks
check('the Save button goes through the handler that reports', app.includes('void saveSetsFromButton(plan, selectedWeek, ex)'));
check('the handler writes and then confirms', /const saveSetsFromButton[\s\S]{0,600}showProfileToast\('success'/.test(app));
check('a failed write is reported by the same handler', /const saveSetsFromButton[\s\S]{0,600}showProfileToast\('error'/.test(app));
check('the button says it is saving while it writes', app.includes("setSaveState === 'saving' ? ("));
check('the confirmation is a real message, not a colour', app.includes("t('ex.save.savedToast')"));

// ---------------------------------------------------------------- the tick lands with the write
const basePlan = {
  id: 'plan-tick', ownerUsername: 'member', title: 'Sheet', weeks: 2,
  exercises: [], createdBy: 'coach', createdAt: '2026-12-13T09:00:00+02:00',
  progress: { w1: ['ex-a'], w2: ['ex-b'] },
} as unknown as Parameters<typeof withWeekDone>[0];

const ticked = withWeekDone(basePlan, 'w2', ['ex-b', 'ex-c']);
check('the returned done list replaces that week', JSON.stringify(ticked.progress?.w2) === JSON.stringify(['ex-b', 'ex-c']));
check('the other week is left alone', JSON.stringify(ticked.progress?.w1) === JSON.stringify(['ex-a']));
check('the plan object itself is not mutated', JSON.stringify(basePlan.progress?.w2) === JSON.stringify(['ex-b']));
check('the same list twice hands back the same plan object', withWeekDone(basePlan, 'w1', ['ex-a']) === basePlan);
check('an untick comes through too', JSON.stringify(withWeekDone(basePlan, 'w1', []).progress?.w1) === '[]');
check('a week with no progress yet is created', JSON.stringify(withWeekDone({ ...basePlan, progress: undefined } as any, 'w1', ['ex-a']).progress?.w1) === JSON.stringify(['ex-a']));
check('the screen applies the list the transaction returned', app.includes('withWeekDone(p, wKey, nextDone)'));
check('and it captures that list from the write', app.includes('const nextDone = await saveExerciseSetLog('));

// ---------------------------------------------------------------- the button does not overclaim
check('the handler only says saved when a write landed', app.includes("if (state !== 'saved')"));
check('and otherwise says there was nothing to save', app.includes("t('ex.save.alreadySaved')"));
const overview = fs.readFileSync(path.join(process.cwd(), 'src/components/gym/progress/ProgressOverview.tsx'), 'utf8');
check('imported history is labelled where the numbers are', overview.includes("t('progress.importedNote')"));
check('and the label carries the imported volume and sets', overview.includes('dated.imported.volumeKg'));
check('the old single-date claim is gone from the screen', !overview.includes('singleDate'));

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
