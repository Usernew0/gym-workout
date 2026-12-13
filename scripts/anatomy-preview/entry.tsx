/**
 * Visual proof harness for the member-facing anatomy components.
 *
 * Renders the real components against fixture summaries only: a member with session
 * records, a member whose whole history is legacy (edit times, no sessions), and an empty
 * member. Load with `#ar` to render the same screens in Arabic with RTL.
 *
 * Not part of the app bundle: nothing imports this file.
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { LangProvider } from '../../src/lib/lang';
import { LANG_STORAGE_KEY } from '../../src/lib/i18n';
import type { WorkoutPlan } from '../../src/types';
import {
  SEED_CATALOG, aggregateMuscleFocus, buildCatalog, resolveCatalogAccess,
} from '../../src/lib/exerciseCatalog/index.js';
import MuscleFocusCard from '../../src/components/gym/anatomy/MuscleFocusCard';
import ExerciseReference from '../../src/components/gym/anatomy/ExerciseReference';
import AnatomyScreen, { FULL_ANATOMY_ENTITLEMENTS } from '../../src/components/gym/anatomy/AnatomyScreen';
import { localReferencePayload, parseServerReference } from '../../src/lib/exerciseCatalog/referenceSource';

const hash = location.hash.toLowerCase();
if (hash.includes('ar')) localStorage.setItem(LANG_STORAGE_KEY, 'ar');
/** `#screen` renders only the integrated section, for a readable phone-sized shot. */
const screenOnly = hash.includes('screen');
/** `#stamped` renders only the member whose sets all carry their own time. */
const stampedOnly = hash.includes('stamped');
/** `#server` renders only the two server-answer fixtures. */
const serverOnly = hash.includes('server');

const NOW = new Date('2026-12-13T10:00:00+02:00').toISOString();
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.parse(NOW) - days * DAY).toISOString();
const sets = (count: number, weight = '80', reps = '8') =>
  Array.from({ length: count }, (_, i) => ({ setNumber: i + 1, weight, reps, unit: 'kg' as const }));

const base: Omit<WorkoutPlan, 'id' | 'title' | 'exercises' | 'exerciseLogs' | 'sessions'> = {
  ownerUsername: 'member', weeks: 4, createdBy: 'coach', createdAt: ago(40),
};

const healthy: WorkoutPlan = {
  ...base, id: 'healthy', title: 'Upper Lower',
  exercises: [
    { id: 'q1', name: 'Barbell Bench Press', day: 'Push' },
    { id: 'q2', name: 'Seated Cable Row', day: 'Pull' },
    { id: 'q3', name: 'Back Squat', day: 'Legs' },
    { id: 'q4', name: 'Lateral Raise', day: 'Push' },
    { id: 'q5', name: 'Lat Pulldown', day: 'Pull' },
    { id: 'q6', name: 'Romanian Deadlift', day: 'Legs' },
    { id: 'q7', name: 'Cable Triceps Pushdown', day: 'Push' },
  ],
  exerciseLogs: {
    w1: {
      q1: { setEntries: sets(4), updatedAt: ago(16) },
      q4: { setEntries: sets(3, '12'), updatedAt: ago(16) },
      q2: { setEntries: sets(4, '60'), updatedAt: ago(18) },
      q5: { setEntries: sets(3, '55'), updatedAt: ago(18) },
    },
    w2: {
      q3: { setEntries: sets(4, '100'), updatedAt: ago(11) },
      q6: { setEntries: sets(3, '90'), updatedAt: ago(11) },
      q2: { setEntries: sets(4, '62'), updatedAt: ago(9) },
      q7: { setEntries: sets(3, '25'), updatedAt: ago(9) },
    },
    w3: {
      q1: { setEntries: sets(3, '85'), updatedAt: ago(2) },
      q4: { setEntries: sets(3, '14'), updatedAt: ago(2) },
      q7: { setEntries: sets(3, '27'), updatedAt: ago(2) },
      q3: { setEntries: sets(5, '105'), updatedAt: ago(6) },
      q6: { setEntries: sets(3, '95'), updatedAt: ago(6) },
      q5: { setEntries: sets(3, '57'), updatedAt: ago(4) },
      q2: { setEntries: sets(4, '64'), updatedAt: ago(4) },
    },
  },
  sessions: [
    { id: 'a', weekKey: 'w1', startedAt: ago(16), day: 'Push' },
    { id: 'b', weekKey: 'w1', startedAt: ago(18), day: 'Pull' },
    { id: 'c', weekKey: 'w2', startedAt: ago(9), day: 'Push' },
    { id: 'd', weekKey: 'w2', startedAt: ago(11), day: 'Legs' },
    { id: 'e', weekKey: 'w3', startedAt: ago(2), day: 'Push' },
    { id: 'f', weekKey: 'w3', startedAt: ago(4), day: 'Pull' },
    { id: 'g', weekKey: 'w3', startedAt: ago(6), day: 'Legs' },
  ],
};

