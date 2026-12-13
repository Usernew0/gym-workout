/**
 * Body measurements: the arithmetic, the typo guards and the wording, without a browser.
 *
 * The rules this checks are the ones a member would notice if they went wrong: a number typed
 * in inches is not silently rewritten, a first measurement is not reported as a change, a
 * second entry on the same day does not leave two rows that disagree, and a slipped decimal
 * point is refused with a reason instead of saved.
 */
import {
  CM_PER_INCH, MEASUREMENT_SITES, SANITY_BOUNDS_CM, checkMeasurement, convertLength,
  deleteEntry, entryHasValues, isCalendarDate, newEntryId, preferredUnit, saveEntry,
  siteSeries, siteSummaries, toCm,
  type MeasurementEntry,
} from '../src/lib/measurements';
import { translate } from '../src/lib/i18n';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) { passed += 1; return; }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};
const eq = (label: string, actual: unknown, expected: unknown) =>
  check(label, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });

const TODAY = '2026-12-13';
const entry = (date: string, values: MeasurementEntry['values'], unit: MeasurementEntry['unit'] = 'cm', note?: string): MeasurementEntry =>
  ({ id: `e-${date}`, date, unit, values, ...(note ? { note } : {}) });

// ---------------------------------------------------------------- units
eq('a number in the unit it was typed in is not re-rounded', convertLength(82.5, 'cm', 'cm'), 82.5);
eq('inches convert to centimetres', convertLength(32, 'in', 'cm'), 81.3);
eq('centimetres convert to inches', convertLength(81.3, 'cm', 'in'), 32);
eq('one inch is 2.54 cm', CM_PER_INCH, 2.54);
eq('a stored inch measurement reads back as the same centimetres', toCm(32, 'in'), 81.3);
eq('a stored centimetre measurement is already centimetres', toCm(81.3, 'cm'), 81.3);

// ---------------------------------------------------------------- dates
check('a real calendar day is accepted', isCalendarDate('2026-12-13'));
check('a day that does not exist is refused', !isCalendarDate('2026-02-30'));
check('a malformed date is refused', !isCalendarDate('13/12/2026'));

// ---------------------------------------------------------------- typo guards
const ok = (site: Parameters<typeof checkMeasurement>[0], raw: string, unit: 'cm' | 'in' = 'cm', date = TODAY) =>
  checkMeasurement(site, raw, unit, date, TODAY);
eq('a normal waist is accepted', ok('waist', '84').ok, true);
eq('a comma decimal is read', ok('waist', '84,5').cm, 84.5);
eq('text is refused as not a number', ok('waist', 'abc').problem, 'notANumber');
eq('an empty field is refused as not a number', ok('waist', '  ').problem, 'notANumber');
eq('a slipped decimal point is refused as too small', ok('waist', '8.4').problem, 'tooSmall');
eq('an absurdly large number is refused as too large', ok('waist', '840').problem, 'tooLarge');
eq('a future date is refused', ok('waist', '84', 'cm', '2026-12-14').problem, 'futureDate');
eq('today is allowed', ok('waist', '84', 'cm', TODAY).ok, true);
eq('a bad date is refused before the number is judged', ok('waist', 'abc', 'cm', 'nope').problem, 'notANumber');
eq('inches are judged in centimetres, not in their own number', ok('waist', '33', 'in').ok, true);
eq('a tiny inch number is refused in centimetres too', ok('waist', '3', 'in').problem, 'tooSmall');
check('every site has a wide but finite range',
  MEASUREMENT_SITES.every((site) => SANITY_BOUNDS_CM[site].min > 0 && SANITY_BOUNDS_CM[site].max > SANITY_BOUNDS_CM[site].min));

