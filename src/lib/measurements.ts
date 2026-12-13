/**
 * Body measurements: what the member measures, how a number is checked, and what the screen
 * is allowed to say about a change.
 *
 * Three rules keep this honest.
 *
 * 1. A number is stored exactly as it was typed, with the unit it was typed in. Conversion to
 *    centimetres happens only to compare two entries, so a member who measures in inches never
 *    sees their own number quietly rewritten.
 * 2. A value outside a wide sanity range is refused with the reason, rather than saved. The
 *    range is a typo guard, not a health judgement: it says a waist of 4 cm is a slip of the
 *    keyboard, and it says nothing about whether a body is healthy.
 * 3. A change is only reported against the member's own previous measurement of that same
 *    site, and only when there is one. A first measurement is not a change of zero.
 */
/** A length unit, which is not the same thing as the weight unit the plans use. */
export type LengthUnit = 'cm' | 'in';

export const CM_PER_INCH = 2.54;

/** The sites this screen records, in the order it shows them. */
export const MEASUREMENT_SITES = [
  'neck', 'shoulders', 'chest', 'waist', 'hips', 'thigh', 'arm', 'forearm', 'calf',
] as const;

export type MeasurementSite = (typeof MEASUREMENT_SITES)[number];

export interface MeasurementEntry {
  id: string;
  /** The day it was taken, YYYY-MM-DD. One entry per day: a second save replaces that day. */
  date: string;
  /** The unit the numbers in this entry were typed in. */
  unit: LengthUnit;
  /** Only the sites actually measured that day. An empty site is not zero. */
  values: Partial<Record<MeasurementSite, number>>;
  note?: string;
  updatedAt?: string;
}

/**
 * Typo guards, in centimetres. Wide on purpose: they catch a misplaced decimal point, and
 * they are not a claim about what a measurement should be.
 */
export const SANITY_BOUNDS_CM: Record<MeasurementSite, { min: number; max: number }> = {
  neck: { min: 20, max: 80 },
  shoulders: { min: 50, max: 200 },
  chest: { min: 40, max: 200 },
  waist: { min: 35, max: 200 },
  hips: { min: 50, max: 200 },
  thigh: { min: 20, max: 120 },
  arm: { min: 12, max: 80 },
  forearm: { min: 10, max: 60 },
  calf: { min: 15, max: 80 },
};

const round1 = (value: number): number => Math.round(value * 10) / 10;

/** A length in another unit. Same unit in and out is the same number, not a re-rounding. */
export function convertLength(value: number, from: LengthUnit, to: LengthUnit): number {
  if (!Number.isFinite(value)) return 0;
  if (from === to) return value;
  return from === 'in' ? round1(value * CM_PER_INCH) : round1(value / CM_PER_INCH);
}

/** A length in centimetres, which is the unit comparisons are made in. */
export const toCm = (value: number, unit: LengthUnit): number => convertLength(value, unit, 'cm');

export type MeasurementProblem = 'notANumber' | 'tooSmall' | 'tooLarge' | 'futureDate' | 'badDate';

export interface MeasurementCheck {
  ok: boolean;
  problem?: MeasurementProblem;
  /** The value in centimetres, present only when the number itself was readable. */
  cm?: number;
}

const DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