const legacy: WorkoutPlan = {
  ...base, id: 'legacy', title: 'Old imported sheet', createdAt: ago(120),
  exercises: [
    { id: 'l1', name: 'Barbell Bench Press', day: 'Day 1' },
    { id: 'l2', name: 'Cable Y-Raise', day: 'Day 1' },
    { id: 'l3', name: 'Machine Chest Press', day: 'Day 1' },
  ],
  exerciseLogs: {
    w1: { l1: { setEntries: sets(4), updatedAt: ago(30) }, l2: { setEntries: sets(4, '10'), updatedAt: ago(30) } },
    w2: { l1: { setEntries: sets(3), updatedAt: ago(3) }, l3: { setEntries: sets(2, '60'), updatedAt: ago(3) } },
  },
  sessions: [],
};

// A member whose sets all carry their own performance time: nothing to qualify.
const stamped: WorkoutPlan = {
  ...base, id: 'stamped', title: 'Stamped',
  exercises: [
    { id: 's1', name: 'Barbell Bench Press', day: 'Push' },
    { id: 's2', name: 'Seated Cable Row', day: 'Pull' },
  ],
  exerciseLogs: {
    w1: {
      s1: { setEntries: [
        { setNumber: 1, weight: '80', reps: '8', unit: 'kg', performedAt: ago(2) },
        { setNumber: 2, weight: '82.5', reps: '7', unit: 'kg', performedAt: ago(2) },
      ], updatedAt: ago(2) },
      s2: { setEntries: [
        { setNumber: 1, weight: '60', reps: '10', unit: 'kg', performedAt: ago(3) },
        { setNumber: 2, weight: '62.5', reps: '9', unit: 'kg', performedAt: ago(3) },
      ], updatedAt: ago(3) },
    },
  },
  sessions: [
    { id: 'sp1', weekKey: 'w1', startedAt: ago(2), day: 'Push' },
    { id: 'sp2', weekKey: 'w1', startedAt: ago(3), day: 'Pull' },
  ],
};

const index = buildCatalog(SEED_CATALOG);
const policy = resolveCatalogAccess({});
const capped = resolveCatalogAccess({ packageLimits: { regionsPerMuscle: 2, exercisesPerMuscle: 3, videosPerExercise: 1 } });

/**
 * A server answer in the endpoint's own shape (docs/catalogue-api.md), cut by the package
 * the server enforces. The screen asks for more than this, so the applied line has to show
 * the server's numbers, not the request's.
 */
const serverCappedBody = {
  success: true,
  muscle: 'chest',
  section: (() => {
    const section = localReferencePayload(index, capped).sections.find((s) => s.muscle === 'chest');
    // Counts stay exactly as the catalogue and the package produce them: 3 rows listed,
    // 1 hidden by the region cap, 3 by the exercise cap, 7 in the catalogue.
    return section ? { ...section, capped: true, source: 'package' } : null;
  })(),
  applied: {
    limits: { regionsPerMuscle: 2, exercisesPerMuscle: 3, videosPerExercise: 1 },
    source: 'package',
    packageId: 'capped',
  },
};
const serverCappedPayload = parseServerReference(serverCappedBody);

