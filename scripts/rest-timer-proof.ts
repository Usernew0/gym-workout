/**
 * What starts the rest timer, and what must not.
 *
 * The card's autosave runs for every change to an exercise, so this rule is the only thing standing
 * between "I corrected a weight" and a rest timer the member never asked for. Every case here is a
 * save that really happens in the app.
 */
import { finishedASet, finishedSetCount, isFinishedSet, lastFinishedSetIndex } from '../src/lib/restTimerStart';
import type { SetLogEntry } from '../src/types';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) { passed += 1; return; }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};
const eq = (label: string, actual: unknown, expected: unknown) =>
  check(label, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });

const set = (weight: string, reps: string, setNumber = 1): SetLogEntry => ({ setNumber, weight, reps });

// A set is finished when it has both numbers. A weight on its own is not a set.
check('weight and reps is a finished set', isFinishedSet(set('40', '10')));
check('a weight with no reps is not', !isFinishedSet(set('40', '')));
check('reps with no weight is not', !isFinishedSet(set('', '10')));
check('an empty row is not', !isFinishedSet(set('', '')));
check('whitespace is not a number', !isFinishedSet(set('   ', '  ')));
check('nothing at all is not a set', !isFinishedSet(null));

const logged = [set('25', '12', 1), set('30', '10', 2), set('32.5', '9', 3), set('32.5', '8', 4)];
eq('four logged sets count as four', finishedSetCount(logged), 4);

// The case that was wrong in the app: a card whose sets were all logged already, and the member
// corrects one weight. Nothing new was finished, so nothing may start.
check('editing an already-logged weight does not finish a set',
  !finishedASet(logged, [set('27.5', '12', 1), set('30', '10', 2), set('32.5', '9', 3), set('32.5', '8', 4)]));
check('editing reps does not either',
  !finishedASet(logged, [set('25', '13', 1), set('30', '10', 2), set('32.5', '9', 3), set('32.5', '8', 4)]));
check('re-saving the same numbers does not',
  !finishedASet(logged, logged.map((row) => ({ ...row }))));
check('deleting a set does not',
  !finishedASet(logged, logged.slice(0, 3)));
check('a row that was already logged, saved again unchanged, does not',
  !finishedASet([set('40', '10')], [set('40', '10')]));

// The case that must still start it: a set that was not finished before and is now.
check('logging the first set of a card finishes one', finishedASet(undefined, [set('40', '10')]));
check('filling the reps of a set that only had a weight finishes one',
  finishedASet([set('40', '')], [set('40', '10')]));
check('adding a second set to a logged row finishes one',
  finishedASet([set('40', '10')], [set('40', '10'), set('45', '8', 2)]));
check('an empty row that gets both numbers finishes one',
  finishedASet([set('', ''), set('', '')], [set('40', '10'), set('', '')]));
check('two sets finished at once still counts as finishing', finishedASet([], [set('40', '10'), set('45', '8', 2)]));

// Which set the timer names: the last one in the row that carries numbers.
eq('the last finished set is the last one with numbers', lastFinishedSetIndex(logged), 3);
eq('an unfinished row at the end does not become the named set', lastFinishedSetIndex([set('40', '10'), set('45', '')]), 0);
eq('a row with nothing finished has no set to name', lastFinishedSetIndex([set('', ''), set('', '')]), -1);
eq('and neither has an empty row', lastFinishedSetIndex([]), -1);

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
