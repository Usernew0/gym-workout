/**
 * Visual proof harness for the per-exercise records card (A1).
 *
 * Renders the real component against fixture records only: a member with history, the
 * same card right after a save that beat their history, a member whose only sets are too
 * long to estimate, and an exercise the catalogue has never seen. Load with `#ar` to
 * render the same cards in Arabic with RTL.
 *
 * Not part of the app bundle: nothing imports this file.
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { LangProvider } from '../../src/lib/lang';
import { LANG_STORAGE_KEY } from '../../src/lib/i18n';
import ExerciseRecordsCard from '../../src/components/gym/ExerciseRecords';
import SetTypeButton from '../../src/components/gym/SetTypeButton';
import SupersetStrip from '../../src/components/gym/SupersetStrip';
import SetEntryRow from '../../src/components/gym/SetEntryRow';
import PlateCalculator from '../../src/components/gym/PlateCalculator';
import MuscleSetChart from '../../src/components/gym/MuscleSetChart';
import MuscleSetsSection from '../../src/components/gym/MuscleSetsSection';
import MuscleFocusCard from '../../src/components/gym/anatomy/MuscleFocusCard';
import ProgressTrends from '../../src/components/gym/ProgressTrends';
import ProgressOverview from '../../src/components/gym/progress/ProgressOverview';
import SessionList from '../../src/components/gym/SessionList';
import SessionFinishControl from '../../src/components/gym/SessionFinishControl';
import MeasurementsSection from '../../src/components/gym/MeasurementsSection';
import StreakMonthCard from '../../src/components/gym/StreakMonthCard';
import FreeSessionCard from '../../src/components/gym/FreeSessionCard';
import FreeSessionList from '../../src/components/gym/FreeSessionList';
import { newSession, type FreeSession } from '../../src/lib/freeSession';
import { fakeWriter } from '../../src/lib/freeSessionWriter';
import { scanDays } from '../../src/lib/streak';
import { freeDayScan } from '../../src/lib/freeSessionMount';
import type { MeasurementEntry } from '../../src/lib/measurements';
import { aggregateMuscleFocus } from '../../src/lib/exerciseCatalog/index.js';
import { restAfterRound, restBetweenPartners, supersetPosition } from '../../src/lib/supersetFlow';
import { useLang } from '../../src/lib/lang';

// The harness renders panels that fetch their data. Nothing is served under /api here, so the
// calls answer with an empty object instead of 404ing into an error toast in every screenshot.
const realFetch = window.fetch.bind(window);
window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url.includes('/api/admin/entitlements')) {
    // Both sections read the same document now, so the harness has to answer with a real
    // one instead of an empty success: an empty answer would photograph the empty state.
    return Promise.resolve(
      new Response(JSON.stringify({ success: true, config: harnessEntitlements(), degraded: false }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );
  }
  if (url.includes('/api/seo/get')) {
    // The admin panel loads the SEO form on mount. Answering with an empty success made
    // its own guard fire a red toast into every screenshot, which said nothing about the
    // screen being photographed. This is the answer the real endpoint gives.
    return Promise.resolve(
      new Response(
        JSON.stringify({
          success: true,
          stored: false,
          settings: { title: 'Gym Workout', description: '', ogImageUrl: '', keywords: '', canonicalUrl: '', robotsIndex: true },
          defaults: { title: 'Gym Workout', description: '', ogImageUrl: '', keywords: '', canonicalUrl: '', robotsIndex: true },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );
  }
  if (url.includes('/api/')) {
    return Promise.resolve(new Response('{"success":true}', { status: 200, headers: { 'content-type': 'application/json' } }));
  }
  return realFetch(input as RequestInfo, init);
}) as typeof window.fetch;
/** Declared as a function so the mock above can reach the fixture defined below it. */
function harnessEntitlements() {
  return PACKAGE_FIXTURE;
}
import AdminPanel from '../../src/components/AdminPanel';
import { EntitlementPackagesPanel } from '../../src/components/admin/EntitlementPackagesPanel';
import { EntitlementStoreProvider, useEnsureEntitlements } from '../../src/components/admin/entitlementStore';
import { emptyEntitlementConfig, LEGACY_FULL_PACKAGE } from '../../src/lib/entitlements';
import {
  buildRecords, buildCatalog, SEED_CATALOG, type ExerciseRecords, type RecordEvent,
} from '../../src/lib/exerciseCatalog/index.js';
import type { SetLogEntry, WorkoutPlan } from '../../src/types';

if (location.hash.toLowerCase().includes('ar')) localStorage.setItem(LANG_STORAGE_KEY, 'ar');

const NOW = Date.parse('2026-12-13T10:00:00+02:00');
const day = (n: number) => new Date(NOW - n * 86400000).toISOString();
const set = (setNumber: number, weight: string, reps: string): SetLogEntry => ({ setNumber, weight, reps, unit: 'kg' });

