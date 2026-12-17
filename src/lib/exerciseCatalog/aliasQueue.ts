/**
 * The mapping queue and the shape of a decision, without Firestore in the way.
 *
 * These are the parts a screen and a proof both need: every exercise name with the numbers behind
 * it, the effect a decision will have before it is committed, and the index the app resolves names
 * through. Kept apart from the store so the harness can render the real queue from a fixture and a
 * proof can check the ranking without a database.
 */
import { buildCatalog, matchExercise, nameKey, validateEntry } from './catalog.js';
import { closestEntries, relinkPlans, withAliases, type ExerciseAlias } from './aliases.js';
import type { CatalogExercise, CatalogIndex } from './types.js';
import type { SetLogEntry, WorkoutPlan } from '../../types.js';

/** One name as the admin sees it, with everything the screen needs to rank it. */
export interface MappingRow {
  nameKey: string;
  /** The name as it appears in the plans, most common spelling first. */
  name: string;
  /** How many distinct members have a plan with this name. */
  users: number;
  /** Finished sets logged on it across every plan and week. */
  loggedSets: number;
  /** How many plan exercises carry it. */
  planExercises: number;
  /** The catalogue entry it resolves to today, empty when it does not. */
  catalogueId: string;
  /** How it resolved: the entry's own name, one of its aliases, or an admin decision. */
  via: 'name' | 'alias' | 'decision' | '';
  /** Closest catalogue entries, best first, so most decisions are a confirmation. */
  suggestions: Array<{ id: string; name: string; score: number }>;
}

export interface MappingQueue {
  needsDecision: MappingRow[];
  mapped: MappingRow[];
  totals: { names: number; unmapped: number; mapped: number; loggedSetsOnUnmapped: number };
}

const finishedSets = (entries: SetLogEntry[] | null | undefined): number =>
  (entries || []).filter((row) => (row?.weight || '').trim() !== '' && (row?.reps || '').trim() !== '').length;

/** How many finished sets one exercise carries across every week of a plan. */
function loggedSetsFor(plan: WorkoutPlan, exerciseId: string): number {
  const logs = (plan.exerciseLogs || {}) as Record<string, Record<string, { setEntries?: SetLogEntry[] }>>;
  let total = 0;
  for (const week of Object.keys(logs)) total += finishedSets(logs[week]?.[exerciseId]?.setEntries);
  return total;
}

/**
 * Every exercise name that appears in any plan, with the numbers behind it.
 *
 * Names are grouped by their normalised key, so "1. Cable Crunches" and "Cable Crunches" are one
 * row: they are the same decision. The row keeps the spelling that appears most often, because that
 * is the one the admin will recognise.
 */
