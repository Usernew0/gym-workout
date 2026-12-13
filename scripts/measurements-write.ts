/**
 * The measurements key: what a member may store on their own account document.
 *
 * `bodyMeasurements` is the first member-writable key with real structure, so this is
 * the fixture that decides what "sanitized" means for it. Everything below runs the
 * shipped function from server/memberWritePolicy.ts, the same one api/seo.ts calls
 * before it writes.
 *
 * Run with: npx tsx scripts/measurements-write.ts
 */
import {
  BODY_MEASUREMENT_SITES,
  MAX_MEASUREMENT_ENTRIES,
  MAX_MEASUREMENT_SITES_PER_ENTRY,
  MAX_MEASUREMENT_VALUE,
  normalizeMeasurementDate,
  normalizeMeasurementValue,
  sanitizeMemberMeasurements,
} from '../server/memberWritePolicy.js';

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
const entry = (date: string, sites: Record<string, unknown>) => ({ date, sites });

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

console.log('\n3. Numbers: finite, in range, one decimal');
{
  check('a plain number passes', normalizeMeasurementValue(82.4) === 82.4);
  check('a numeric string passes', normalizeMeasurementValue('82.4') === 82.4);
  check('more precision is rounded to one decimal', normalizeMeasurementValue(82.44) === 82.4);
  check('NaN is refused', normalizeMeasurementValue(NaN) === null);
  check('Infinity is refused', normalizeMeasurementValue(Infinity) === null);
  check('a boolean is refused', normalizeMeasurementValue(true) === null);
  check('zero is refused', normalizeMeasurementValue(0) === null);
  check('a negative is refused', normalizeMeasurementValue(-5) === null);
  check(`above ${MAX_MEASUREMENT_VALUE} is refused`, normalizeMeasurementValue(501) === null);
  check('a slipped decimal (820) is refused', normalizeMeasurementValue(820) === null);
}

console.log('\n4. What survives inside a list');
{
  const rows = sanitizeMemberMeasurements(
    [
      entry('2026-12-01', { chest: 104, waist: 88.5, arm: '38.2' }),
      entry('2026-12-02', { chest: 104.5, waist: 'nonsense', arm: 38.4 }),
      // Junk that must not be stored: an unknown shape, a bad date, a non-list sites map.
      'not an entry',
      entry('2026-13-01', { chest: 100 }),
      entry('2026-12-03', { chest: 105 }),
      { date: '2026-12-04', sites: 'chest 100' },
      { date: '2026-12-05', sites: { chest: 100 }, extra: 'ignored' },
    ],
    { now: NOW }
  )!;
  // Four entries are valid: the three dated ones plus 2026-12-05, which carried an extra
  // field that is dropped rather than disqualifying the entry.
  check('the valid entries survive, the junk does not', rows.length === 4, rows.map((r) => r.date).join(','));
  check('newest first', rows[0].date === '2026-12-05' && rows[3].date === '2026-12-01', rows.map((r) => r.date).join(','));
  check('a bad site value is dropped, its neighbours kept', !('waist' in rows[2].sites) && rows[2].sites.chest === 104.5, JSON.stringify(rows[2].sites));
  check('a numeric string is stored as a number', rows[2].sites.arm === 38.4, String(rows[2].sites.arm));
  check('the bad date entry is gone', !rows.some((r) => r.date.startsWith('2026-13')));
  check('an entry with no valid site is gone', !rows.some((r) => r.date === '2026-12-04'));
  check('extra fields are not carried', Object.keys(rows[0]).sort().join(',') === 'date,sites', Object.keys(rows[0]).join(','));

  const duplicate = sanitizeMemberMeasurements(
    [entry('2026-12-10', { chest: 100 }), entry('2026-12-10', { chest: 101 })],
    { now: NOW }
  )!;
  check('a corrected entry for the same day wins', duplicate.length === 1 && duplicate[0].sites.chest === 101, JSON.stringify(duplicate));

  const tooManySites: Record<string, number> = {};
  for (let i = 0; i < MAX_MEASUREMENT_SITES_PER_ENTRY + 5; i += 1) tooManySites[`site${i}`] = 50;
  const capped = sanitizeMemberMeasurements([entry('2026-12-11', tooManySites)], { now: NOW })!;
  check(
    `at most ${MAX_MEASUREMENT_SITES_PER_ENTRY} sites are kept`,
    Object.keys(capped[0].sites).length === MAX_MEASUREMENT_SITES_PER_ENTRY,
    String(Object.keys(capped[0].sites).length)
  );

  const hostile = sanitizeMemberMeasurements(
    [entry('2026-12-12', { ['x'.repeat(200)]: 50, 'CHEST': 100, 'ch est': 90, __proto__: 80 } as any)],
    { now: NOW }
  )!;
  check('an oversized site key is dropped', Object.keys(hostile[0].sites).every((key) => key.length <= 24), Object.keys(hostile[0].sites).join(','));
  check('a site key is lowercased', 'chest' in hostile[0].sites, Object.keys(hostile[0].sites).join(','));
  check('a key with a space is dropped', !Object.keys(hostile[0].sites).some((key) => key.includes(' ')));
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
  check('the oldest kept is the 400th day back', rows[rows.length - 1].date === new Date(NOW.getTime() - (MAX_MEASUREMENT_ENTRIES - 1) * 86_400_000).toISOString().slice(0, 10), rows[rows.length - 1].date);
}

console.log('\n6. The site vocabulary');
{
  check(
    'the site list is empty today, so any well-formed key is accepted',
    BODY_MEASUREMENT_SITES.length === 0,
    BODY_MEASUREMENT_SITES.join(',')
  );
  const pinned = sanitizeMemberMeasurements([entry('2026-12-15', { chest: 100, mystery: 60 })], {
    now: NOW,
    sites: ['chest', 'waist'],
  })!;
  check('with a list set, an unknown site is dropped', !('mystery' in pinned[0].sites) && pinned[0].sites.chest === 100, JSON.stringify(pinned[0].sites));
  check(
    'and an entry left with nothing is dropped entirely',
    sanitizeMemberMeasurements([entry('2026-12-16', { mystery: 60 })], { now: NOW, sites: ['chest'] })!.length === 0
  );
}

console.log(`\n${passed} checks passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
