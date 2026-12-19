/**
 * The words members actually type, and the English words their sheet uses.
 *
 * His plan is a Latin sheet («Incline Press 45°»); he types «بنش». Matching the two
 * needs a small dictionary, not fuzzy guessing: each Arabic term expands into the
 * English words that carry the same movement, and the match then happens against his
 * own exercise names. A term that expands to nothing is not a match — the bot answers
 * with the shortlist instead.
 */
import { normalizeIntentText } from './telegramIntents.js';

/** Egyptian gym vocabulary, as typed, mapped to the words a sheet uses. */
const TERMS: Record<string, string[]> = {
  'بنش': ['press', 'bench', 'chest'],
  'بريس': ['press'],
  'ضغط': ['press', 'push'],
  'دمبل': ['dumbbell'],
  'بار': ['barbell'],
  'كابل': ['cable'],
  'ماكينه': ['machine'],
  'جهاز': ['machine'],
  'سكوات': ['squat'],
  'ديدليفت': ['deadlift'],
  'رفعه ميته': ['deadlift'],
  'سحب': ['pulldown', 'row', 'pull'],
  'عقله': ['pullup', 'chin'],
  'تجديف': ['row'],
  'كتف': ['shoulder', 'lateral', 'raise'],
  'رفرفه': ['lateral', 'raise', 'fly'],
  'باي': ['curl', 'biceps'],
  'تراي': ['triceps', 'extension'],
  'سكيب': ['skull', 'extension'],
  'كرنش': ['crunch'],
  'بطن': ['crunch', 'abs', 'leg raise'],
  'سمانه': ['calf', 'calves'],
  'بطة': ['calf', 'calves'],
  'فخذ': ['leg', 'quad', 'squat'],
  'رجل': ['leg'],
  'همسترنغ': ['hamstring', 'leg curl'],
  'ظهر': ['back', 'row', 'pulldown'],
  'صدر': ['chest', 'press', 'fly'],
  'مائل': ['incline'],
  'مسطح': ['flat'],
  'عالي': ['high', 'pulldown'],
  'منخفض': ['low'],
  'امامي': ['front'],
  'خلفي': ['rear', 'back'],
  'جانبي': ['lateral'],
  'وتر': ['hamstring'],
  'كارديو': ['cardio'],
  'مشي': ['walk', 'treadmill'],
  'جري': ['run', 'treadmill'],
};

/** English words for the Arabic terms in a phrase, in the order they appear. */
export function expandExerciseTerms(query: string): string[] {
  const normalized = normalizeIntentText(query);
  const words = normalized.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (const word of words) {
    const terms = TERMS[word];
    if (terms) out.push(...terms);
  }
  return Array.from(new Set(out));
}
