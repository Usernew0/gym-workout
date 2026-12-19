/**
 * The three answers the app had no bot reply for yet: latest weight, the last time he
 * did one exercise, and the month. Every number comes from the member's own documents;
 * nothing here estimates, rounds up or fills a gap with a guess.
 */
import type { FirestoreUserRecord, FirestoreWorkoutPlanRecord } from './telegramBotEngine.js';
import { escapeHtml } from './telegramBotEngine.js';
import type { ExerciseCandidate } from './telegramExerciseMatch.js';

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10));

/** The newest body-weight entry, and how it moved against the one before it. */
export function buildLatestWeightReply(account: FirestoreUserRecord | null, lang: 'ar' | 'en' = 'ar'): string {
  const history = (account?.bodyWeightHistory || [])
    .filter((e) => typeof e.weight === 'number' && Number.isFinite(e.weight))
    .slice()
    .sort((a, b) => String(a.date || a.updatedAt || '').localeCompare(String(b.date || b.updatedAt || '')));
  if (!history.length) {
    return lang === 'ar'
      ? 'مفيش وزن مسجل على حسابك لسه.\n\nسجله: <code>وزن 80.5</code>'
      : 'No weight logged on your account yet.\n\nLog it: <code>weight 80.5</code>';
  }
  const last = history[history.length - 1];
  const prev = history.length > 1 ? history[history.length - 2] : null;
  const unit = last.unit || 'kg';
  const delta = prev ? last.weight! - prev.weight! : null;
  const deltaLine =
    delta === null
      ? ''
      : `\n${delta === 0 ? (lang === 'ar' ? 'زي اللي قبله' : 'same as before') : `${delta > 0 ? '+' : ''}${fmt(delta)} ${unit}`}`;
  return lang === 'ar'
    ? `⚖️ <b>آخر وزن</b>\n\n<b>${fmt(last.weight!)} ${unit}</b> — ${escapeHtml(last.date || '')}${deltaLine}`
    : `⚖️ <b>Latest weight</b>\n\n<b>${fmt(last.weight!)} ${unit}</b> — ${escapeHtml(last.date || '')}${deltaLine}`;
}

export interface LastSetEntry {
  setNumber: number;
  weight?: string;
  reps?: string;
  rpe?: string;
}

export interface LastExerciseLog {
  weekKey: string;
  updatedAt?: string;
  sets: LastSetEntry[];
}

/** The newest logged sets for one exercise, across every week of every plan he owns. */
export function findLastExerciseLog(
  plans: FirestoreWorkoutPlanRecord[],
  exercise: ExerciseCandidate
): LastExerciseLog | null {
  let best: LastExerciseLog | null = null;
  for (const plan of plans) {
    const logs = plan.exerciseLogs || {};
    for (const [weekKey, byExercise] of Object.entries(logs)) {
      const entry: any = byExercise?.[exercise.id];
      if (!entry) continue;
      const sets: LastSetEntry[] = Array.isArray(entry.setEntries)
        ? entry.setEntries.map((s: any, i: number) => ({
            setNumber: Number(s?.setNumber ?? i + 1),
            weight: s?.weight,
            reps: s?.reps,
            rpe: s?.rpe,
          }))
        : [];
      if (!sets.length) continue;
      const candidate: LastExerciseLog = { weekKey, updatedAt: entry.updatedAt, sets };
      if (!best) best = candidate;
      else {
        const a = String(candidate.updatedAt || '');
        const b = String(best.updatedAt || '');
        if (a > b) best = candidate;
      }
    }
  }
  return best;
}

export function buildLastExerciseReply(
  exercise: ExerciseCandidate,
  log: LastExerciseLog | null,
  lang: 'ar' | 'en' = 'ar'
): string {
  if (!log) {
    return lang === 'ar'
      ? `مفيش مجموعات مسجلة على <b>${escapeHtml(exercise.name)}</b> لسه.`
      : `No sets logged for <b>${escapeHtml(exercise.name)}</b> yet.`;
  }
  const lines = log.sets
    .slice()
    .sort((a, b) => a.setNumber - b.setNumber)
    .map((s) => {
      const bits = [s.weight ? `${escapeHtml(s.weight)}` : '—', s.reps ? `× ${escapeHtml(s.reps)}` : ''];
      const rpe = s.rpe ? ` · RPE ${escapeHtml(s.rpe)}` : '';
      return `• ${bits.join(' ')}${rpe}`;
    });
  const when = log.updatedAt ? new Date(log.updatedAt) : null;
  const whenText = when && Number.isFinite(when.getTime()) ? when.toISOString().slice(0, 10) : '';
  return lang === 'ar'
    ? `🏋️ <b>${escapeHtml(exercise.name)}</b> — آخر مرة${whenText ? ` (${whenText})` : ''}\n\n${lines.join('\n')}`
    : `🏋️ <b>${escapeHtml(exercise.name)}</b> — last time${whenText ? ` (${whenText})` : ''}\n\n${lines.join('\n')}`;
}

export interface MonthSummary {
  sets: number;
  volumeKg: number;
  days: number;
  exercises: number;
}

/** Sets, volume and distinct training days over the last 30 days, from the logged entries. */
export function computeMonthSummary(plans: FirestoreWorkoutPlanRecord[], now: Date = new Date()): MonthSummary {
  const cutoff = now.getTime() - 30 * 86_400_000;
  const days = new Set<string>();
  const exercises = new Set<string>();
  let sets = 0;
  let volumeKg = 0;
  for (const plan of plans) {
    for (const byExercise of Object.values(plan.exerciseLogs || {})) {
      for (const [exerciseId, entry] of Object.entries(byExercise || {})) {
        const e: any = entry;
        if (!e || !Array.isArray(e.setEntries) || !e.setEntries.length) continue;
        const stamp = Date.parse(String(e.updatedAt || ''));
        if (!Number.isFinite(stamp) || stamp < cutoff) continue;
        days.add(new Date(stamp).toISOString().slice(0, 10));
        exercises.add(exerciseId);
        for (const s of e.setEntries) {
          const reps = Number(String(s?.reps ?? '').replace(',', '.'));
          const weight = Number(String(s?.weight ?? '').replace(',', '.'));
          if (!Number.isFinite(reps) || reps <= 0) continue;
          sets += 1;
          if (Number.isFinite(weight) && weight > 0) volumeKg += weight * reps;
        }
      }
    }
  }
  return { sets, volumeKg, days: days.size, exercises: exercises.size };
}

export function buildMonthReply(summary: MonthSummary, lang: 'ar' | 'en' = 'ar'): string {
  if (!summary.sets) {
    return lang === 'ar'
      ? 'مفيش مجموعات مسجلة في آخر ٣٠ يوم.'
      : 'No sets logged in the last 30 days.';
  }
  return lang === 'ar'
    ? `📅 <b>ملخص آخر ٣٠ يوم</b>\n\n` +
        `• المجموعات: <b>${summary.sets}</b>\n` +
        `• الحجم الكلي: <b>${fmt(summary.volumeKg)} كجم</b>\n` +
        `• أيام التمرين: <b>${summary.days}</b>\n` +
        `• تمارين مختلفة: <b>${summary.exercises}</b>`
    : `📅 <b>Last 30 days</b>\n\n` +
        `• Sets: <b>${summary.sets}</b>\n` +
        `• Total volume: <b>${fmt(summary.volumeKg)} kg</b>\n` +
        `• Training days: <b>${summary.days}</b>\n` +
        `• Different exercises: <b>${summary.exercises}</b>`;
}
