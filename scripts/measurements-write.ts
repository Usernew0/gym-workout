/**
 * The measurements key: what a member may store on their own account document.
 *
 * `bodyMeasurements` is the first member-writable key with real structure, so this is the
 * fixture that decides what "sanitized" means for it. Everything below runs the shipped
 * function from server/memberWritePolicy.ts, the same one api/seo.ts calls before it
 * writes, against the same vocabulary and bounds the card uses
 * (MEASUREMENT_SITES and SANITY_BOUNDS_CM in src/lib/measurements.ts).
 *
 * Run with: npx tsx scripts/measurements-write.ts
 */
import {
  MAX_MEASUREMENT_ENTRIES,
  MAX_MEASUREMENT_NOTE_CHARS,
  normalizeMeasurementDate,
  normalizeMeasurementValue,
  sanitizeMemberMeasurements,
} from '../server/memberWritePolicy.js';
import { MEASUREMENT_SITES, SANITY_BOUNDS_CM } from '../src/lib/measurements.js';

let passed = 0;
const failures: string[] = [];
function check(name: string, ok: boolean, detail?: string) {
  if (ok) {
    passed += 1;
    console.log(`  ok   ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    failures.push(name);
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

const NOW = new Date('2026-12-20T09:00:00.000Z');
let seq = 0;
const entry = (date: string, values: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  id: `m${++seq}`,
  date,
  unit: 'cm' as const,
  values,
  ...extra,
});

console.log('\n1. The value has to be a list');
{
  check('an array is accepted', sanitizeMemberMeasurements([], { now: NOW }) !== null);
  check('an object is refused', sanitizeMemberMeasurements({ date: '2026-12-01' }, { now: NOW }) === null);
  check('a string is refused', sanitizeMemberMeasurements('chest 100', { now: NOW }) === null);
  check('null is refused', sanitizeMemberMeasurements(null, { now: NOW }) === null);
  check('undefined is refused', sanitizeMemberMeasurements(undefined, { now: NOW }) === null);
}

console.log('\n2. Dates: shape, calendar, and the future');
{
  check('a plain date passes', normalizeMeasurementDate('2026-12-01', NOW) === '2026-12-01');
  check('a timestamp is not a date', normalizeMeasurementDate('2026-12-01T10:00:00Z', NOW) === null);
  check('a slashed date is not a date', normalizeMeasurementDate('01/12/2026', NOW) === null);
  check('the 31st of February is refused', normalizeMeasurementDate('2026-02-31', NOW) === null);
  check('the 29th of February in a leap year passes', normalizeMeasurementDate('2024-02-29', NOW) === '2024-02-29');
  check('a future date is refused', normalizeMeasurementDate('2026-12-21', NOW) === null);
  check('today is allowed', normalizeMeasurementDate('2026-12-20', NOW) === '2026-12-20');
  check('a date before the app existed is refused', normalizeMeasurementDate('1985-06-01', NOW) === null);
}

console.log('\n3. Numbers: the card\'s own bounds, in the unit they were typed');
{
  check('a chest inside the bounds passes', normalizeMeasurementValue('chest', 104, 'cm') === 104);
  check('more precision is rounded to one decimal', normalizeMeasurementValue('chest', 104.44, 'cm') === 104.4);
  check('a numeric string passes', normalizeMeasurementValue('chest', '104.4', 'cm') === 104.4);
  check('a waist of 4 cm is a slip and is refused', normalizeMeasurementValue('waist', 4, 'cm') === null);
  check('a chest of 820 is a slipped decimal and is refused', normalizeMeasurementValue('chest', 820, 'cm') === null);
  check('NaN is refused', normalizeMeasurementValue('chest', NaN, 'cm') === null);
  check('Infinity is refused', normalizeMeasurementValue('chest', Infinity, 'cm') === null);
  check('a boolean is refused', normalizeMeasurementValue('chest', true, 'cm') === null);
  check('zero is refused', normalizeMeasurementValue('chest', 0, 'cm') === null);
  check('a negative is refused', normalizeMeasurementValue('chest', -5, 'cm') === null);
  // 41 in = 104.14 cm, inside the chest bounds; 3 in = 7.6 cm, below the waist minimum.
  check('inches are checked in centimetres', normalizeMeasurementValue('chest', 41, 'in') === 41);
  check('and an inch value that is too small is still refused', normalizeMeasurementValue('waist', 3, 'in') === null);
  check('a site outside the vocabulary is refused', normalizeMeasurementValue('mystery', 100, 'cm') === null);
  check(
    'every site the card offers has bounds here',
    MEASUREMENT_SITES.every((site) => Boolean(SANITY_BOUNDS_CM[site])),
    MEASUREMENT_SITES.join(',')
  );
}

console.log('\n4. What survives inside a list');
{
  const rows = sanitizeMemberMeasurements(
    [
      entry('2026-12-01', { chest: 104, waist: 88.5, arm: '38.2' }),
      entry('2026-12-02', { chest: 104.5, waist: 'nonsense', arm: 38.4 }),
      'not an entry',
      entry('2026-13-01', { chest: 100 }),
      entry('2026-12-05', { chest: 100 }, { extra: 'ignored' }),
      { date: '2026-12-04', unit: 'cm', id: 'm99', values: 'chest 100' },
    ],
    { now: NOW }
  )!;
  check('the valid entries survive, the junk does not', rows.length === 3, rows.map((r) => r.date).join(','));
  check('newest first', rows[0].date === '2026-12-05' && rows[2].date === '2026-12-01', rows.map((r) => r.date).join(','));
  // rows[1] is 2026-12-02, the entry with a nonsense waist beside two good numbers.
  check('a bad site value is dropped, its neighbours kept', !('waist' in rows[1].values) && rows[1].values.chest === 104.5, JSON.stringify(rows[1].values));
  check('a numeric string is stored as a number', rows[1].values.arm === 38.4, String(rows[1].values.arm));
  check('the bad date entry is gone', !rows.some((r) => r.date.startsWith('2026-13')));
  check('an entry whose values are not a map is gone', !rows.some((r) => r.date === '2026-12-04'));
  check('extra fields are not carried', Object.keys(rows[0]).sort().join(',') === 'date,id,unit,updatedAt,values', Object.keys(rows[0]).join(','));
  check('the stored shape is the shape the card reads', rows[0].unit === 'cm' && typeof rows[0].id === 'string' && Boolean(rows[0].values), JSON.stringify(rows[0]));

  const duplicate = sanitizeMemberMeasurements(
    [entry('2026-12-10', { chest: 100 }), entry('2026-12-10', { chest: 101 })],
    { now: NOW }
  )!;
  check('a corrected entry for the same day wins', duplicate.length === 1 && duplicate[0].values.chest === 101, JSON.stringify(duplicate));

  const unknown = sanitizeMemberMeasurements([entry('2026-12-12', { chest: 100, mystery: 60 })], { now: NOW })!;
  check('an unknown site is dropped now the vocabulary is pinned', !('mystery' in unknown[0].values) && unknown[0].values.chest === 100, JSON.stringify(unknown[0].values));
  check(
    'an entry left with no known site is dropped entirely',
    sanitizeMemberMeasurements([entry('2026-12-13', { mystery: 60 })], { now: NOW })!.length === 0
  );

  const noUnit = sanitizeMemberMeasurements([{ id: 'm1', date: '2026-12-14', values: { chest: 100 } }], { now: NOW })!;
  check('an entry with no unit is dropped rather than guessed', noUnit.length === 0, JSON.stringify(noUnit));
  const badUnit = sanitizeMemberMeasurements([{ id: 'm2', date: '2026-12-14', unit: 'kg', values: { chest: 100 } }], { now: NOW })!;
  check('an entry with an unknown unit is dropped', badUnit.length === 0);
  const noId = sanitizeMemberMeasurements([{ date: '2026-12-14', unit: 'cm', values: { chest: 100 } }], { now: NOW })!;
  check('an entry with no id is dropped', noId.length === 0);

  const longNote = sanitizeMemberMeasurements([entry('2026-12-15', { chest: 100 }, { note: 'x'.repeat(400) })], { now: NOW })!;
  check(`a note is capped at ${MAX_MEASUREMENT_NOTE_CHARS} characters`, longNote[0].note?.length === MAX_MEASUREMENT_NOTE_CHARS, String(longNote[0].note?.length));
}

console.log('\n5. The cap on entries');
{
  const many = Array.from({ length: MAX_MEASUREMENT_ENTRIES + 50 }, (_, i) => {
    const date = new Date(NOW.getTime() - i * 86_400_000).toISOString().slice(0, 10);
    return entry(date, { chest: 100 });
  });
  const rows = sanitizeMemberMeasurements(many, { now: NOW })!;
  check(`the list is capped at ${MAX_MEASUREMENT_ENTRIES}`, rows.length === MAX_MEASUREMENT_ENTRIES, String(rows.length));
  check('and the cap keeps the newest, not the first sent', rows[0].date === '2026-12-20', rows[0].date);
  check(
    'the oldest kept is the 400th day back',
    rows[rows.length - 1].date === new Date(NOW.getTime() - (MAX_MEASUREMENT_ENTRIES - 1) * 86_400_000).toISOString().slice(0, 10),
    rows[rows.length - 1].date
  );
}

console.log(`\n${passed} checks passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
