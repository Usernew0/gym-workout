/**
 * Which exercise in the member's own plan a typed name means.
 *
 * The sheet is Latin («Incline Press 45°»), the member types Arabic («بنش»). One word
 * can point at more than one exercise in the same plan, and a set logged against the
 * wrong exercise is a wrong record, so this answers with a status instead of a pick:
 * exactly one match writes, several get a numbered shortlist, none gets the menu.
 *
 * Pure: the plan is passed in.
 */
import type { FirestoreWorkoutPlanRecord } from './telegramBotEngine.js';
import { normalizeIntentText } from './telegramIntents.js';
import { expandExerciseTerms } from './telegramExerciseTerms.js';

export interface ExerciseCandidate {
  id: string;
  name: string;
  day?: string;
}

export interface ExerciseMatchResult {
  status: 'one' | 'many' | 'none';
  matches: ExerciseCandidate[];
}

/** Words that carry no exercise identity, in either language. */
const FILLER = new Set([
  'ال', 'في', 'على', 'من', 'تمرين', 'التمرين', 'بتمرين', 'the', 'a', 'an', 'of', 'تمرينه',
]);

function tokens(text: string): string[] {
  return normalizeIntentText(text)
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t && !FILLER.has(t));
}

export function matchPlanExercise(plan: FirestoreWorkoutPlanRecord, query: string): ExerciseMatchResult {
  const exercises = (plan.exercises || [])
    .map((ex, index) => ({
      id: String(ex.id || `ex${index + 1}`),
      name: String(ex.name || ''),
      day: ex.day,
    }))
    .filter((ex) => ex.name);

  const q = normalizeIntentText(query);
  if (!q) return { status: 'none', matches: [] };

  const exact = exercises.filter((ex) => normalizeIntentText(ex.name) === q);
  if (exact.length === 1) return { status: 'one', matches: exact };

  // His words, then the English words those words mean on a sheet.
  const qTokens = Array.from(new Set([...tokens(query), ...expandExerciseTerms(query)]));
  const scored = exercises
    .map((ex) => {
      const name = normalizeIntentText(ex.name);
      const nameTokens = tokens(ex.name);
      if (name.includes(q)) return { ex, score: 3 };
      if (!qTokens.length) return { ex, score: 0 };
      const hits = qTokens.filter((t) => nameTokens.some((n) => n.includes(t) || t.includes(n))).length;
      return { ex, score: hits === qTokens.length ? 2 : hits > 0 ? 1 : 0 };
    })
    .filter((row) => row.score > 0);

  if (!scored.length) return { status: 'none', matches: [] };
  const best = Math.max(...scored.map((r) => r.score));
  const top = scored.filter((r) => r.score === best).map((r) => r.ex);
  return top.length === 1 ? { status: 'one', matches: top } : { status: 'many', matches: top };
}

/** The numbered list the bot sends when a name is ambiguous, taken from his own plan. */
export function formatShortlist(matches: ExerciseCandidate[], lang: 'ar' | 'en' = 'ar'): string {
  const head =
    lang === 'ar'
      ? 'الاسم ده ينفع لأكتر من تمرين. اختار رقم:'
      : 'That name fits more than one exercise. Reply with the number:';
  const lines = matches.map((m, i) => `${i + 1}. <b>${m.name}</b>${m.day ? ` — ${m.day}` : ''}`);
  return `${head}\n\n${lines.join('\n')}`;
}
