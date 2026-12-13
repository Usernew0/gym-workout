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
  pickPlateWeight,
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

// ---------------------------------------------------------------- the weight the panel describes
const w = (weight: string, unit?: 'kg' | 'lbs') => ({ weight, unit });
eq('a set being filled in wins over this week\'s heaviest',
  pickPlateWeight([w('60'), w('80')], [w('100')], 'kg', 0), { kg: 60, source: 'editing' });
eq('an empty row being edited falls back to this week\'s heaviest',
  pickPlateWeight([w('60'), w('80')], [w('100')], 'kg', 2), { kg: 80, source: 'thisWeek' });
eq('a row with a comma decimal is read as a number',
  pickPlateWeight([w('72,5')], undefined, 'kg', 0), { kg: 72.5, source: 'editing' });
eq('with nothing logged this week the panel takes last week\'s best',
  pickPlateWeight(undefined, [w('90'), w('95')], 'kg', null), { kg: 95, source: 'lastWeek' });
eq('with no history at all there is no panel', pickPlateWeight(undefined, undefined, 'kg', 0), null);
eq('a pound row in a kilogram plan is converted',
  Math.round((pickPlateWeight([w('225', 'lbs')], undefined, 'kg', 0)!.kg) * 100) / 100, 102.06);
eq('a kilogram row in a pound plan is converted back',
  Math.round((pickPlateWeight([w('100', 'kg')], undefined, 'lbs', 0)!.kg) * 100) / 100, 220.46);
eq('a pound plan keeps pounds', pickPlateWeight([w('225', 'lbs')], undefined, 'lbs', 0)!.kg, 225);
eq('an editing row with junk text does not win',
  pickPlateWeight([w('abc'), w('50')], undefined, 'kg', 0), { kg: 50, source: 'thisWeek' });
check('every source has its own sentence in both languages',
  (['editing', 'thisWeek', 'lastWeek'] as const).every((source) =>
    translate('en', `plates.from.${source}`).length > 0
    && translate('ar', `plates.from.${source}`).length > 0
    && translate('en', `plates.from.${source}`) !== translate('ar', `plates.from.${source}`)));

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
