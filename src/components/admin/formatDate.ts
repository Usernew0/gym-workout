/**
 * Dates the way a person reads them on this panel.
 *
 * The panel used to print ISO timestamps («2026-12-19T23:59:59.999Z») and to rely on the
 * browser's own date field for the rest, which showed «12/19/2026» under a hint that said
 * day/month/year. Neither is a date an Arabic reader recognises, so every date a person is
 * meant to read goes through here: the day, the month by name, the year.
 *
 * Digits stay Latin on purpose: the rest of the panel counts in Latin digits («بعد 26 يوم»,
 * «33 تمرين»), and a single screen mixing two numeral systems reads worse than either.
 */
const MONTHS_AR = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];
const MONTHS_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** «19 ديسمبر 2026». An unparseable value comes back untouched rather than as "Invalid Date". */
export function readableDate(value: string | null | undefined, lang: 'ar' | 'en'): string {
  const raw = String(value || '').trim();
  if (!raw) return '';
  // A date-only value is read at UTC midnight, so a timezone behind UTC cannot show the day before.
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00.000Z` : raw;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return raw;
  const day = at.getUTCDate();
  const month = (lang === 'ar' ? MONTHS_AR : MONTHS_EN)[at.getUTCMonth()];
  return `${day} ${month} ${at.getUTCFullYear()}`;
}