/** Is this a real calendar day, written YYYY-MM-DD? */
export function isCalendarDate(value: string): boolean {
  if (!DATE_SHAPE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const asDate = new Date(Date.UTC(y, m - 1, d));
  return asDate.getUTCFullYear() === y && asDate.getUTCMonth() === m - 1 && asDate.getUTCDate() === d;
}

/**
 * Check one typed number before it is saved.
 *
 * `todayISO` is passed in rather than read from the clock so the proof can pin it, and so a
 * member's own timezone decides what "today" means at the call site.
 */
export function checkMeasurement(
  site: MeasurementSite,
  raw: string,
  unit: LengthUnit,
  dateISO: string,
  todayISO: string,
): MeasurementCheck {
  const value = parseFloat((raw || '').trim().replace(',', '.'));
  if (!Number.isFinite(value)) return { ok: false, problem: 'notANumber' };
  if (!isCalendarDate(dateISO)) return { ok: false, problem: 'badDate' };
  if (dateISO > todayISO) return { ok: false, problem: 'futureDate' };
  const cm = toCm(value, unit);
  const bounds = SANITY_BOUNDS_CM[site];
  if (cm < bounds.min) return { ok: false, problem: 'tooSmall', cm };
  if (cm > bounds.max) return { ok: false, problem: 'tooLarge', cm };
  return { ok: true, cm };
}

/** Newest first. Ties on the same day keep the entry that was saved last. */
const byDateDesc = (a: MeasurementEntry, b: MeasurementEntry): number =>
  b.date.localeCompare(a.date);

/**
 * Save an entry: one entry per day, so a second save on the same day replaces that day's
 * numbers instead of leaving two rows that disagree about the same body.
 */
export function saveEntry(list: MeasurementEntry[], entry: MeasurementEntry): MeasurementEntry[] {
  const kept = list.filter((existing) => existing.id !== entry.id && existing.date !== entry.date);
  return [...kept, entry].sort(byDateDesc);
}

export function deleteEntry(list: MeasurementEntry[], id: string): MeasurementEntry[] {
  return list.filter((entry) => entry.id !== id);
}

/** Does this entry carry at least one number? A row with nothing measured is not a record. */
export const entryHasValues = (entry: MeasurementEntry): boolean =>
  MEASUREMENT_SITES.some((site) => Number.isFinite(entry.values[site]));

export interface SitePoint {
  date: string;
  /** The value as the member typed it, in the entry's own unit. */
  value: number;
  unit: LengthUnit;
  cm: number;
}

/** One site's history, oldest first, so a chart or a delta can read it in order. */
export function siteSeries(entries: MeasurementEntry[], site: MeasurementSite): SitePoint[] {
  return entries
    .filter((entry) => Number.isFinite(entry.values[site]))
    .map((entry) => {
      const value = entry.values[site] as number;
      return { date: entry.date, value, unit: entry.unit, cm: toCm(value, entry.unit) };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

export interface SiteSummary {
  site: MeasurementSite;
  /** The newest measurement of this site, shown in the unit asked for. */
  value: number;
  unit: LengthUnit;
  date: string;
  /** The change from the previous measurement of the same site, in the same unit. */
  change: number | null;
  previousDate: string | null;
}

/**
 * The newest number for each site, with the change from that site's own previous measurement.
 *
 * A site with only one measurement has a null change: the first number is a starting point,
 * not a change of zero. A site never measured is absent, so the screen can leave it out
 * instead of printing a dash that looks like a measurement.
 */
export function siteSummaries(entries: MeasurementEntry[], unit: LengthUnit): SiteSummary[] {
  return MEASUREMENT_SITES.flatMap((site) => {
    const series = siteSeries(entries, site);
    if (series.length === 0) return [];
    const latest = series[series.length - 1];
    const previous = series.length > 1 ? series[series.length - 2] : null;
    return [{
      site,
      value: round1(convertLength(latest.value, latest.unit, unit)),
      unit,
      date: latest.date,
      change: previous ? round1(convertLength(latest.value, latest.unit, unit)
        - convertLength(previous.value, previous.unit, unit)) : null,
      previousDate: previous ? previous.date : null,
    }];
  });
}

/**
 * The unit a new entry should be typed in: the unit of the member's most recent entry, so a
 * member who switched to inches is not asked to switch back on every visit.
 */
export function preferredUnit(entries: MeasurementEntry[], fallback: LengthUnit = 'cm'): LengthUnit {
  return entries.length > 0 ? entries[0].unit : fallback;
}

/** A stable id for a new entry, from the day it belongs to and the moment it was saved. */
export function newEntryId(dateISO: string, savedAtMs: number): string {
  return `bm-${dateISO}-${Math.floor(savedAtMs)}`;
}
