// @ts-nocheck
/* Preview stub: the mapping panel reads his real plan from a fixture instead of Firestore.
 * The pure half of the queue (ranking, suggestions, preview) is the shipped code, not a copy. */
import planFixture from '../../mapping-preview/plan.json';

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
    })),
    exerciseLogs,
    progress: { w1: [] },
    createdAt: '2026-11-21T18:34:01.417Z',
    updatedAt: '2026-12-10T16:16:55.921Z',
  };
};

export const EXERCISE_CATALOGUE_COLLECTION = 'exerciseCatalogue';
export const loadAllPlans = async () => [buildPlan()];
export const loadAliases = async () => [];
export const loadCreatedEntries = async () => [];
export const commitDecision = async () => {
  throw new Error('the preview does not write');
};