/** The chest section with an approved-video list attached to each exercise. */
const chestWithVideos = (videosFor: (id: string) => { title: string; url: string }[]) => {
  const section = localReferencePayload(index, capped).sections.find((entry) => entry.muscle === 'chest')!;
  return {
    ...section,
    regions: section.regions.map((region) => ({
      ...region,
      angles: region.angles.map((angle) => ({
        ...angle,
        exercises: angle.exercises.map((exercise) => ({ ...exercise, videos: videosFor(exercise.id) })),
      })),
    })),
  };
};
const emptyVideosBody = {
  success: true,
  muscle: 'chest',
  section: chestWithVideos(() => []),
  applied: { limits: { regionsPerMuscle: 2, exercisesPerMuscle: 3, videosPerExercise: 1 }, source: 'package', packageId: 'capped' },
};
const oneApprovedBody = {
  success: true,
  muscle: 'chest',
  section: chestWithVideos((id) => (id === 'ex.barbell-bench-press'
    ? [{ title: 'Reviewed bench press', url: 'https://www.youtube.com/watch?v=vcBig73ojpE' }]
    : [])),
  applied: { limits: { regionsPerMuscle: 2, exercisesPerMuscle: 3, videosPerExercise: 1 }, source: 'package', packageId: 'capped' },
};
const emptyVideosPayload = parseServerReference(emptyVideosBody);
const oneApprovedPayload = parseServerReference(oneApprovedBody);
const healthySummary = {
  week: aggregateMuscleFocus([healthy], { now: NOW, windowDays: 7, index }),
  month: aggregateMuscleFocus([healthy], { now: NOW, windowDays: 30, index }),
};
const stampedSummary = {
  week: aggregateMuscleFocus([stamped], { now: NOW, windowDays: 7, index }),
  month: aggregateMuscleFocus([stamped], { now: NOW, windowDays: 30, index }),
};
const legacySummary = {
  week: aggregateMuscleFocus([legacy], { now: NOW, windowDays: 7, index }),
  month: aggregateMuscleFocus([legacy], { now: NOW, windowDays: 30, index }),
};
const emptySummary = {
  week: aggregateMuscleFocus([], { now: NOW, windowDays: 7, index }),
  month: aggregateMuscleFocus([], { now: NOW, windowDays: 30, index }),
};

function Label({ children }: { children: React.ReactNode }) {
  return <p className="text-[10px] uppercase tracking-widest text-neutral-500 mt-6 mb-1">{children}</p>;
}

function ServerFixtures() {
  return (
    <>
      <Label>Server answer · package applied 2 regions / 3 exercises / 1 video, the screen asked for more</Label>
      <AnatomyScreen
        plans={[healthy]}
        entitlements={FULL_ANATOMY_ENTITLEMENTS}
        referenceResponse={serverCappedPayload ? { status: 200, payload: serverCappedPayload } : null}
      />
      <Label>Seam · sample source, server answer with exercise.videos empty (samples must stay)</Label>
      <AnatomyScreen
        plans={[healthy]}
        entitlements={FULL_ANATOMY_ENTITLEMENTS}
        referenceResponse={emptyVideosPayload ? { status: 200, payload: emptyVideosPayload } : null}
        videoSource="sample"
      />
      <Label>Seam · library source, exercise.videos with one approved clip (only that row may show a link)</Label>
      <AnatomyScreen
        plans={[healthy]}
        entitlements={FULL_ANATOMY_ENTITLEMENTS}
        referenceResponse={oneApprovedPayload ? { status: 200, payload: oneApprovedPayload } : null}
        videoSource="library"
      />
      <Label>Server answer · 403 reference_closed (same closed card as entitlements off)</Label>
      <AnatomyScreen
        plans={[healthy]}
        entitlements={FULL_ANATOMY_ENTITLEMENTS}
        referenceResponse={{ status: 403 }}
      />
    </>
  );
}

