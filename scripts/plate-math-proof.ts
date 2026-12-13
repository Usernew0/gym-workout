/**
 * Proof run for the plate and warm-up arithmetic (A6).
 *
 *   npx tsx scripts/plate-math-proof.ts
 *
 * Fixtures only, no network. The rules under test: a weight that cannot be loaded is
 * reported as the closest one that can with the gap named, and a ramp step is always
 * loadable and never equals the working weight.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  DEFAULT_LB_PLATE_SET,
  DEFAULT_PLATE_SET,
  formatPlateWeight,
  loadPlates,
  showsPlateCalculator,
  warmupRamp,
} from '../src/lib/plateMath';
import { SEED_CATALOG } from '../src/lib/exerciseCatalog/catalog.seed';
import { translate } from '../src/lib/i18n';

let passed = 0;
const failures: string[] = [];
function check(label: string, condition: boolean, detail?: unknown) {
  if (condition) { passed += 1; return; }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
}
const eq = (label: string, actual: unknown, expected: unknown) =>
  check(label, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });

// ---------------------------------------------------------------- loading plates
eq('100 kg on a 20 kg bar is 40 a side', loadPlates(100).perSide, [25, 15]);
eq('and it is exact', loadPlates(100).exact, true);
eq('the loaded weight is the request', loadPlates(100).loadedKg, 100);
eq('the bar alone is loadable', loadPlates(20).perSide, []);
eq('a request below the bar reports the bare bar and the gap', loadPlates(15),
  { perSide: [], loadedKg: 20, gapKg: 0, exact: false });
eq('an impossible weight reports the closest one and the gap', loadPlates(101),
  { perSide: [25, 15], loadedKg: 100, gapKg: 1, exact: false });
eq('the heaviest plate goes on first', loadPlates(120).perSide, [25, 25]);
eq('a missing plate changes the answer, not the target', loadPlates(100, { barKg: 20, plates: [20, 10, 5], unit: 'kg' }).perSide,
  [20, 20]);
eq('pounds use the pound set', loadPlates(225, DEFAULT_LB_PLATE_SET).perSide, [45, 45]);

// ---------------------------------------------------------------- the ramp
const ramp = warmupRamp(100);
eq('the ramp has one step per share that can be loaded', ramp.map((step) => step.kg), [50, 70, 85]);
eq('each step says the share it came from', ramp.map((step) => step.percent), [50, 70, 85]);
check('each step is loadable with the plates on hand',
  ramp.every((step) => loadPlates(step.kg).exact), ramp);
eq('a step that rounds down says by how much', warmupRamp(93, DEFAULT_PLATE_SET).map((step) => step.roundedKg), [1.5, 0.1, 1.55]);
check('no step equals the working weight', warmupRamp(100).every((step) => step.kg < 100), ramp);
eq('a light working weight only gets steps it can beat the bar with', warmupRamp(40).map((step) => step.kg), [27.5, 32.5]);
eq('a working weight under the bar gets no ramp at all', warmupRamp(15), []);
eq('the ramp is ordered lightest first', warmupRamp(140).map((step) => step.kg),
  [...warmupRamp(140).map((step) => step.kg)].sort((a, b) => a - b));

// ---------------------------------------------------------------- the note reads the same in both languages
eq('a weight phrase is the number then the unit', formatPlateWeight(50.5, 'kg'), '50.5 kg');
eq('the Arabic prefix is a phrase the weight follows', translate('ar', 'plates.rampRoundedPrefix'), 'مقرّب من');
eq('the English prefix is the same shape', translate('en', 'plates.rampRoundedPrefix'), 'rounded from');
check('neither prefix carries a weight placeholder, so the number and unit cannot be split',
  !translate('ar', 'plates.rampRoundedPrefix').includes('{')
  && !translate('en', 'plates.rampRoundedPrefix').includes('{'));
eq('the weight phrase the screen shows is number then unit', formatPlateWeight(50.5, 'kg'), '50.5 kg');

// ---------------------------------------------------------------- only a barbell is loaded with plates
eq('a barbell exercise gets the calculator', showsPlateCalculator('barbell'), true);
eq('a dumbbell does not', showsPlateCalculator('dumbbell'), false);
eq('a machine does not', showsPlateCalculator('machine'), false);
eq('a cable stack does not', showsPlateCalculator('cable'), false);
eq('bodyweight does not', showsPlateCalculator('bodyweight'), false);
eq('an exercise with no catalogue entry does not', showsPlateCalculator(undefined), false);

const barbellEntries = SEED_CATALOG.filter((entry) => showsPlateCalculator(entry.equipment));
eq('the rule comes from the catalogue field, not a name', barbellEntries.length, 11);
eq('and every one of them is the barbell equipment',
  barbellEntries.every((entry) => entry.equipment === 'barbell'), true);
check('no dumbbell, machine, cable or bodyweight entry is included',
  SEED_CATALOG.filter((entry) => entry.equipment !== 'barbell')
    .every((entry) => !showsPlateCalculator(entry.equipment)));

// ---------------------------------------------------------------- report
const OUT_DIR = resolve(process.cwd(), 'tmp/plate-math-proof');
mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(resolve(OUT_DIR, 'report.json'), JSON.stringify({
  passed, failures,
  samples: { hundred: loadPlates(100), impossible: loadPlates(101), ramp: warmupRamp(100) },
}, null, 2));

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
