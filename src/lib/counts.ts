/**
 * Counting things in English and Arabic.
 *
 * English has two cases: one and everything else. Arabic agrees with the number itself, so a
 * counter has four: one, the dual, three to ten, and eleven and above (and zero). Writing these
 * as key pairs would be wrong the moment a count of two or of eleven appears, which is why the
 * case is a function with its own proof.
 *
 * The forms are the noun alone. A phrase puts the number where the language wants it: English
 * always writes it, Arabic writes it for one, for three to ten and for eleven and above, and
 * leaves it out for the dual, because "يومين" already means two days.
 */
export type CountLang = 'en' | 'ar';
export type CountKind = 'day' | 'set' | 'time';
export type CountCase = 'one' | 'two' | 'few' | 'many';

interface Forms {
  /** The noun for one, without the number: "day" / "يوم". */
  one: string;
  /** One written out where Arabic wants the number: "يوم واحد" / "مجموعة واحدة". */
  onePhrase: string;
  /** The dual, which carries its own number: "يومين". */
  two: string;
  /** Three to ten: "أيام". */
  few: string;
  /** Eleven and above, and zero: "يوم". */
  many: string;
}

const FORMS: Record<CountKind, Record<CountLang, Forms>> = {
  day: {
    en: { one: 'day', onePhrase: '1 day', two: '2 days', few: 'days', many: 'days' },
    ar: { one: 'يوم', onePhrase: 'يوم واحد', two: 'يومين', few: 'أيام', many: 'يوم' },
  },
  set: {
    en: { one: 'set', onePhrase: '1 set', two: '2 sets', few: 'sets', many: 'sets' },
    ar: { one: 'مجموعة', onePhrase: 'مجموعة واحدة', two: 'مجموعتين', few: 'مجموعات', many: 'مجموعة' },
  },
  time: {
    en: { one: 'time', onePhrase: '1 time', two: '2 times', few: 'times', many: 'times' },
    ar: { one: 'مرة', onePhrase: 'مرة واحدة', two: 'مرتين', few: 'مرات', many: 'مرة' },
  },
};

/** Which case a number takes in this language. */
export function countCase(lang: CountLang, count: number): CountCase {
  const n = Math.abs(Math.trunc(Number.isFinite(count) ? count : 0));
  if (lang === 'en') return n === 1 ? 'one' : 'many';
  if (n === 1) return 'one';
  if (n === 2) return 'two';
  if (n >= 3 && n <= 10) return 'few';
  return 'many';
}

/** The noun alone, for a label under a number that is already on screen. */
export function nounForCount(lang: CountLang, kind: CountKind, count: number): string {
  const forms = FORMS[kind][lang];
  const which = countCase(lang, count);
  if (which === 'one') return forms.one;
  if (which === 'two') return forms.two;
  if (which === 'few') return forms.few;
  return forms.many;
}

/** The noun with its number, written the way the language writes it. */
export function phraseForCount(lang: CountLang, kind: CountKind, count: number): string {
  const forms = FORMS[kind][lang];
  const which = countCase(lang, count);
  const n = Math.abs(Math.trunc(Number.isFinite(count) ? count : 0));
  if (lang === 'en') return `${count} ${n === 1 ? forms.one : forms.many}`;
  if (which === 'one') return forms.onePhrase;
  if (which === 'two') return forms.two;
  if (which === 'few') return `${n} ${forms.few}`;
  return `${n} ${forms.many}`;
}