function App() {
  return (
    <LangProvider>
      <div className="min-h-screen bg-neutral-950 text-neutral-100 p-3 sm:p-6 max-w-[1100px] mx-auto">
        {serverOnly ? <ServerFixtures /> : <>
        <h1 className="text-sm font-bold text-white">Anatomy components · fixture states</h1>
        <p className="text-[11px] text-neutral-500">
          Member-facing components only. Fixtures, no member data. Switch to #ar for Arabic.
        </p>

        {screenOnly && <AnatomyScreen plans={[healthy, legacy]} entitlements={FULL_ANATOMY_ENTITLEMENTS} />}
        {stampedOnly && <MuscleFocusCard week={stampedSummary.week} month={stampedSummary.month} initialPeriod={7} />}
        <div className={screenOnly ? 'hidden' : 'grid grid-cols-1 lg:grid-cols-2 gap-4 mt-3'}>
          <div>
            <Label>Member with session records · 7 / 30 day toggle</Label>
            <MuscleFocusCard week={healthySummary.week} month={healthySummary.month} initialPeriod={7} />
            <Label>Same member, 30 days selected</Label>
            <MuscleFocusCard week={healthySummary.week} month={healthySummary.month} initialPeriod={30} />
          </div>
          <div>
            <Label>Legacy history: edit times only, no sessions</Label>
            <MuscleFocusCard week={legacySummary.week} month={legacySummary.month} initialPeriod={7} />
            <Label>Member with nothing logged</Label>
            <MuscleFocusCard week={emptySummary.week} month={emptySummary.month} initialPeriod={7} />
          </div>
        </div>

        {!screenOnly && <Label>Integrated screen section (AnatomyScreen, as the app renders it in Progress)</Label>}
        {!screenOnly && <AnatomyScreen plans={[healthy, legacy]} entitlements={FULL_ANATOMY_ENTITLEMENTS} />}
        {!screenOnly && !stampedOnly && <Label>All sets carry their own performance time: no association caveat, no confidence chip</Label>}
        {!screenOnly && !stampedOnly && <MuscleFocusCard week={stampedSummary.week} month={stampedSummary.month} initialPeriod={7} />}
        {!screenOnly && <Label>Entitlements: map and reference capped (2 regions, 3 exercises, 1 video)</Label>}
        {!screenOnly && (
          <AnatomyScreen
            plans={[healthy]}
            entitlements={{
              anatomy: { enabled: true, maxRegions: 2 },
              reference: { enabled: true, maxRegions: 2, maxExercisesPerMuscle: 3, maxVideosPerExercise: 1 },
            }}
          />
        )}
        {!screenOnly && <Label>Capped region detail for one muscle (2 of 3 chest regions)</Label>}
        {!screenOnly && (
          <MuscleFocusCard
            week={healthySummary.week}
            month={healthySummary.month}
            initialPeriod={7}
            initialSelected="chest"
            policy={resolveCatalogAccess({ packageLimits: { regionsPerMuscle: 2 } })}
          />
        )}
        {!screenOnly && <Label>Entitlements: both surfaces closed (charts-locked state)</Label>}
        {!screenOnly && (
          <AnatomyScreen
            plans={[healthy]}
            entitlements={{
              anatomy: { enabled: false, maxRegions: null },
              reference: { enabled: false, maxRegions: null, maxExercisesPerMuscle: null, maxVideosPerExercise: null },
            }}
          />
        )}

        <div className={screenOnly ? 'hidden' : 'grid grid-cols-1 lg:grid-cols-2 gap-4 mt-2'}>
          <div>
            <Label>Reference · full catalogue</Label>
            <ExerciseReference index={index} policy={policy} initialMuscle="chest" />
          </div>
          <div>
            <Label>Reference · package cap (2 regions, 3 exercises)</Label>
            <ExerciseReference index={index} policy={capped} initialMuscle="chest" />
          </div>
        </div>
        </>}
      </div>
    </LangProvider>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
