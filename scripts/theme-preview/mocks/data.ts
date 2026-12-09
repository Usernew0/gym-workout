/**
 * Preview-only sample data for the theme screenshots.
 * Nothing here ships: the preview build swaps the service modules for stubs so
 * the member screens can be rendered without a live backend.
 */
import type { AdminSetting, UserAccount, WorkoutPlan } from '../../../src/types';

const today = new Date();
const pad = (n: number) => String(n).padStart(2, '0');
const todayKey = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
const dayKey = (offset: number) => {
  const d = new Date(today.getTime() - offset * 86_400_000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export const previewAccounts: UserAccount[] = [
  {
    id: 'user_instinct',
    username: 'instinct',
    displayName: 'instinct',
    role: 'member',
    gender: 'male',
    weightUnitPreference: 'kg',
    waterIntake: {
      date: todayKey,
      glasses: 4,
      goalGlasses: 11,
      targetLiters: 2.8,
      updatedAt: new Date().toISOString(),
      reminderEnabled: false,
      reminderIntervalMinutes: 60,
    },
    bodyWeightHistory: [
      { date: dayKey(28), weight: 78.4, unit: 'kg' },
      { date: dayKey(21), weight: 77.9, unit: 'kg' },
      { date: dayKey(14), weight: 77.2, unit: 'kg' },
      { date: dayKey(7), weight: 76.8, unit: 'kg' },
      { date: dayKey(1), weight: 76.4, unit: 'kg' },
    ],
  } as UserAccount,
];

export const previewSettings: AdminSetting[] = [
  { id: 'appTheme', defaultTheme: 'volt' } as AdminSetting,
];

const exercises = [
  { id: 'ex1', name: 'Cable Crunches', day: 'Day 1 - Torso A', sets: '4', reps: '10-8', targetRpe: '8', notes: 'Squeeze at the bottom, slow on the way up.' },
  { id: 'ex2', name: 'Incline Press 45°', day: 'Day 1 - Torso A', sets: '3', reps: '12-5', targetRpe: '8' },
  { id: 'ex3', name: 'Straight-Arm Lat Pulldown', day: 'Day 1 - Torso A', sets: '3', reps: '12-5', targetRpe: '9' },
  { id: 'ex4', name: 'Cable Lateral Raise', day: 'Day 1 - Torso A', sets: '3', reps: '15-12' },
  { id: 'ex5', name: 'Machine Chest Press', day: 'Day 1 - Torso A', sets: '3', reps: '10-8' },
  { id: 'ex6', name: 'Face Pull', day: 'Day 1 - Torso A', sets: '2', reps: '20-15' },
  { id: 'ex7', name: 'Hanging Leg Raise', day: 'Day 1 - Torso A', sets: '3', reps: '15' },
];

const SAMPLE_LOGS = {
  ex1: {
    setEntries: [
      { setNumber: 1, weight: '25', unit: 'kg', reps: '12', rpe: '7' },
      { setNumber: 2, weight: '30', unit: 'kg', reps: '10', rpe: '8' },
      { setNumber: 3, weight: '32.5', unit: 'kg', reps: '9', rpe: '8' },
      { setNumber: 4, weight: '32.5', unit: 'kg', reps: '8', rpe: '9' },
    ],
    notes: 'Felt strong, add 2.5kg next week.',
    updatedAt: new Date().toISOString(),
  },
  ex2: {
    setEntries: [
      { setNumber: 1, weight: '40', unit: 'kg', reps: '12', rpe: '7' },
      { setNumber: 2, weight: '45', unit: 'kg', reps: '10', rpe: '8' },
      { setNumber: 3, weight: '45', unit: 'kg', reps: '8', rpe: '9' },
    ],
    updatedAt: new Date().toISOString(),
  },
};

export const previewPlans: WorkoutPlan[] = [
  {
    id: 'plan_torso_a',
    ownerUsername: 'instinct',
    title: 'TORSO A',
    description: 'Push and pull superset day',
    defaultWeightUnit: 'kg',
    weeks: 4,
    hasRpeColumn: true,
    exercises: exercises as WorkoutPlan['exercises'],
    createdBy: 'coach',
    createdAt: dayKey(30),
    updatedAt: new Date().toISOString(),
    progress: { w0: ['ex1'], w1: ['ex1'] },
    // One finished session so the duration figure has a real pair of timestamps.
    sessions: [
      {
        id: 'sess-preview-1',
        weekKey: 'w1',
        startedAt: new Date(today.getTime() - 3 * 3_600_000).toISOString(),
        endedAt: new Date(today.getTime() - 3 * 3_600_000 + 62 * 60_000).toISOString(),

      },
    ],
    exerciseLogs: {
      w1: SAMPLE_LOGS,
      w0: {
        ex1: {
          setEntries: [
            { setNumber: 1, weight: '25', unit: 'kg', reps: '12', rpe: '7' },
            { setNumber: 2, weight: '30', unit: 'kg', reps: '10', rpe: '8' },
            { setNumber: 3, weight: '32.5', unit: 'kg', reps: '9', rpe: '8' },
            { setNumber: 4, weight: '32.5', unit: 'kg', reps: '8', rpe: '9' },
          ],
          notes: 'Felt strong, add 2.5kg next week.',
          updatedAt: new Date().toISOString(),
        },
        ex2: {
          setEntries: [
            { setNumber: 1, weight: '40', unit: 'kg', reps: '12', rpe: '7' },
            { setNumber: 2, weight: '45', unit: 'kg', reps: '10', rpe: '8' },
            { setNumber: 3, weight: '45', unit: 'kg', reps: '8', rpe: '9' },
          ],
          updatedAt: new Date().toISOString(),
        },
      },
    },
  } as WorkoutPlan,
];
