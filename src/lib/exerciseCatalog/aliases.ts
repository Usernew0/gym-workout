/**
 * The admin's decisions about exercise names, and what they change.
 *
 * A plan written by a person, a coach or a sheet names exercises in its own words: "5A. T-Bar Row
 * (Superset A)", "45° Incline Press", "Cable Crunches". The catalogue knows a fixed set of names,
 * and until now a name it did not know simply resolved to nothing, so the member's own history sat
 * behind a line that said the exercise was not in the catalogue.
 *
 * A decision is one record per name: the name's normalised key, and the catalogue entry it belongs
 * to. Two things follow from it, and both are here rather than in a screen:
 *
 *  - the key joins the index, so every future plan with that name resolves without asking again;
 *  - every plan exercise already carrying that name is relinked in one pass, so the history that
 *    is already logged joins the entry immediately.
 *
 * Relinking only writes `catalogueId` on the exercise. The logged sets, the completion ticks and
 * the notes are not read for writing and are never rewritten: the member's history is the one thing
 * a taxonomy decision must not be able to damage.
 */
import { nameKey } from './catalog.js';
import type { CatalogExercise, CatalogIndex } from './types.js';
import type { SetLogEntry, WorkoutPlan } from '../../types.js';

export const EXERCISE_ALIAS_COLLECTION = 'exerciseAliases';

/** How the entry came to exist: an existing one was chosen, or a new one was made for the name. */
export type AliasSource = 'link' | 'create';

export interface ExerciseAlias {
  /** The normalised name key this record answers for. The document id. */
  nameKey: string;
  /** The name as it first appeared in a plan, kept for the admin screen. */
  name: string;
  /** The catalogue entry the name now belongs to. */
  catalogueId: string;
  source: AliasSource;
  decidedBy: string;
  decidedAt: string;
}

/** A decision record for one name. Throws rather than storing a decision that cannot resolve. */
export function toAlias(
  name: string,
  catalogueId: string,
  options: { decidedBy: string; source?: AliasSource; decidedAt?: string }
): ExerciseAlias {
  const key = nameKey(name);
  if (!key) throw new Error('An alias needs a name that normalises to something.');
  const id = String(catalogueId || '').trim();
  if (!id) throw new Error('An alias needs a catalogue entry to point at.');
  return {
    nameKey: key,
    name: String(name || '').trim(),
    catalogueId: id,
    source: options.source || 'link',
    decidedBy: String(options.decidedBy || '').trim(),
    decidedAt: options.decidedAt || new Date().toISOString(),
  };
}

/**
 * The index with the decided names added.
 *
 * An entry's own name and aliases win: a decision can never take a key that already resolves to
 * something else, because that would silently move every plan using the catalogue's own name.
 */
export function withAliases(index: CatalogIndex, aliases: ExerciseAlias[]): CatalogIndex {
  const byNameKey = new Map(index.byNameKey);
  for (const alias of aliases) {
    if (!alias?.nameKey || !alias.catalogueId) continue;
    if (byNameKey.has(alias.nameKey)) continue;
    const entry = index.byId.get(alias.catalogueId);
    if (!entry) continue;
    byNameKey.set(alias.nameKey, entry);
  }
  return { ...index, byNameKey };
}

/** One plan exercise a decision relinks, with what sits on it. */
export interface RelinkChange {
  planId: string;
  planTitle: string;
  exerciseId: string;
  exerciseName: string;
  /** What the exercise pointed at before, empty when it pointed at nothing. */
  from: string;
  to: string;
  /** Finished sets on this exercise across every week: the history that joins the entry. */
  loggedSets: number;
}

export interface RelinkResult {
  /** The plans to write back. A plan with no change is the same object it came in as. */
  plans: WorkoutPlan[];
  changes: RelinkChange[];
  /** What the preview shows before anything is written. */
  totals: { planExercises: number; loggedSets: number; plans: number };
}

/** Sets that carry both a weight and a rep count: the work the member actually did. */
const finishedSets = (entries: SetLogEntry[] | null | undefined): number =>
  (entries || []).filter((row) => (row?.weight || '').trim() !== '' && (row?.reps || '').trim() !== '').length;

/** How many finished sets one exercise has across every week of a plan. */
function loggedSetsFor(plan: WorkoutPlan, exerciseId: string): number {
  const logs = (plan.exerciseLogs || {}) as Record<string, Record<string, { setEntries?: SetLogEntry[] }>>;
  let total = 0;
  for (const week of Object.keys(logs)) total += finishedSets(logs[week]?.[exerciseId]?.setEntries);
  return total;
}

/**
 * Relink every plan exercise whose name a decision covers.
 *
 * Only `catalogueId` on the exercise changes. Everything else in the plan is carried over
 * untouched, and a plan with nothing to change is returned as the same object, so a caller can
 * skip writing it. Running it twice changes nothing the second time.
 */
export function relinkPlans(plans: WorkoutPlan[], aliases: ExerciseAlias[]): RelinkResult {
  const targets = new Map<string, ExerciseAlias>();
  for (const alias of aliases) {
    if (alias?.nameKey && alias.catalogueId) targets.set(alias.nameKey, alias);
  }
  const changes: RelinkChange[] = [];
  const out: WorkoutPlan[] = [];

  for (const plan of plans) {
    if (!plan || !Array.isArray(plan.exercises)) {
      out.push(plan);
      continue;
    }
    let touched = false;
    const exercises = plan.exercises.map((exercise) => {
      const target = targets.get(nameKey(exercise?.name));
      if (!target) return exercise;
      const from = String(exercise.catalogueId || '');
      if (from === target.catalogueId) return exercise;
      touched = true;
      changes.push({
        planId: plan.id,
        planTitle: plan.title || '',
        exerciseId: exercise.id,
        exerciseName: exercise.name || '',
        from,
        to: target.catalogueId,
        loggedSets: loggedSetsFor(plan, exercise.id),
      });
      return { ...exercise, catalogueId: target.catalogueId };
    });
    out.push(touched ? { ...plan, exercises } : plan);
  }

  const totals = {
    planExercises: changes.length,
    loggedSets: changes.reduce((sum, change) => sum + change.loggedSets, 0),
    plans: new Set(changes.map((change) => change.planId)).size,
  };
  return { plans: out, changes, totals };
}

/** The closest catalogue entry to a name, so the admin mostly confirms rather than searches. */
export function closestEntries(
  index: CatalogIndex,
  name: string,
  limit = 3
): Array<{ entry: CatalogExercise; score: number }> {
  const tokens = (value: string) => new Set(nameKey(value).split(' ').filter((token) => token.length > 2));
  const wanted = tokens(name);
  if (wanted.size === 0) return [];
  const scored = index.entries.map((entry) => {
    const theirs = tokens(entry.name.en);
    let shared = 0;
    wanted.forEach((token) => { if (theirs.has(token)) shared += 1; });
    const score = shared / Math.max(1, Math.min(wanted.size, theirs.size));
    return { entry, score: Math.round(score * 100) / 100 };
  });
  return scored
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id))
    .slice(0, limit);
}