const plan: WorkoutPlan = {
  id: 'plan-a', ownerUsername: 'member', title: 'Push Pull Legs', weeks: 6,
  exercises: [
    { id: 'e1', name: 'Incline Dumbbell Press', day: 'Push' },
    { id: 'e2', name: 'Cable Lateral Raise', day: 'Push' },
    { id: 'e3', name: 'Incline Chest Thing', day: 'Push' },
  ],
  exerciseLogs: {
    w1: { e1: { setEntries: [set(1, '80', '5'), set(2, '75', '6'), set(3, '60', '12')], updatedAt: day(40) } },
    w2: { e1: { setEntries: [set(1, '82.5', '5'), set(2, '70', '8')], updatedAt: day(33) } },
    w3: { e1: { setEntries: [set(1, '85', '5'), set(2, '72.5', '9')], updatedAt: day(26) } },
    w4: { e1: { setEntries: [set(1, '85', '6')], updatedAt: day(19) } },
    w5: {
      e1: { setEntries: [set(1, '87.5', '5')], updatedAt: day(12) },
      e2: { setEntries: [set(1, '12', '15'), set(2, '12', '18')], updatedAt: day(12) },
      e3: { setEntries: [set(1, '50', '10')], updatedAt: day(12) },
    },
  },
  sessions: [
    { id: 's1', weekKey: 'w1', startedAt: day(40), day: 'Push' },
    { id: 's2', weekKey: 'w2', startedAt: day(33), day: 'Push' },
    { id: 's3', weekKey: 'w3', startedAt: day(26), day: 'Push' },
    { id: 's4', weekKey: 'w4', startedAt: day(19), day: 'Push' },
    { id: 's5', weekKey: 'w5', startedAt: day(12), day: 'Push' },
  ],
  createdBy: 'coach', createdAt: day(60),
};

const index = buildCatalog(SEED_CATALOG);
const book = buildRecords([plan], index);
const incline = book.byExercise.get('ex.incline-dumbbell-press') as ExerciseRecords;
const lateral = book.byExercise.get('ex.cable-lateral-raise') as ExerciseRecords;

const record: RecordEvent = {
  kind: 'oneRepMax',
  set: incline.sessions[0].topSet!,
  previousWeightKg: 85,
  previousOneRepMaxKg: 99.17,
};


const ADMIN_FIXTURE_USERS = [
  { id: 'u1', username: 'ebrahim', displayName: 'Ebrahim Ayman', role: 'member', createdAt: '2026-11-01T00:00:00Z' },
  { id: 'u2', username: 'sara', displayName: 'Sara', role: 'member', createdAt: '2026-11-02T00:00:00Z' },
  { id: 'u3', username: 'omar', displayName: 'Omar', role: 'member', createdAt: '2026-11-03T00:00:00Z' },
] as never[];

const ADMIN_MEMBERS: { username: string; displayName?: string }[] = [
  { username: 'ebrahim', displayName: 'Ebrahim Ayman' },
  { username: 'sara', displayName: 'Sara' },
  { username: 'omar', displayName: 'Omar' },
];

const PACKAGE_FIXTURE = (() => {
  const base = emptyEntitlementConfig();
  return {
    ...base,
    defaultPackageId: 'pkg.full',
    assignments: {
      ebrahim: { packageId: 'pkg.full', startsAt: '2026-12-01T00:00:00.000Z', expiresAt: '2027-12-01T00:00:00.000Z' },
      sara: { packageId: 'pkg.core', startsAt: '2026-12-14T00:00:00.000Z', expiresAt: '2027-01-14T00:00:00.000Z' },
    },
    packages: [
      {
        ...LEGACY_FULL_PACKAGE,
        id: 'pkg.full',
        nameEn: 'Full access',
        nameAr: 'وصول كامل',
        charts: { ...LEGACY_FULL_PACKAGE.charts, allowed: [...LEGACY_FULL_PACKAGE.charts.allowed] },
        themes: { ...LEGACY_FULL_PACKAGE.themes, allowed: [...LEGACY_FULL_PACKAGE.themes.allowed] },
        bot: {
          ...LEGACY_FULL_PACKAGE.bot,
          commands: [...LEGACY_FULL_PACKAGE.bot.commands],
          memberSend: { ...LEGACY_FULL_PACKAGE.bot.memberSend },
          notifications: { ...LEGACY_FULL_PACKAGE.bot.notifications },
        },
        anatomy: { ...LEGACY_FULL_PACKAGE.anatomy },
        reference: { ...LEGACY_FULL_PACKAGE.reference },
        note: 'Everything, for the fixture.',
        price: 900,
        durationMonths: 12,
      },
      {
        ...LEGACY_FULL_PACKAGE,
        id: 'pkg.core',
        nameEn: 'Core',
        nameAr: 'أساسي',
        charts: { mode: 'list', allowed: ['volume'], max: null },
        themes: { mode: 'list', allowed: ['volt'], max: null },
        anatomy: { enabled: true, maxRegions: 3 },
        reference: { enabled: true, maxRegions: 3, maxExercisesPerMuscle: 6, maxVideosPerExercise: 1 },
        bot: {
          enabled: true,
          commands: ['plan', 'log'],
          dailyMessages: 20,
          dataScope: 'summary',
          memberSend: { enabled: false, perDay: null },
          notifications: { water: true, workout: false },
        },
        note: 'A smaller package, for the fixture.',
        price: 300,
        durationMonths: 3,
      },
    ],
  } as never;
})();