export function buildMappingQueue(
  plans: WorkoutPlan[],
  index: CatalogIndex,
  decided: ExerciseAlias[] = [],
  suggestionLimit = 3
): MappingQueue {
  const decisionKeys = new Set(decided.map((alias) => alias.nameKey));
  const rows = new Map<string, { row: MappingRow; owners: Set<string>; spellings: Map<string, number> }>();

  for (const plan of plans) {
    if (!plan || !Array.isArray(plan.exercises)) continue;
    const owner = String(plan.ownerUsername || '').trim().toLowerCase();
    for (const exercise of plan.exercises) {
      const name = String(exercise?.name || '').trim();
      const key = nameKey(name);
      if (!key) continue;
      const existing = rows.get(key);
      const match = matchExercise(index, name);
      const resolvedId = match.status === 'matched' ? match.entry.id : '';
      const via = match.status === 'matched'
        ? (decisionKeys.has(key) ? 'decision' : match.via)
        : '';
      if (!existing) {
        rows.set(key, {
          row: {
            nameKey: key,
            name,
            users: 0,
            loggedSets: 0,
            planExercises: 0,
            catalogueId: resolvedId,
            via,
            suggestions: match.status === 'matched'
              ? []
              : closestEntries(index, name, suggestionLimit).map((s) => ({
                  id: s.entry.id,
                  name: s.entry.name.en,
                  score: s.score,
                })),
          },
          owners: new Set(),
          spellings: new Map([[name, 1]]),
        });
      }
      const bucket = rows.get(key)!;
      bucket.owners.add(owner || 'unknown');
      bucket.row.planExercises += 1;
      bucket.row.loggedSets += loggedSetsFor(plan, exercise.id);
      bucket.spellings.set(name, (bucket.spellings.get(name) || 0) + 1);
    }
  }

  const all: MappingRow[] = [...rows.values()].map((bucket) => {
    const spelling = [...bucket.spellings.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
    return { ...bucket.row, name: spelling, users: bucket.owners.size };
  });

  const needsDecision = all
    .filter((row) => !row.catalogueId)
    .sort((a, b) => b.loggedSets - a.loggedSets || b.users - a.users || a.name.localeCompare(b.name));
  const mapped = all
    .filter((row) => Boolean(row.catalogueId))
    .sort((a, b) => b.loggedSets - a.loggedSets || a.name.localeCompare(b.name));

  return {
    needsDecision,
    mapped,
    totals: {
      names: all.length,
      unmapped: needsDecision.length,
      mapped: mapped.length,
      loggedSetsOnUnmapped: needsDecision.reduce((sum, row) => sum + row.loggedSets, 0),
    },
  };
}


/**
 * The name a catalogue entry should carry, from the name a plan used.
 *
 * A plan's name is a label for a slot in a sheet: "5A. T-Bar Row (Superset A)", "1. Cable
 * Crunches". The numbering and the superset tag belong to the sheet, not to the exercise, so they
 * are stripped before anything is written into the catalogue. The raw name is still what the alias
 * is keyed on: that is the string the plan actually contains, and it has to keep matching it.
 */
export function displayNameFor(rawName: string): string {
  let name = String(rawName || '')
    .replace(/[\u00A0\u200B-\u200D\uFEFF]/g, ' ')
    .replace(/[‐‑‒–—−]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  // A leading "1." / "5A." / "A1." / "•" is the sheet's numbering.
  name = name.replace(/^(?:\d+\s*[A-Da-d]?\s*[.)\-:]|[A-Da-d]\d\s*[.)\-:]|[•·*])\s+/, '');
  // A leading "[SS1]" / "[Superset]" tag, with or without brackets.
  name = name.replace(/^\[?\s*(?:ss\s*\d*|superset|super\s*set)\s*\]?\s*[:.\-)]?\s*/i, '');
  // A trailing "(Superset A)" / "(SS1)" / "[superset]" group.
  name = name.replace(/\s*[\(\[]\s*(?:ss\s*\d*|superset(?:\s*[a-d])?|super\s*set(?:\s*[a-d])?)\s*[\)\]]\s*$/i, '');
  name = name.replace(/\s+/g, ' ').trim();
  return name || String(rawName || '').trim();
}

/** What a decision will do, before it is committed. */
export function previewDecision(
  plans: WorkoutPlan[],
  aliases: ExerciseAlias[],
  candidate: ExerciseAlias
): { planExercises: number; loggedSets: number; plans: number; members: number } {
  const relink = relinkPlans(plans, [...aliases.filter((a) => a.nameKey !== candidate.nameKey), candidate]);
  const members = new Set<string>();
  for (const change of relink.changes) {
    const plan = plans.find((row) => row.id === change.planId);
    if (plan) members.add(String(plan.ownerUsername || '').toLowerCase());
  }
  return { ...relink.totals, members: members.size };
}

/** The index the app should use: built-in catalogue, plus created entries, plus decisions. */
export function buildMappingIndex(extraEntries: CatalogExercise[], aliases: ExerciseAlias[], base: CatalogIndex): CatalogIndex {
  if (extraEntries.length === 0) return withAliases(base, aliases);
  return withAliases(buildCatalog([...base.entries, ...extraEntries]), aliases);
}

/** A new catalogue entry, made from the admin's decision, ready to write. */
export function entryFromDecision(input: {
  id: string;
  nameEn: string;
  nameAr: string;
  primaryMuscle: string;
  secondaryMuscles?: string[];
  equipment: string;
  decidedBy: string;
  decidedAt?: string;
}): CatalogExercise {
  const decidedAt = input.decidedAt || new Date().toISOString();
  const entry = {
    id: input.id,
    name: { en: input.nameEn.trim(), ar: input.nameAr.trim() },
    aliases: [],
    primary: { muscle: input.primaryMuscle, role: 'primary' },
    secondary: (input.secondaryMuscles || []).filter(Boolean).map((muscle) => ({ muscle, role: 'secondary' })),
    equipment: input.equipment,
    pattern: 'other',
    angle: 'other',
    region: 'full-body',
    review: { status: 'reviewed', reviewedBy: input.decidedBy, reviewedAt: decidedAt, source: 'admin-mapping' },
  } as unknown as CatalogExercise;
  const issues = validateEntry(entry);
  if (issues.length > 0) throw new Error(`The new entry is not valid: ${issues.map((issue) => issue.code).join(', ')}`);
  return entry;
}