// ---------------------------------------------------------------- saving
const day1 = entry('2026-12-01', { waist: 86, chest: 104 });
const day2 = entry('2026-12-08', { waist: 84.5 });
const saved = saveEntry([], day1);
eq('the first save is the only row', saved.length, 1);
const sameDay = entry('2026-12-01', { waist: 85 });
const replaced = saveEntry(saved, sameDay);
eq('a second entry on the same day replaces that day instead of adding a row', replaced.length, 1);
eq('and the newer numbers are the ones kept', replaced[0].values.waist, 85);
const ordered = saveEntry(saveEntry(replaced, day2), entry('2026-11-24', { hips: 98 }));
eq('entries are newest first', ordered.map((row) => row.date), ['2026-12-08', '2026-12-01', '2026-11-24']);
eq('deleting removes exactly one row', deleteEntry(ordered, 'e-2026-12-01').map((row) => row.date), ['2026-12-08', '2026-11-24']);
check('a row with nothing measured is not a record', !entryHasValues(entry('2026-12-09', {})));
check('a row with one measurement is a record', entryHasValues(entry('2026-12-09', { calf: 38 })));
eq('a new id carries the day it belongs to', newEntryId('2026-12-13', 1765620000123), 'bm-2026-12-13-1765620000123');

// ---------------------------------------------------------------- what the screen may say
const history = [
  entry('2026-11-01', { waist: 88, arm: 36 }),
  entry('2026-11-15', { waist: 86.5 }),
  entry('2026-12-01', { waist: 85, arm: 36.5 }),
];
const summaries = siteSummaries(history, 'cm');
const waist = summaries.find((row) => row.site === 'waist');
const arm = summaries.find((row) => row.site === 'arm');
eq('the summary shows the newest value', waist?.value, 85);
eq('the change is against that site\'s own previous measurement', waist?.change, -1.5);
eq('and it says which day it is compared with', waist?.previousDate, '2026-11-15');
eq('a site measured once has no change to report', arm?.change, 0.5);
eq('the arm compares against the one earlier measurement', arm?.previousDate, '2026-11-01');
check('a site never measured is absent rather than shown as a dash',
  !summaries.some((row) => row.site === 'hips'));
eq('the summary can be shown in inches', siteSummaries(history, 'in').find((row) => row.site === 'waist')?.value, 33.5);
const single = siteSummaries([entry('2026-12-01', { neck: 38 })], 'cm')[0];
eq('a first measurement reports no change', single.change, null);
eq('and names no previous day', single.previousDate, null);

// A member who measured in inches and then in centimetres still gets one comparable history.
const mixed = [
  entry('2026-11-01', { chest: 41 }, 'in'),
  entry('2026-12-01', { chest: 102 }, 'cm'),
];
const chestSeries = siteSeries(mixed, 'chest');
eq('the history keeps each number in its own unit', chestSeries.map((point) => point.unit), ['in', 'cm']);
eq('and compares them in centimetres', chestSeries.map((point) => point.cm), [104.1, 102]);
eq('so the change is negative for a shrinking chest', siteSummaries(mixed, 'cm')[0].change, -2.1);

// ---------------------------------------------------------------- the unit a new entry starts in
eq('a first visit starts in centimetres', preferredUnit([]), 'cm');
eq('a member who last measured in inches starts in inches', preferredUnit([entry('2026-12-01', { waist: 33 }, 'in')]), 'in');

// ---------------------------------------------------------------- the wording exists in both languages
const KEYS = [
  'measure.title', 'measure.hint', 'measure.date', 'measure.unit', 'measure.note', 'measure.save',
  'measure.empty', 'measure.nothingTyped', 'measure.latest', 'measure.first', 'measure.change',
  'measure.delete', 'measure.deleteAria',
  ...MEASUREMENT_SITES.map((site) => `measure.site.${site}`),
  ...['notANumber', 'tooSmall', 'tooLarge', 'futureDate', 'badDate'].map((problem) => `measure.problem.${problem}`),
];
check('every measurement string exists in English and Arabic and differs between them',
  KEYS.every((key) => {
    const en = translate('en', key);
    const ar = translate('ar', key);
    return en.length > 0 && ar.length > 0 && en !== ar && en !== key;
  }),
  KEYS.filter((key) => {
    const en = translate('en', key);
    const ar = translate('ar', key);
    return !(en.length > 0 && ar.length > 0 && en !== ar && en !== key);
  }));

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