const Card: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="space-y-2">
    <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{title}</p>
    <div className="rd-ex-card rounded-2xl border border-white/10 bg-neutral-900/70 p-3 sm:p-4">
      <div className="rd-set-card rounded-xl border border-white/10 bg-neutral-950/60 p-2.5 sm:p-3 space-y-2">
        {children}
      </div>
    </div>
  </section>
);

const SetTypeRow = () => {
  const { t } = useLang();
  const types = ['working', 'warmup', 'drop', 'failure'] as const;
  return (
    <div className="space-y-1.5">
      {types.map((type, idx) => (
        <div key={type} className="grid grid-cols-[64px_150px_115px_auto] items-center gap-2">
          <SetTypeButton
            setNumber={idx + 1}
            setType={type}
            setLabel={t('sheet.set')}
            typeLabel={t(`setType.${type}`)}
            hint={t('setType.hint')}
            onCycle={() => {}}
          />
          <span className="text-[11px] text-neutral-400">{t(`setType.${type}`)}</span>
        </div>
      ))}
      <p className="text-[10px] leading-relaxed text-neutral-600 pt-1">{t('setType.hint')}</p>
    </div>
  );
};

const supersetPlan: WorkoutPlan = {
  ...plan,
  id: 'plan-ss',
  exercises: [
    { id: 'ss1', name: 'Cable Fly', day: 'Push', sets: '3', isSuperset: true, supersetGroup: 'SS1', restSeconds: 120 },
    { id: 'ss2', name: 'Incline Dumbbell Press', day: 'Push', sets: '2', isSuperset: true, supersetGroup: 'SS1', restSeconds: 60 },
    { id: 'ss3', name: 'Cable Lateral Raise', day: 'Push', sets: '3', isSuperset: true, supersetGroup: 'SS1' },
  ],
};

const SupersetRow = () => {
  const start = supersetPosition(supersetPlan, 'ss1', {})!;
  const midway = supersetPosition(supersetPlan, 'ss2', { ss1: 1, ss2: 1, ss3: 1 })!;
  const done = supersetPosition(supersetPlan, 'ss3', { ss1: 2, ss2: 2, ss3: 2 })!;
  return (
    <div className="space-y-2">
      <SupersetStrip position={start} rest={restBetweenPartners(120, 60, 90)} />
      <SupersetStrip position={midway} rest={restBetweenPartners(60, undefined, 90)} />
      <SupersetStrip position={done} rest={restAfterRound(undefined, 90)} />
    </div>
  );
};

