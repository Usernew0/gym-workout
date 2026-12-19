// @ts-nocheck
/* Preview stub: the mapping panel reads his real plan from a fixture instead of Firestore.
 * The pure half of the queue (ranking, suggestions, preview) is the shipped code, not a copy.
 *
 * The aliases are built here the way his own decisions were made: each of his 33 names points
 * at the closest catalogue entry, so the known list renders with 33 real rows. Writes throw:
 * a screenshot must never be able to save a decision. */
import planFixture from '../../mapping-preview/plan.json';
import { buildCatalog, matchExercise, nameKey } from '../../../src/lib/exerciseCatalog/catalog';
import { SEED_CATALOG } from '../../../src/lib/exerciseCatalog/catalog.seed';
import { closestEntries } from '../../../src/lib/exerciseCatalog/aliases';
import { displayNameFor } from '../../../src/lib/exerciseCatalog/aliasQueue';

const PLAN = planFixture as any;

/** His real exercise names and his real finished-set counts, as a plan the queue can read. */
const buildPlan = () => {
  const exerciseLogs: Record<string, Record<string, any>> = { w1: {} };
  for (const exercise of PLAN.exercises) {
    if (!exercise.loggedSets) continue;
    exerciseLogs.w1[exercise.id] = {
      sets: String(exercise.loggedSets),
      setEntries: Array.from({ length: exercise.loggedSets }, (_, index) => ({
        setNumber: index + 1,
        weight: '40',
        unit: 'kg',
        reps: '10',
      })),
    };
  }
  return {
    id: 'plan_1795286041418_23dn9r',
    title: PLAN.title,
    ownerUsername: PLAN.owner,
    defaultWeightUnit: PLAN.defaultWeightUnit || 'kg',
    weeks: Number(PLAN.weeks) || 8,
    exercises: PLAN.exercises.map((exercise: any) => ({
      id: exercise.id,
      name: exercise.name,
      day: exercise.day,
      sets: exercise.sets,
      reps: exercise.reps,
      catalogueId: '',
    })),
    exerciseLogs,
    progress: { w1: [] },
    createdAt: '2026-11-21T18:34:01.417Z',
    updatedAt: '2026-12-10T16:16:55.921Z',
  };
};

const INDEX = buildCatalog(SEED_CATALOG);

/* The links his own screen shows today, name by name. Read off the live panel, so the
 * render is his list and not a guess at it. */
const LIVE_LINKS: Record<string, string> = {
  '1. Cable Crunches': 'ex.cable-crunch',
  '5. Hip Adduction': 'ex.hip-adduction',
  '2. 45\u00b0 Incline Press': 'ex.incline-barbell-bench-press',
  '3. Straight-Arm Lat Pulldown (Cable Pullover)': 'ex.cable-pullover',
  '5A. T-Bar Row (Superset A)': 'ex.t-bar-row',
  '5B. Kelso Shrugs (Superset A)': 'ex.kelso-shrug',
  '1. Full-Depth Back Squat': 'ex.back-squat',
  '4. 60\u00b0 Front Raises': 'ex.front-raise',
  '6. Dumbbell Lateral Raises': 'ex.lateral-raise',
  '1. Dumbbell Flat Press': 'ex.dumbbell-bench-press',
  '2. T-Bar Row': 'ex.t-bar-row',
  '3. Chest Fly': 'ex.cable-fly',
  '4. Lat Pulldown': 'ex.lat-pulldown',
  '1. Unilateral Leg Extension': 'ex.leg-extension',
  '2. Dumbbell Romanian Deadlift': 'ex.dumbbell-romanian-deadlift',
  '3. Reverse Biceps Curl': 'ex.reverse-biceps-curl',
  '4. Triceps Pushdown': 'ex.cable-triceps-pushdown',
  '7A. Preacher Curl (Superset A)': 'ex.preacher-curl',
  '7B. Wrist Flexors (Superset A)': 'ex.wrist-flexion',
  '8. Leg Curl': 'ex.leg-curl',
  '3. Hip Thrust': 'ex.hip-thrust',
  '4. Seated Dumbbell Curl': 'ex.seated-dumbbell-curl',
  '5. Triceps Overhead Extension': 'ex.overhead-triceps-extension',
  '6. Cable Lateral Raises': 'ex.cable-lateral-raise',
  '6B. Reverse Curl (Superset A)': 'ex.reverse-curl',
  '7. Reverse Fly': 'ex.rear-delt-fly',
  '8. Cable Core Rotation': 'ex.cable-woodchopper',
  '7. Leg Extension': 'ex.leg-extension',
  '2. Standing Calf Raises': 'ex.standing-calf-raise',
  '5. 60\u00b0 Smith Machine Chest Press': 'ex.smith-machine-incline-press',
  '6A. Dead Hang (Superset A)': 'ex.dead-hang',
  '6. Calf Raises': 'ex.standing-calf-raise',
  '9. Tibialis Curl': 'ex.tibialis-raise',
};

/**
 * The entry a name points at. The live ids are used when the built-in catalogue carries
 * them; the rest fall back to the closest entry to the name with the sheet's numbering
 * stripped, so every row on the render shows a real exercise and a real muscle.
 */
function resolve(name: string): string {
  const live = LIVE_LINKS[name];
  if (live && INDEX.byId.has(live)) return live;
  const stripped = displayNameFor(name);
  const exact = matchExercise(INDEX, stripped);
  if (exact.status === 'matched') return exact.entry.id;
  return closestEntries(INDEX, stripped, 1)[0]?.entry.id || 'ex.cable-crunch';
}

const DECISIONS = PLAN.exercises.map((exercise: any, position: number) => ({
  nameKey: nameKey(exercise.name),
  name: exercise.name,
  catalogueId: resolve(exercise.name),
  source: 'link',
  decidedBy: 'ebrahim',
  decidedAt: new Date(Date.UTC(2026, 11, 19, 17, 40 - position)).toISOString(),
}));

export const EXERCISE_CATALOGUE_COLLECTION = 'exerciseCatalogue';
export const loadAllPlans = async () => [buildPlan()];
export const loadAliases = async () => DECISIONS;
export const loadCreatedEntries = async () => [];
export const commitDecision = async () => {
  throw new Error('the preview does not write');
};
export const deleteDecision = async () => {
  throw new Error('the preview does not write');
};
