/**
 * Visual proof harness for the two new member-facing pieces:
 *   - the three-question setup card (`TrainingSetupCard`);
 *   - the focus panel beside the body map (`FocusPanel`), in both of its states.
 *
 * Fixtures only: no member data, no network. Every number on the panel comes from the real
 * `buildFocus`, run over the fixture plans, so what the shot shows is what the app would
 * compute. Load with `#ar` for Arabic with RTL.
 *
 * Not part of the app bundle: nothing imports this file.
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { LangProvider } from '../../src/lib/lang';
import { LANG_STORAGE_KEY } from '../../src/lib/i18n';
import type { WorkoutPlan } from '../../src/types';
import { SEED_CATALOG, buildCatalog } from '../../src/lib/exerciseCatalog/index.js';
import { buildFocus } from '../../src/lib/exerciseCatalog/focus';
import MuscleFocusCard from '../../src/components/gym/anatomy/MuscleFocusCard';
import FocusPanel from '../../src/components/gym/anatomy/FocusPanel';
import TrainingSetupCard from '../../src/components/gym/TrainingSetupCard';
import { aggregateMuscleFocus } from '../../src/lib/exerciseCatalog/aggregate';
import type { TrainingProfile } from '../../src/lib/trainingProfile';

const hash = location.hash.toLowerCase();
if (hash.includes('ar')) localStorage.setItem(LANG_STORAGE_KEY, 'ar');

const NOW = new Date('2026-12-15T20:00:00+02:00').toISOString();
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.parse(NOW) - days * DAY).toISOString();
const sets = (count: number, weight: string, reps = '8') =>
  Array.from({ length: count }, (_, i) => ({ setNumber: i + 1, weight, reps, unit: 'kg' as const }));

const index = buildCatalog(SEED_CATALOG);

/** A member who has not trained yet, and answered only the first two questions. */
const newMemberProfile: TrainingProfile = {
  experience: 'new',
  programme: 'none',
  answeredAt: NOW,
};

/**
 * Four weeks of a real-looking push-heavy programme: chest and shoulders are trained hard,
 * the back gets one pulldown, hamstrings one curl. That is the shape the panel is meant to
 * catch, so the fixture has to actually have it.
 */