const SetRows = () => {
  const rows = [
    { setRow: { setNumber: 1, weight: '60', reps: '8', unit: 'kg' as const, setType: 'warmup' as const }, prev: { setNumber: 1, weight: '55', reps: '8', unit: 'kg' as const } },
    { setRow: { setNumber: 2, weight: '100', reps: '5', unit: 'kg' as const }, prev: { setNumber: 2, weight: '95', reps: '5', unit: 'kg' as const } },
    { setRow: { setNumber: 3, weight: '80', reps: '8', unit: 'kg' as const, setType: 'drop' as const }, prev: undefined },
  ];
  return (
    <div className="space-y-1.5">
      {rows.map((row, idx) => (
        <SetEntryRow
          key={idx}
          setRow={row.setRow}
          sIdx={idx}
          setUnit="kg"
          ex={{ id: 'e1', name: 'Barbell Bench Press', sets: '3', reps: '8' }}
          prevForThisSet={row.prev}
          showRpe={false}
          hasSheetRirDisplay={false}
          rowGridClasses="grid-cols-[20px_minmax(0,1fr)_52px_auto] sm:grid-cols-[64px_165px_125px_auto]"
          sheetRirDisplay=""
          isSuperset={false}
          rtl={false}
          timer={{ isThisTimer: false, isTimerRunning: false, isTimerDone: false, remainingSeconds: 0, defaultRestSeconds: 90 }}
          formatClock={(seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}
          onField={() => {}}
          onFocusWeight={() => { document.body.dataset.focusWeight = String(idx); }}
          onBlur={() => {}}
          onCycleType={() => {}}
          onTimerToggle={() => {}}
          onTimerStop={() => {}}
        />
      ))}
    </div>
  );
};

const chartPlan: WorkoutPlan = {
  ...plan,
  id: 'plan-chart',
  exercises: [
    { id: 'c1', name: 'Barbell Bench Press', day: 'Push' },
    { id: 'c2', name: 'Seated Cable Row', day: 'Pull' },
    { id: 'c3', name: 'Back Squat', day: 'Legs' },
    { id: 'c4', name: 'Cable Lateral Raise', day: 'Push' },
    { id: 'c5', name: 'Exercise Nobody Reviewed', day: 'Push' },
  ],
  exerciseLogs: {
    w1: {
      c1: { setEntries: [set(1, '80', '8'), set(2, '80', '8'), set(3, '80', '8'), set(4, '75', '9')], updatedAt: day(6) },
      c2: { setEntries: [set(1, '60', '10'), set(2, '60', '10'), set(3, '60', '10')], updatedAt: day(6) },
      c3: { setEntries: [set(1, '100', '5'), set(2, '100', '5')], updatedAt: day(6) },
      c4: { setEntries: [set(1, '12', '15')], updatedAt: day(6) },
      c5: { setEntries: [set(1, '50', '10')], updatedAt: day(6) },
    },
  },
  sessions: [{ id: 'sc', weekKey: 'w1', startedAt: day(6), day: 'Push' }],
};

// A plan whose weeks each carry one thing the tab has to decide about: week one has a warm-up that
// must not be volume, week two has a set with no time and no session that must not be counted at all.
const tabPlan: WorkoutPlan = {
  ...plan,
  id: 'plan-tab',
  weeks: 2,
  exercises: [{ id: 't1', name: 'Barbell Bench Press', day: 'Push' }],
  exerciseLogs: {
    w1: { t1: { setEntries: [
      { setNumber: 1, weight: '40', reps: '10', unit: 'kg', setType: 'warmup', performedAt: new Date('2026-12-08T18:00:00+02:00').toISOString(), performedOffsetMinutes: 120 },
      { setNumber: 2, weight: '80', reps: '8', unit: 'kg', performedAt: new Date('2026-12-08T18:10:00+02:00').toISOString(), performedOffsetMinutes: 120 },
    ] } },
    w2: { t1: { setEntries: [
      { setNumber: 1, weight: '75', reps: '9', unit: 'kg' },
    ] } },
  },
  sessions: [{ id: 'st1', weekKey: 'w1', startedAt: new Date('2026-12-08T18:00:00+02:00').toISOString(), day: 'Push' }],
};

const setX = (setNumber: number, weight: string, reps: string, extra: Partial<SetLogEntry> = {}): SetLogEntry =>
  ({ setNumber, weight, reps, unit: 'kg', ...extra });

// A window with every kind of dating in it at once: a warm-up, a session-dated set, a set written
// days after its session, and a set with no session at all.
const evidencePlan: WorkoutPlan = {
  ...plan,
  id: 'plan-evidence',
  exercises: [
    { id: 'x1', name: 'Barbell Bench Press', day: 'Push' },
    { id: 'x2', name: 'Seated Cable Row', day: 'Pull' },
    { id: 'x3', name: 'Exercise Nobody Reviewed', day: 'Push' },
    { id: 'x4', name: 'Mystery Chest Machine', day: 'Push' },
    { id: 'x5', name: 'Cable Thing Nobody Entered', day: 'Push' },
  ],
  exerciseLogs: {
    w1: { x1: { setEntries: [setX(1, '40', '10', { setType: 'warmup' }), setX(2, '80', '8'), setX(3, '80', '8')], updatedAt: day(6) } },
    w2: { x2: { setEntries: [setX(1, '60', '10')], updatedAt: day(3) } },
    w3: { x3: { setEntries: [setX(1, '50', '10')], updatedAt: day(25) } },
    w4: {
      x4: { setEntries: [setX(1, '60', '12'), setX(2, '60', '12'), setX(3, '60', '12')], updatedAt: day(6) },
      x5: { setEntries: [setX(1, '30', '15')], updatedAt: day(6) },
    },
  },
  sessions: [
    { id: 'sx1', weekKey: 'w1', startedAt: day(6), day: 'Push' },
    { id: 'sx2', weekKey: 'w2', startedAt: day(6), day: 'Pull' },
    { id: 'sx4', weekKey: 'w4', startedAt: day(6), day: 'Push' },
  ],
};

const EvidenceRow = () => {
  const { t } = useLang();
  const summary = aggregateMuscleFocus([evidencePlan], { now: new Date(NOW), windowDays: 30, index });
  return <MuscleSetChart summary={summary} windowLabel={t('anatomy.period30')} />;
};

// The map counts a set by the day it was performed. These fixtures carry only the day their row
// was written, so stamp that day onto each set instead of leaving it undated.
const withPerformed = <T extends Record<string, { setEntries: SetLogEntry[]; updatedAt?: string }>>(logs: T): T =>
  Object.fromEntries(Object.entries(logs).map(([key, row]) => [key, {
    ...row,
    setEntries: row.setEntries.map((entry) => ({ ...entry, performedAt: row.updatedAt, performedOffsetMinutes: 120 })),
  }])) as T;

// A month that reaches most of the body, so the map shows every state at once: muscles with a
// lot of work, muscles with a little, and muscles with none.
const anatomyPlan: WorkoutPlan = {
  ...plan,
  id: 'plan-anatomy',
  exercises: [
    { id: 'a1', name: 'Barbell Bench Press', day: 'Push' },
    { id: 'a2', name: 'Incline Dumbbell Press', day: 'Push' },
    { id: 'a3', name: 'Seated Cable Row', day: 'Pull' },
    { id: 'a4', name: 'Barbell Row', day: 'Pull' },
    { id: 'a5', name: 'Back Squat', day: 'Legs' },
    { id: 'a6', name: 'Leg Press', day: 'Legs' },
    { id: 'a7', name: 'Romanian Deadlift', day: 'Legs' },
    { id: 'a8', name: 'Leg Curl', day: 'Legs' },
    { id: 'a9', name: 'Hip Thrust', day: 'Legs' },
    { id: 'a10', name: 'Seated Calf Raise', day: 'Legs' },
    { id: 'a11', name: 'Cable Lateral Raise', day: 'Push' },
    { id: 'a12', name: 'Dumbbell Shoulder Press', day: 'Push' },
    { id: 'a13', name: 'Barbell Curl', day: 'Pull' },
    { id: 'a14', name: 'Cable Triceps Pushdown', day: 'Push' },
    { id: 'a15', name: 'Cable Crunch', day: 'Core' },
    { id: 'a16', name: 'Barbell Shrug', day: 'Pull' },
  ],
  exerciseLogs: {
    w1: withPerformed({
      a1: { setEntries: [set(1, '80', '8'), set(2, '80', '8'), set(3, '80', '7'), set(4, '75', '9'), set(5, '75', '8'), set(6, '75', '8')], updatedAt: day(6) },
      a2: { setEntries: [set(1, '30', '10'), set(2, '30', '10'), set(3, '30', '9'), set(4, '28', '10')], updatedAt: day(6) },
      a3: { setEntries: [set(1, '60', '10'), set(2, '60', '10'), set(3, '60', '9'), set(4, '60', '9'), set(5, '58', '10')], updatedAt: day(5) },
      a4: { setEntries: [set(1, '70', '8'), set(2, '70', '8'), set(3, '70', '7'), set(4, '65', '9')], updatedAt: day(5) },
      a5: { setEntries: [set(1, '100', '5'), set(2, '100', '5'), set(3, '100', '5'), set(4, '95', '6'), set(5, '95', '6'), set(6, '95', '5')], updatedAt: day(4) },
      a6: { setEntries: [set(1, '180', '10'), set(2, '180', '10'), set(3, '180', '9'), set(4, '180', '9')], updatedAt: day(4) },
      a7: { setEntries: [set(1, '90', '8'), set(2, '90', '8'), set(3, '90', '7'), set(4, '85', '9')], updatedAt: day(3) },
      a8: { setEntries: [set(1, '45', '12'), set(2, '45', '11'), set(3, '45', '10')], updatedAt: day(3) },
      a9: { setEntries: [set(1, '120', '10'), set(2, '120', '10'), set(3, '120', '9')], updatedAt: day(3) },
      a10: { setEntries: [set(1, '40', '15'), set(2, '40', '14'), set(3, '40', '14'), set(4, '40', '13')], updatedAt: day(3) },
      a11: { setEntries: [set(1, '12', '15'), set(2, '12', '15'), set(3, '12', '14'), set(4, '12', '13')], updatedAt: day(2) },
      a12: { setEntries: [set(1, '26', '10'), set(2, '26', '9'), set(3, '24', '10')], updatedAt: day(2) },
      a13: { setEntries: [set(1, '35', '10'), set(2, '35', '9'), set(3, '35', '9')], updatedAt: day(2) },
      a14: { setEntries: [set(1, '40', '12'), set(2, '40', '12'), set(3, '40', '11')], updatedAt: day(2) },
      a15: { setEntries: [set(1, '55', '12'), set(2, '55', '12'), set(3, '55', '11')], updatedAt: day(1) },
      a16: { setEntries: [set(1, '80', '12'), set(2, '80', '12'), set(3, '80', '11')], updatedAt: day(1) },
    }),
  },
  sessions: [{ id: 'sa', weekKey: 'w1', startedAt: day(6), day: 'Push' }],
};

const BodyMapWorked = () => {
  const week = aggregateMuscleFocus([anatomyPlan], { now: new Date(NOW), windowDays: 7, index });
  const month = aggregateMuscleFocus([anatomyPlan], { now: new Date(NOW), windowDays: 30, index });
  return <MuscleFocusCard week={week} month={month} initialPeriod={30} initialSelected="chest" />;
};

const BodyMapEmpty = () => {
  const none = aggregateMuscleFocus([], { now: new Date(NOW), windowDays: 30, index });
  return <MuscleFocusCard week={none} month={none} initialPeriod={30} />;
};

const ChartRow = () => {
  const { t } = useLang();
  const summary = aggregateMuscleFocus([chartPlan], { now: new Date(NOW), windowDays: 30, index });
  return (
    <div className="space-y-2">
      <MuscleSetChart summary={summary} windowLabel={t('anatomy.period30')} />
      <MuscleSetChart summary={null} windowLabel={t('anatomy.period7')} />
    </div>
  );
};

const MEASURE_HISTORY: MeasurementEntry[] = [
  { id: 'm1', date: '2026-11-15', unit: 'cm', values: { waist: 86.5, chest: 104, arm: 36 } },
  { id: 'm2', date: '2026-12-01', unit: 'cm', values: { waist: 85, chest: 103.5 }, note: 'Morning, before eating' },
  { id: 'm3', date: '2026-12-08', unit: 'cm', values: { waist: 84.5, arm: 36.5, calf: 38 } },
];

const MeasureRow = ({ refuse = false }: { refuse?: boolean }) => {
  const [entries, setEntries] = React.useState(MEASURE_HISTORY);
  const [unit, setUnit] = React.useState<'cm' | 'in'>('cm');
  return (
    <MeasurementsSection
      entries={entries}
      unit={unit}
      todayISO="2026-12-13"
      onChangeUnit={setUnit}
      onSave={async (next) => {
        if (refuse) return { ok: false };
        setEntries(next);
        return { ok: true };
      }}
      onDelete={(id) => setEntries(entries.filter((row) => row.id !== id))}
    />
  );
};

const streakSet = (local: string, overrides: Partial<SetLogEntry> = {}): SetLogEntry => ({
  setNumber: 1, weight: '80', reps: '8', unit: 'kg',
  performedAt: new Date(`${local}+02:00`).toISOString(), ...overrides,
});
const STREAK_SCAN = scanDays({
  w1: { e1: { setEntries: [
    streakSet('2026-12-09T18:00:00'), streakSet('2026-12-10T18:00:00'),
    streakSet('2026-12-11T18:00:00'), streakSet('2026-12-11T18:10:00', { setType: 'drop' }),
    streakSet('2026-12-12T18:00:00', { setType: 'warmup', weight: '40' }),
    streakSet('2026-12-12T18:05:00'), streakSet('2026-12-13T09:00:00'),
    { setNumber: 9, weight: '100', reps: '5', unit: 'kg' },
    streakSet('2026-11-30T18:00:00'),
  ] } },
}, 120);
const EMPTY_SCAN = scanDays({ w1: { e1: { setEntries: [streakSet('2026-11-02T18:00:00')] } } }, 120);

// The streak with work from outside the plan in it: the plan covers 11 and 12 December, and a free
// session covers 13. The same day is then recorded with every set failing the check.
const FREE_STREAK_PLAN = {
  w1: { e1: { setEntries: [streakSet('2026-12-11T18:00:00'), streakSet('2026-12-12T18:00:00')] } },
};
const freeStreakSession = (id: string, excludedReason?: 'reps'): FreeSession => ({
  id, date: '2026-12-13',
  exercises: [{
    id: 'e1', name: 'Bench Press', catalogueId: 'ex.barbell-bench-press',
    sets: [{ setNumber: 1, weight: '80', reps: '8', unit: 'kg', ...(excludedReason ? { excludedReason } : {}) }],
  }],
});
const FREE_STREAK_SCAN = freeDayScan([freeStreakSession('streak-free')], {
  planLogs: FREE_STREAK_PLAN, offsetMinutes: 120, unit: 'kg', countsForStreak: true,
});
const FREE_FAILED_SCAN = freeDayScan([freeStreakSession('streak-failed', 'reps')], {
  planLogs: FREE_STREAK_PLAN, offsetMinutes: 120, unit: 'kg', countsForStreak: true,
});

const FREE_CATALOGUE = [
  { id: 'ex.barbell-bench-press', name: 'Bench Press' },
  { id: 'ex.barbell-row', name: 'Barbell Row' },
  { id: 'ex.back-squat', name: 'Back Squat' },
];
const freeSeed = (): FreeSession => ({
  ...newSession('2026-12-13', 1765620000000, 'Push day'),
  startedAt: '2026-12-13T17:00:00+02:00',
  exercises: [
    { id: 'fse-1', name: 'Bench Press', catalogueId: 'ex.barbell-bench-press', sets: [
      { setNumber: 1, weight: '40', reps: '10', unit: 'kg', setType: 'warmup' },
      { setNumber: 2, weight: '80', reps: '8', unit: 'kg' },
    ] },
    { id: 'fse-2', name: 'Mystery Chest Machine', sets: [{ setNumber: 1, weight: '60', reps: '12', unit: 'kg' }] },
  ],
});

const FreeRow = ({ refuse = false, counts = true, dayAlreadyTrained = false, empty = false }: { refuse?: boolean; counts?: boolean; dayAlreadyTrained?: boolean; empty?: boolean }) => {
  const [session, setSession] = React.useState<FreeSession>(empty ? newSession('2026-12-13', 1765620000000) : freeSeed());
  return (
    <FreeSessionCard
      session={session}
      todayISO="2026-12-13"
      unit="kg"
      catalogue={FREE_CATALOGUE}
      match={(name) => FREE_CATALOGUE.find((entry) => entry.name.toLowerCase().startsWith(name.toLowerCase()) && name.trim().length > 2) || null}
      onChange={setSession}
      streak={{ counts, dayAlreadyTrained }}
      writer={fakeWriter({ fail: refuse })}
    />
  );
};

const LIST_FIXTURE: FreeSession[] = [
  {
    id: 'fs-13-a', date: '2026-12-13', title: 'Push day',
    startedAt: '2026-12-13T17:00:00+02:00', endedAt: '2026-12-13T18:05:00+02:00',
    exercises: [
      { id: 'fse-1', name: 'Bench Press', catalogueId: 'ex.barbell-bench-press', sets: [
        { setNumber: 1, weight: '40', reps: '10', unit: 'kg', setType: 'warmup' },
        { setNumber: 2, weight: '80', reps: '8', unit: 'kg' },
        { setNumber: 3, weight: '82.5', reps: '6', unit: 'kg' },
      ] },
      { id: 'fse-2', name: 'Mystery Chest Machine', sets: [{ setNumber: 1, weight: '60', reps: '12', unit: 'kg' }] },
    ],
  },
  {
    id: 'fs-13-b', date: '2026-12-13', startedAt: '2026-12-13T09:00:00+02:00',
    exercises: [{ id: 'fse-3', name: 'Back Squat', catalogueId: 'ex.back-squat', sets: [
      { setNumber: 1, weight: '100', reps: '5', unit: 'kg' },
      { setNumber: 2, weight: '', reps: '', unit: 'kg' },
    ] }],
  },
];

const BODY_MAP_ONLY = new URLSearchParams(window.location.search).get('only') === 'bodymap';

const BodyMapOnly = () => (
  <div className="min-h-screen bg-neutral-950 p-4 space-y-5 text-white">
    <Card title="Body map · a month across the body, with one muscle picked">
      <BodyMapWorked />
    </Card>
    <Card title="Body map · a window with nothing in it">
      <BodyMapEmpty />
    </Card>
  </div>
);

const FullHarness = () => (
  <div className="min-h-screen bg-neutral-950 p-4 space-y-5 text-white">
    <Card title="Incline dumbbell press · history">
      <ExerciseRecordsCard records={incline} unit="kg" />
    </Card>
    <Card title="Same card · set just saved as a new PR">
      <ExerciseRecordsCard records={incline} unit="kg" record={record} />
    </Card>
    <Card title="Cable lateral raise · only sets above 12 reps">
      <ExerciseRecordsCard records={lateral} unit="kg" />
    </Card>
    <Card title="Exercise the catalogue has never seen">
      <ExerciseRecordsCard unmatched unit="kg" />
    </Card>
    <Card title="Set types · tap the set number">
      <SetTypeRow />
    </Card>
    <Card title="Superset · where you are and what is next">
      <SupersetRow />
    </Card>
    <Card title="One set row · weight, reps, set number and type">
      <SetRows />
    </Card>
    <Card title="Plates · barbell only · 100 kg, then a weight that cannot be loaded">
      <PlateCalculator targetKg={100} source="editing" />
      <PlateCalculator targetKg={101} source="thisWeek" />
    </Card>
    <Card title="Body map · a month across the body, with one muscle picked">
      <BodyMapWorked />
    </Card>
    <Card title="Body map · a window with nothing in it">
      <BodyMapEmpty />
    </Card>
    <Card title="Sets per muscle · with work, then an empty window">
      <ChartRow />
    </Card>
    <Card title="Sets per muscle · what the numbers are made of">
      <EvidenceRow />
    </Card>
    <Card title="Progress tab · the weekly bars, with a warm-up and a set with no place in time">
      <ProgressTrends plan={tabPlan} />
    </Card>
    <Card title="Progress overview · the map says which plans it counts">
      <ProgressOverviewCard />
    </Card>
    <Card title="Sessions · a forgotten session is capped, and ending one asks first">
      <SessionsCard />
    </Card>
    <Card title="Progress section · window picker and chart">
      <MuscleSetsSection plans={[chartPlan]} now={new Date(NOW)} />
    </Card>
    <Card title="The final pair · the recording card and the day's list, on one screen">
      <div className="space-y-3">
        <FreeRow />
        <FreeSessionList sessions={LIST_FIXTURE} day="2026-12-13" unit="kg" />
      </div>
    </Card>
    <Card title="Logged on this day · two workouts, one with a warm-up and one unfinished set">
      <FreeSessionList sessions={LIST_FIXTURE} day="2026-12-13" unit="kg" onDelete={() => true} />
    </Card>
    <Card title="Logged on this day · nothing on this day renders nothing">
      <FreeSessionList sessions={LIST_FIXTURE} day="2026-12-14" unit="kg" />
    </Card>
    <Card title="Workout outside the plan · nothing added yet">
      <FreeRow empty />
    </Card>
    <Card title="Workout outside the plan · one matched exercise, one the catalogue does not know">
      <FreeRow />
    </Card>
    <Card title="Workout outside the plan · the day already has plan work">
      <FreeRow dayAlreadyTrained />
    </Card>
    <Card title="Workout outside the plan · not counted for the streak">
      <FreeRow counts={false} />
    </Card>
    <Card title="Workout outside the plan · the write is refused">
      <FreeRow refuse />
    </Card>
    <Card title="Body measurements · history, latest, and a number that is refused">
      <MeasureRow />
    </Card>
    <Card title="Body measurements · the write is refused, so nothing says saved">
      <MeasureRow refuse />
    </Card>
    <Card title="Streak and month · with an undated imported set and a warm-up">
      <StreakMonthCard scan={STREAK_SCAN} todayISO="2026-12-13" month="2026-12" />
    </Card>
    <Card title="Streak and month · a month with no work in it">
      <StreakMonthCard scan={EMPTY_SCAN} todayISO="2026-12-13" month="2026-12" />
    </Card>
    <Card title="Streak · plan work on 11 and 12, a free session on 13 (the run crosses it)">
      <StreakMonthCard scan={FREE_STREAK_SCAN} todayISO="2026-12-13" month="2026-12" />
    </Card>
    <Card title="Streak · the same free session with every set failing the check (the run stops)">
      <StreakMonthCard scan={FREE_FAILED_SCAN} todayISO="2026-12-13" month="2026-12" />
    </Card>
    <Card title="Admin panel · the section sidebar">
      <div className="h-[620px] overflow-hidden rounded-xl border border-white/10">
        <AdminPanel userAccounts={ADMIN_FIXTURE_USERS} adminSettings={[]} onLogout={() => {}} />
      </div>
    </Card>
    <Card title="Packages and entitlements · the reworked section">
      <PackagesCard />
    </Card>
    <Card title="Packages and entitlements · the package editor in a dialog">
      <PackagesCard />
    </Card>
  </div>
);

const App = () => (BODY_MAP_ONLY ? <BodyMapOnly /> : <FullHarness />);

const EnsureConfig: React.FC = () => {
  useEnsureEntitlements();
  return null;
};

const ProgressOverviewCard: React.FC = () => {
  const [period, setPeriod] = React.useState<7 | 30>(7);
  const week = aggregateMuscleFocus([chartPlan], { now: new Date(NOW), windowDays: 7, index });
  const month = aggregateMuscleFocus([chartPlan], { now: new Date(NOW), windowDays: 30, index });
  return (
    <ProgressOverview
      summary={period === 7 ? week : month}
      period={period}
      onPeriodChange={setPeriod}
      loggedWeeks={2}
    />
  );
};

/** A session left open since 19 Dec, and one that was finished properly. */
const SESSIONS_PLAN = {
  ...tabPlan,
  sessions: [
    { id: 'sess-open', weekKey: 'week-1', startedAt: '2026-12-19T09:00:00.000Z', day: 'Day 1 - Torso A' },
    { id: 'sess-done', weekKey: 'week-1', startedAt: '2026-12-18T17:00:00.000Z', endedAt: '2026-12-18T18:05:00.000Z', day: 'Day 1 - Torso A' },
  ],
} as unknown as WorkoutPlan;

const SessionsCard: React.FC = () => {
  const [armed, setArmed] = React.useState(true);
  const open = SESSIONS_PLAN.sessions![0];
  return (
    <div className="space-y-3">
      <SessionFinishControl
        session={open}
        now={Date.now()}
        armed={armed}
        onArm={() => setArmed(true)}
        onCancel={() => setArmed(false)}
        onConfirm={() => setArmed(false)}
        buttonClass="inline-flex items-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-500 px-3 py-2 text-xs font-bold text-white cursor-pointer"
      />
      <SessionList plan={SESSIONS_PLAN} />
    </div>
  );
};

const PackagesCard: React.FC = () => {
  const { lang } = useLang();
  return (
    <EntitlementStoreProvider>
      <EnsureConfig />
      <EntitlementPackagesPanel
        lang={lang}
        config={PACKAGE_FIXTURE}
        saving={false}
        onSave={() => {}}
        members={ADMIN_MEMBERS}
      />
    </EntitlementStoreProvider>
  );
};

createRoot(document.getElementById('root')!).render(
  <LangProvider>
    <App />
  </LangProvider>,
);
