/**
 * Builds the lookup index over the reviewed catalogue and matches plan exercises
 * to it.
 *
 * Matching reuses `normalizeExerciseMatchKey` from the sheet parser, so the
 * catalogue resolves "Barbell Bench Press", "barbell bench-press" and
 * "1. Barbell Bench Press" the same way the rest of the app matches a sheet to a
 * plan. A name that is not in the index comes back `unmapped`: there is no
 * substring, fuzzy or keyword fallback, because a guessed muscle is worse than a
 * blank spot on the map.
 */
import { normalizeExerciseMatchKey } from '../sheetParser.js';
import {
  ANGLE_IDS, MUSCLE_IDS, PATTERN_IDS, REGION_BY_ID,
} from './taxonomy.js';
import type {
  CatalogExercise, CatalogIndex, CatalogIssue, CatalogMatch, ReviewStatus,
} from './types.js';

/**
 * Reviewed spellings the catalogue's own names do not carry, expanded on both sides of a
 * match. A plan sheet and an older log write "DB Bench Press" where the catalogue says
 * "Dumbbell Bench Press", and the same movement must land on the same entry. This only
 * joins two spellings of the same words: it never infers a muscle, and a name that is
 * still unknown stays unmapped and reported.
 */
const TOKEN_EXPANSIONS: Record<string, string> = {
  db: 'dumbbell',
  dbs: 'dumbbell',
  bb: 'barbell',
  rdl: 'romanian deadlift',
  ohp: 'overhead press',
};

export const nameKey = (name?: string): string => {
  const base = normalizeExerciseMatchKey(name, true);
  if (!base) return base;
  return base
    .split(' ')
    .map((token) => TOKEN_EXPANSIONS[token] || token)
    .join(' ');
};

const isKnownMuscle = (value: string) => (MUSCLE_IDS as readonly string[]).includes(value);
const isKnownRegion = (value: string) => Boolean(REGION_BY_ID[value as keyof typeof REGION_BY_ID]);
const isKnownAngle = (value: string) => (ANGLE_IDS as readonly string[]).includes(value);
const isKnownPattern = (value: string) => (PATTERN_IDS as readonly string[]).includes(value);

/**
 * Validate one entry. Everything this rejects would put a wrong colour on a body,
 * so the caller is expected to treat any issue as "do not ship this entry".
 */
export function validateEntry(entry: CatalogExercise): CatalogIssue[] {
  const issues: CatalogIssue[] = [];
  const push = (code: CatalogIssue['code'], value?: string) =>
    issues.push({ code, entryId: entry.id, value });

  if (!entry.id?.trim()) push('duplicate-id', entry.id);
  if (!entry.name?.en?.trim() || !entry.name?.ar?.trim()) push('missing-name');

  const targets = [entry.primary, ...(entry.secondary || [])];
  for (const target of targets) {
    if (!target) continue;
    if (!isKnownMuscle(target.muscle)) push('unknown-muscle', target.muscle);
    if (!isKnownRegion(target.region)) {
      push('unknown-region', target.region);
    } else if (REGION_BY_ID[target.region].muscle !== target.muscle) {
      push('region-muscle-mismatch', `${target.muscle}/${target.region}`);
    }
  }
  if (!isKnownAngle(entry.angle)) push('unknown-angle', entry.angle);
  if (!isKnownPattern(entry.pattern)) push('unknown-pattern', entry.pattern);
  return issues;
}

const orderEntries = (a: CatalogExercise, b: CatalogExercise) =>
  a.sortOrder - b.sortOrder || a.id.localeCompare(b.id);

/**
 * Build the index once and pass it around. Duplicate names across two entries are
 * reported, not resolved silently: the second one wins nothing, and the admin has
 * to decide which mapping is right.
 */
export function buildCatalog(entries: CatalogExercise[]): CatalogIndex {
  const issues: CatalogIssue[] = [];
  const byId = new Map<string, CatalogExercise>();
  const byNameKey = new Map<string, CatalogExercise>();
  const seenNames = new Map<string, string>();

  const sorted = [...entries].sort(orderEntries);

  for (const entry of sorted) {
    if (byId.has(entry.id)) {
      issues.push({ code: 'duplicate-id', entryId: entry.id, value: entry.id });
      continue;
    }
    byId.set(entry.id, entry);
    issues.push(...validateEntry(entry));

    const keys: { key: string; via: 'name' | 'alias' }[] = [{ key: nameKey(entry.name.en), via: 'name' }];
    for (const alias of entry.aliases || []) keys.push({ key: nameKey(alias), via: 'alias' });
    // The Arabic name is a real name too, so a sheet written in Arabic resolves.
    keys.push({ key: nameKey(entry.name.ar), via: 'name' });

    for (const { key } of keys) {
      if (!key) continue;
      const owner = seenNames.get(key);
      if (owner && owner !== entry.id) {
        issues.push({ code: 'duplicate-name', entryId: entry.id, value: key });
        continue;
      }
      seenNames.set(key, entry.id);
      if (!byNameKey.has(key)) byNameKey.set(key, entry);
    }
  }

  const all = [...byId.values()].sort(orderEntries);
  return {
    entries: all,
    reviewed: all.filter((e) => e.review.status === 'reviewed'),
    byId,
    byNameKey,
    issues,
  };
}

/**
 * Resolve one plan exercise name against the index. A retired entry still matches
 * (its history has to stay attributable) but reports the retired entry, so a caller
 * can choose to hide it from the reference while keeping the map consistent.
 */
export function matchExercise(index: CatalogIndex, name?: string): CatalogMatch {
  const key = nameKey(name);
  if (!key) return { status: 'unmapped', name: name || '', nameKey: key };
  const entry = index.byNameKey.get(key);
  if (!entry) return { status: 'unmapped', name: name || '', nameKey: key };
  const via = nameKey(entry.name.en) === key || nameKey(entry.name.ar) === key ? 'name' : 'alias';
  return { status: 'matched', entry, via };
}

/** Reviewed entries for one muscle, in deterministic display order. */
export function reviewedForMuscle(index: CatalogIndex, muscle: string): CatalogExercise[] {
  return index.reviewed
    .filter((e) => e.primary.muscle === muscle || e.secondary.some((s) => s.muscle === muscle))
    .sort(orderEntries);
}

/**
 * Sign an entry off (or send it back to draft). Admin-only in the UI; the review
 * stamp is the only thing that lets an entry colour a body, so this is the one
 * write path the map depends on.
 */
export function reviewEntry(
  entry: CatalogExercise,
  review: { status: ReviewStatus; reviewedBy: string; reviewedAt: string; source?: string; note?: string },
): CatalogExercise {
  return { ...entry, review: { ...review } };
}