const pushHeavy: WorkoutPlan = {
  id: 'push-heavy',
  ownerUsername: 'member',
  title: 'Push heavy · 4 weeks',
  weeks: 4,
  createdBy: 'coach',
  createdAt: ago(28),
  exercises: [
    { id: 'p1', name: 'Barbell Bench Press', day: 'Push' },
    { id: 'p2', name: 'Incline Dumbbell Press', day: 'Push' },
    { id: 'p3', name: 'Cable Fly', day: 'Push' },
    { id: 'p4', name: 'Lateral Raise', day: 'Push' },
    { id: 'p5', name: 'Overhead Press', day: 'Push' },
    { id: 'p6', name: 'Cable Triceps Pushdown', day: 'Push' },
    { id: 'p7', name: 'Lat Pulldown', day: 'Pull' },
    { id: 'p8', name: 'Back Squat', day: 'Legs' },
    { id: 'p9', name: 'Leg Press', day: 'Legs' },
    { id: 'p10', name: 'Leg Curl', day: 'Legs' },
    { id: 'p11', name: 'Hip Thrust', day: 'Legs' },
  ],
  exerciseLogs: {
    w1: {
      p1: { setEntries: sets(5, '80'), updatedAt: ago(25) },
      p2: { setEntries: sets(4, '28'), updatedAt: ago(25) },
      p3: { setEntries: sets(3, '15'), updatedAt: ago(25) },
      p4: { setEntries: sets(3, '10', '12'), updatedAt: ago(25) },
      p5: { setEntries: sets(3, '40'), updatedAt: ago(25) },
      p6: { setEntries: sets(3, '25', '10'), updatedAt: ago(25) },
      p7: { setEntries: sets(4, '55'), updatedAt: ago(23) },
      p8: { setEntries: sets(4, '100'), updatedAt: ago(21) },
      p9: { setEntries: sets(4, '140'), updatedAt: ago(21) },
      p10: { setEntries: sets(2, '40'), updatedAt: ago(21) },
      p11: { setEntries: sets(3, '80'), updatedAt: ago(21) },
    },
    w2: {
      p1: { setEntries: sets(5, '82.5'), updatedAt: ago(18) },
      p2: { setEntries: sets(4, '30'), updatedAt: ago(18) },
      p3: { setEntries: sets(3, '17.5'), updatedAt: ago(18) },
      p4: { setEntries: sets(3, '12', '12'), updatedAt: ago(18) },
      p5: { setEntries: sets(3, '42.5'), updatedAt: ago(18) },
      p6: { setEntries: sets(3, '27.5', '10'), updatedAt: ago(18) },
      p7: { setEntries: sets(4, '57.5'), updatedAt: ago(16) },
      p8: { setEntries: sets(4, '105'), updatedAt: ago(14) },
      p9: { setEntries: sets(4, '150'), updatedAt: ago(14) },
      p10: { setEntries: sets(2, '42.5'), updatedAt: ago(14) },
      p11: { setEntries: sets(3, '85'), updatedAt: ago(14) },
    },
    w3: {
      p1: { setEntries: sets(5, '85'), updatedAt: ago(11) },
      p2: { setEntries: sets(4, '32'), updatedAt: ago(11) },
      p3: { setEntries: sets(3, '20'), updatedAt: ago(11) },
      p4: { setEntries: sets(3, '12', '14'), updatedAt: ago(11) },
      p5: { setEntries: sets(3, '45'), updatedAt: ago(11) },
      p6: { setEntries: sets(3, '30', '10'), updatedAt: ago(11) },
      p7: { setEntries: sets(4, '60'), updatedAt: ago(9) },
      p8: { setEntries: sets(4, '110'), updatedAt: ago(7) },
      p9: { setEntries: sets(4, '160'), updatedAt: ago(7) },
      p10: { setEntries: sets(2, '45'), updatedAt: ago(7) },
      p11: { setEntries: sets(3, '90'), updatedAt: ago(7) },
    },
    w4: {
      p1: { setEntries: sets(5, '87.5'), updatedAt: ago(4) },
      p2: { setEntries: sets(4, '34'), updatedAt: ago(4) },
      p3: { setEntries: sets(3, '20'), updatedAt: ago(4) },
      p4: { setEntries: sets(3, '14', '12'), updatedAt: ago(4) },
      p5: { setEntries: sets(3, '45'), updatedAt: ago(4) },
      p6: { setEntries: sets(3, '30', '12'), updatedAt: ago(4) },
      p7: { setEntries: sets(4, '62.5'), updatedAt: ago(2) },
      p8: { setEntries: sets(4, '112.5'), updatedAt: ago(1) },
      p9: { setEntries: sets(4, '165'), updatedAt: ago(1) },
      p10: { setEntries: sets(2, '47.5'), updatedAt: ago(1) },
      p11: { setEntries: sets(3, '92.5'), updatedAt: ago(1) },
    },
  },
  sessions: [
    { id: 's1', weekKey: 'w1', day: 'Push', startedAt: ago(25) },
    { id: 's2', weekKey: 'w1', day: 'Pull', startedAt: ago(23) },
    { id: 's3', weekKey: 'w1', day: 'Legs', startedAt: ago(21) },
    { id: 's4', weekKey: 'w2', day: 'Push', startedAt: ago(18) },
    { id: 's5', weekKey: 'w2', day: 'Pull', startedAt: ago(16) },
    { id: 's6', weekKey: 'w2', day: 'Legs', startedAt: ago(14) },
    { id: 's7', weekKey: 'w3', day: 'Push', startedAt: ago(11) },
    { id: 's8', weekKey: 'w3', day: 'Pull', startedAt: ago(9) },
    { id: 's9', weekKey: 'w3', day: 'Legs', startedAt: ago(7) },
    { id: 's10', weekKey: 'w4', day: 'Push', startedAt: ago(4) },
    { id: 's11', weekKey: 'w4', day: 'Pull', startedAt: ago(2) },
    { id: 's12', weekKey: 'w4', day: 'Legs', startedAt: ago(1) },
  ],
};

const fourWeekProfile: TrainingProfile = {
  experience: 'six-to-24-months',
  programme: 'following',
  coreLifts: {
    squat: { weight: '110', unit: 'kg', reps: '5' },
    bench: { weight: '85', unit: 'kg', reps: '5' },
    deadlift: { weight: '140', unit: 'kg', reps: '5' },
  },
  answeredAt: NOW,
};

const BODY_WEIGHT_KG = 80;

const newMemberFocus = buildFocus({ plans: [], index, now: NOW, profile: newMemberProfile });
const fourWeekFocus = buildFocus({
  plans: [pushHeavy], index, now: NOW, profile: fourWeekProfile, bodyWeightKg: BODY_WEIGHT_KG,
});
const fourWeekSummary = {
  week: aggregateMuscleFocus([pushHeavy], { now: NOW, windowDays: 7, index }),
  month: aggregateMuscleFocus([pushHeavy], { now: NOW, windowDays: 30, index }),
};

function Shot({ id, children, width = 'w-[380px]' }: { id: string; children: React.ReactNode; width?: string }) {
  return (
    <div data-shot={id} className={`${width} bg-neutral-950 p-4`}>
      {children}
    </div>
  );
}

function App() {
  return (
    <LangProvider>
      <div className="min-h-screen bg-neutral-950 text-neutral-100 p-4 space-y-6">
        <Shot id="setup">
          <TrainingSetupCard profile={null} defaultUnit="kg" onSave={() => {}} onSkip={() => {}} />
        </Shot>
        <Shot id="focus-new">
          <FocusPanel focus={newMemberFocus} />
        </Shot>
        <Shot id="focus-volume">
          <FocusPanel focus={fourWeekFocus} mapPeriodDays={7} />
        </Shot>
        <Shot id="layout" width="w-[1100px]">
          {/* The same grid AnatomyScreen renders: the map on the left, the panel beside it. */}
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_20rem] items-start">
            <MuscleFocusCard week={fourWeekSummary.week} month={fourWeekSummary.month} period={7} />
            <FocusPanel focus={fourWeekFocus} mapPeriodDays={7} />
          </div>
        </Shot>
      </div>
    </LangProvider>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
