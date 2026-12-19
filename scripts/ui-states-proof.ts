/**
 * Three states a member could see and could not trust.
 *
 *  - A progress card printing −100% on a window with nothing in it, which reads as a collapse
 *    rather than as an empty week.
 *  - An exercise card saying no records are shown directly above weight and rep values.
 *  - A free-session Save button painted as enabled while the note under it asks for a set.
 *
 * The first is a real function with a real answer; the other two are structural, because they
 * are about what the screen renders, and the check is that the condition and the styling exist
 * and are wired to the state they name.
 */
import fs from 'node:fs';
import path from 'node:path';
import { cardChange, periodHasData } from '../src/lib/progressCards';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};

// ---------------------------------------------------------------- 1. the empty window
const empty = { workouts: 0, volumeKg: 0, sets: 0 };
const worked = { workouts: 1, volumeKg: 147825, sets: 304 };

check('an empty window has no data', !periodHasData(empty));
check('a worked window does', periodHasData(worked));
check('no data in this window never prints a change', cardChange(false, true, 0, 304) === null);
check('no earlier period never prints a change', cardChange(true, false, 304, 0) === null);
check('both present prints the change', cardChange(true, true, 0, 304) === -100);
check('and a real gain is a gain', cardChange(true, true, 300, 200) === 50);

const overview = fs.readFileSync(path.join(process.cwd(), 'src/components/gym/progress/ProgressOverview.tsx'), 'utf8');
check('the cards read the guarded change', (overview.match(/change=\{changeFor\(/g) || []).length === 3);
check('the cards no longer call the raw percentage', !overview.includes('change={changePercent('));
check('the comparison line has an empty state', overview.includes("t('progress.noDataYet')"));
check('and it only offers a comparison once there is data', /!hasData\s*\n?\s*\?\s*t\('progress\.noDataYet'\)/.test(overview));

// ---------------------------------------------------------------- 2. the catalogue line
const app = fs.readFileSync(path.join(process.cwd(), 'src/components/gym/GymApp.tsx'), 'utf8');
check('the card knows whether numbers are on screen', app.includes('const hasNumbersOnScreen = setEntries.some('));
check('and the no-records line is gated on it', /showUnmatchedRecord = [\s\S]{0,220}&& !hasNumbersOnScreen/.test(app));

// ---------------------------------------------------------------- 3. the disabled Save button
const free = fs.readFileSync(path.join(process.cwd(), 'src/components/gym/FreeSessionCard.tsx'), 'utf8');
check('the free-session button still disables itself', free.includes('disabled={saving || !hasWork}'));
check('and looks disabled when it is', free.includes("'bg-neutral-800 text-neutral-500 border-white/10 cursor-not-allowed'"));
check('and does not paint green in that state', !free.includes('disabled:opacity-50'));

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
