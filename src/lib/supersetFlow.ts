/**
 * Following a superset while it is being performed.
 *
 * A superset is two or more exercises performed back to back. The plan already marks them
 * (`isSuperset` plus an optional group label); what was missing is knowing where the member
 * is inside the group: which partner comes next, which round they are in, and how long the
 * rest is when the round is not finished.
 *
 * Two rules are written down here rather than being left to each screen:
 *
 * 1. What counts as one group. Exercises that share a group label are one group. Exercises
 *    marked as a superset without a label belong together only when they sit on the same
 *    plan day, in plan order, because that is the only thing that says they were meant to
 *    be performed together. Two unlabeled supersets on different days are not one group.
 *
 * 2. The rest between partners. Inside a round the member is going straight from one
 *    exercise to the next, so the shorter of the two rests is the honest one: using the
 *    longer would have them standing still, and using the shorter alone would overrule the
 *    exercise that asked for less. After the last set of a round the exercise's own rest
 *    applies, because the round is finished.
 *
 * Nothing here reads React, Firebase or the DOM.
 */
import type { WorkoutPlan, WorkoutExercise } from '../types.js';

export interface SupersetPartner {
  exerciseId: string;
  name: string;
  /** The set this partner is on right now, 1-based. */
  setNumber: number;
  targetSets: number;
}

export interface SupersetPosition {
  /** The label the plan gave the group, or 'SS' when it has none. */
  group: string;
  /** Which round the member is in, 1-based. */
  round: number;
  /** How many rounds the group runs for, from the partner with the fewest target sets. */
  rounds: number;
  /** How many exercises are in the group. */
  partners: number;
  /** The partner to go to next, or null when the round (and the group) is finished. */
  next: { exerciseId: string; name: string; setNumber: number } | null;
  /** True when every partner has done every round. */
  finished: boolean;
}

const groupKeyOf = (ex: WorkoutExercise): string =>
  (ex.supersetGroup || '').trim().toLowerCase();

const dayKeyOf = (ex: WorkoutExercise): string => (ex.day || '').trim().toLowerCase();

/**
 * The exercises performed together with this one, in plan order. The exercise itself is
 * included, so a group of one is reported as a group of one rather than as an error.
 *
 * A label names a group only inside one day. A sheet that repeats the same label on three
 * days ("SUPERSET (SUPERSET)" on every superset row, which is how his sheet is written) is
 * three supersets, not one of six: the member performs a superset inside a single session, so
 * the day is part of the group's identity. Before this, a repeated label pulled every day's
 * partners into one group, the round advanced on the slowest of them, and a group that was
 * finished on its own day never reported as finished.
 */
export function supersetGroup(plan: WorkoutPlan, exerciseId: string): WorkoutExercise[] {
  const all = (plan.exercises || []).filter((ex) => ex.isSuperset);
  const self = all.find((ex) => ex.id === exerciseId);
  if (!self) return [];
  const day = dayKeyOf(self);
  const key = groupKeyOf(self);
  if (key) {
    const labelled = all.filter((ex) => groupKeyOf(ex) === key);
    const days = new Set(labelled.map(dayKeyOf));
    return days.size > 1 ? labelled.filter((ex) => dayKeyOf(ex) === day) : labelled;
  }
  // Unlabeled: only the ones on the same day, in plan order.
  return all.filter((ex) => !groupKeyOf(ex) && dayKeyOf(ex) === day);
}

/** How many sets the plan asks for, or 1 when the sheet gave nothing usable. */
export const targetSetsOf = (ex: WorkoutExercise): number => {
  const parsed = parseInt(String(ex.sets ?? '').trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
};

/**
 * Where the member is in the group.
 *
 * `loggedSets` is how many sets each partner holds values for. The round in progress is one
 * past the smallest count, because a round is not done until every partner has done it.
 */
export function supersetPosition(
  plan: WorkoutPlan,
  exerciseId: string,
  loggedSets: Record<string, number>,
): SupersetPosition | null {
  const group = supersetGroup(plan, exerciseId);
  if (group.length < 2) return null;

  const counts = group.map((ex) => ({
    ex,
    logged: Math.max(0, Math.min(loggedSets[ex.id] || 0, targetSetsOf(ex))),
    target: targetSetsOf(ex),
  }));
  const rounds = Math.max(1, Math.min(...counts.map((row) => row.target)));
  const done = Math.min(...counts.map((row) => row.logged));
  const finished = done >= rounds;
  const round = Math.min(rounds, done + 1);

  const selfIndex = group.findIndex((ex) => ex.id === exerciseId);
  const nextIndex = selfIndex >= 0 ? (selfIndex + 1) % group.length : -1;
  const nextRow = nextIndex >= 0 ? counts[nextIndex] : null;

  // The next partner at this round, or the first partner of the next round when this
  // exercise is the last of the round.
  const next = finished || !nextRow
    ? null
    : {
      exerciseId: nextRow.ex.id,
      name: nextRow.ex.name || '',
      setNumber: Math.min(rounds, Math.max(1, nextIndex === 0 ? round + 1 : round)),
    };

  return {
    group: (group.find((ex) => ex.id === exerciseId)?.supersetGroup || '').trim() || 'SS',
    round,
    rounds,
    partners: group.length,
    next: next && next.setNumber <= rounds ? next : null,
    finished,
  };
}

export interface PartnerRest {
  seconds: number;
  /** Why that number: the exercise's own rest, the shorter of the two, or the fallback. */
  basis: 'own' | 'shorter' | 'fallback';
}

/**
 * The rest to run when the member is moving between partners inside a round.
 *
 * `fallback` is the member's Profile default, used only when neither exercise sets a rest.
 * A zero or missing rest never means "no rest": it means the app has no number of its own,
 * so the fallback is the honest answer.
 */
export function restBetweenPartners(
  ownRest: number | undefined,
  partnerRest: number | undefined,
  fallback: number,
): PartnerRest {
  const own = ownRest && ownRest > 0 ? ownRest : null;
  const partner = partnerRest && partnerRest > 0 ? partnerRest : null;
  if (own && partner) return { seconds: Math.min(own, partner), basis: 'shorter' };
  if (own) return { seconds: own, basis: 'own' };
  if (partner) return { seconds: partner, basis: 'own' };
  return { seconds: fallback, basis: 'fallback' };
}

/** The rest after the last set of a round: the exercise's own, or the fallback. */
export function restAfterRound(ownRest: number | undefined, fallback: number): PartnerRest {
  return ownRest && ownRest > 0
    ? { seconds: ownRest, basis: 'own' }
    : { seconds: fallback, basis: 'fallback' };
}
