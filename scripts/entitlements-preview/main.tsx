/**
 * Proof entry for the admin packages screen.
 *
 * Renders the real `EntitlementPackagesPanel` with sample packages and members, so a
 * screenshot shows the shipped markup rather than a mock-up. Nothing here ships.
 */
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LangProvider } from '../../src/lib/lang';
import { EntitlementPackagesPanel } from '../../src/components/admin/EntitlementPackagesPanel';
import { EntitlementReviewPanel } from '../../src/components/admin/EntitlementReviewPanel';
import { SecurityLogsDashboard } from '../../src/components/SecurityLogsDashboard';
import ProgressOverview from '../../src/components/gym/progress/ProgressOverview';
import { aggregateMuscleFocus } from '../../src/lib/exerciseCatalog/aggregate';
import { buildCatalog } from '../../src/lib/exerciseCatalog/catalog';
import { SEED_CATALOG } from '../../src/lib/exerciseCatalog/catalog.seed';
import type { ExerciseLogEntry, SetLogEntry, WorkoutPlan } from '../../src/types';
import type { UserActivityLog } from '../../src/types';
import { normalizeEntitlementConfig } from '../../src/lib/entitlements';
import { SubscriptionLedgerPanel } from '../../src/components/admin/SubscriptionLedgerPanel';
import { applySubscriptionAction, SubscriptionAction } from '../../src/lib/subscriptionLedger';
import type { AuditEntry } from '../../src/lib/entitlementReview';
import '../../src/index.css';

/**
 * Which panel the shot is of: 'packages' (default), 'review', or 'both'.
 * The review shot passes a fixed clock so "in 3 days" is the same on every run.
 */
const scenario = (): string => (window as any).__PREVIEW_SCENARIO?.panel || 'packages';
const previewLang = (): 'ar' | 'en' =>
  localStorage.getItem('love_app_lang') === 'en' ? 'en' : 'ar';
const REVIEW_NOW = new Date('2026-12-20T09:00:00.000Z');
const iso = (days: number) => new Date(REVIEW_NOW.getTime() + days * 86_400_000).toISOString();

const reviewConfig = normalizeEntitlementConfig({
  version: 12,
  defaultPackageId: 'classic',
  globalDisabled: [],
  packages: [
    {
      id: 'classic',
      nameEn: 'Classic',
      nameAr: 'كلاسيك',
      charts: { mode: 'list', allowed: ['volume'], max: 1 },
      themes: { mode: 'list', allowed: ['volt'] },
      bot: {
        enabled: true,
        commands: ['workout', 'water'],
        dailyMessages: 10,
        dataScope: 'summary',
        memberSend: { enabled: false, perDay: 0 },
        notifications: { water: true, workout: false },
      },
      anatomy: { enabled: true, maxRegions: 2 },
      reference: { enabled: true, maxRegions: 2, maxExercisesPerMuscle: 3, maxVideosPerExercise: 1 },
    },
    {
      id: 'pro',
      nameEn: 'Pro',
      nameAr: 'برو',
      charts: { mode: 'all', allowed: ['volume', 'topSet'], max: null },
      themes: { mode: 'all', allowed: ['volt', 'calm', 'scoreboard', 'poster', 'current'] },
      bot: {
        enabled: true,
        commands: ['workout', 'progress', 'pdf', 'excel', 'water'],
        dailyMessages: null,
        dataScope: 'full',
        memberSend: { enabled: true, perDay: null },
        notifications: { water: true, workout: true },
      },
      anatomy: { enabled: true, maxRegions: null },
      reference: { enabled: true, maxRegions: null, maxExercisesPerMuscle: null, maxVideosPerExercise: 2 },
    },
  ],
  assignments: {
    hassan: {
      packageId: 'pro',
      // The exception carries its own end date, shorter than the subscription's.
      overrides: { chartsMax: 1, referenceEnabled: false, expiresAt: iso(10) },
      updatedBy: 'ebrahim',
      updatedAt: iso(-3),
      expiresAt: iso(20),
    },
    mariem: {
      packageId: 'pro',
      overrides: { botDailyMessages: 50 },
      updatedBy: 'ebrahim',
      updatedAt: iso(-40),
      startsAt: iso(-70),
      expiresAt: iso(-2),
    },
    ehab: { packageId: 'classic', updatedBy: 'ebrahim', updatedAt: iso(-10), expiresAt: iso(3) },
    // Ends later today: still in force, flagged as ending today.
    adel: { packageId: 'classic', updatedBy: 'ebrahim', updatedAt: iso(-1), expiresAt: new Date(REVIEW_NOW.getTime() + 3 * 3_600_000).toISOString() },
    // The exception reached its own end date while the subscription still runs.
    salma: {
      packageId: 'pro',
      overrides: { chartsMax: 2, expiresAt: iso(-1) },
      updatedBy: 'ebrahim',
      updatedAt: iso(-5),
      expiresAt: iso(25),
    },
  },
});

const reviewLog: AuditEntry[] = [
  {
    id: 'log_3',
    username: 'ebrahim',
    action: 'entitlement.assign',
    details: JSON.stringify({
      member: 'hassan',
      changes: [
        { field: 'chartsMax', before: 'no cap', after: '1' },
        { field: 'referenceEnabled', before: 'on', after: 'off' },
      ],
    }),
    timestamp: iso(-3),
  },
  {
    id: 'log_2',
    username: 'ebrahim',
    action: 'entitlement.assign',
    details: JSON.stringify({
      member: 'mariem',
      changes: [{ field: 'botDailyMessages', before: '20', after: '50' }],
    }),
    timestamp: iso(-40),
  },
  {
    id: 'log_1',
    username: 'ebrahim',
    action: 'entitlement.packages',
    details: JSON.stringify({
      member: null,
      changes: [{ field: 'package:pro', before: 'charts=volume, themes=volt', after: 'charts=all, themes=all' }],
    }),
    timestamp: iso(-45),
  },
];

const sampleConfig = normalizeEntitlementConfig({
  version: 4,
  defaultPackageId: 'starter',
  globalDisabled: [],
  packages: [
    {
      id: 'starter',
      nameEn: 'Starter',
      nameAr: 'ستارتر',
      charts: { mode: 'list', allowed: ['volume'], max: 1 },
      themes: { mode: 'list', allowed: ['volt', 'calm'] },
      bot: {
        enabled: true,
        commands: ['workout', 'water'],
        dailyMessages: 3,
        dataScope: 'summary',
        memberSend: { enabled: true, perDay: 2 },
        notifications: { water: true, workout: false },
      },
      anatomy: { enabled: true, maxRegions: 2 },
      reference: { enabled: false, maxRegions: null, maxExercisesPerMuscle: null, maxVideosPerExercise: null },
    },
    {
      id: 'pro',
      nameEn: 'Pro',
      nameAr: 'برو',
      charts: { mode: 'all', allowed: ['volume', 'topSet'], max: null },
      themes: { mode: 'all', allowed: ['volt', 'calm', 'scoreboard', 'poster', 'current'] },
      bot: {
        enabled: true,
        commands: ['workout', 'progress', 'pdf', 'excel', 'water'],
        dailyMessages: null,
        dataScope: 'full',
        memberSend: { enabled: true, perDay: null },
        notifications: { water: true, workout: true },
      },
      anatomy: { enabled: true, maxRegions: null },
      reference: { enabled: true, maxRegions: 4, maxExercisesPerMuscle: 3, maxVideosPerExercise: 1 },
    },
  ],
  assignments: {
    hassan: { packageId: 'starter' },
    mariem: { packageId: 'pro' },
    ehab: { packageId: 'starter', overrides: { charts: true } },
  },
});

const sampleMembers = [
  { username: 'hassan', displayName: 'حسن' },
  { username: 'mariem', displayName: 'مريم' },
  { username: 'ehab', displayName: 'إيهاب' },
  { username: 'nour', displayName: 'نور' },
  { username: 'adel', displayName: 'عادل' },
  { username: 'salma', displayName: 'سلمى' },
];

/**
 * The ledger's sample: one member in each state the table has to show, and a history
 * with two renewals on one of them so the "renewed 2×" chip is visible.
 */
const ledgerConfig = normalizeEntitlementConfig({
  ...sampleConfig,
  version: 9,
  assignments: {
    hassan: { packageId: 'pro', startsAt: iso(-60), expiresAt: iso(30), updatedBy: 'ebrahim', updatedAt: iso(-1) },
    mariem: { packageId: 'pro', startsAt: iso(-90), expiresAt: iso(1), updatedBy: 'ebrahim', updatedAt: iso(-30) },
    ehab: { packageId: 'starter', startsAt: iso(-40), expiresAt: iso(-5), updatedBy: 'ebrahim', updatedAt: iso(-40) },
    nour: {
      packageId: 'pro',
      startsAt: iso(-20),
      expiresAt: iso(20),
      stoppedAt: iso(-2),
      stoppedBy: 'ebrahim',
      stopReason: 'سافر ومش بيروح',
      updatedBy: 'ebrahim',
      updatedAt: iso(-2),
    },
    adel: { packageId: 'starter', startsAt: iso(-10), expiresAt: '2026-12-20T23:59:59.999Z', updatedBy: 'ebrahim', updatedAt: iso(-10) },
  },
});

const ledgerLog: AuditEntry[] = [
  {
    id: 'll_3',
    username: 'ebrahim',
    action: 'entitlement.assign',
    details: JSON.stringify({
      member: 'hassan',
      changes: [{ field: 'expiresAt', before: iso(-5), after: iso(30) }],
    }),
    timestamp: iso(-1),
  },
  {
    id: 'll_2',
    username: 'ebrahim',
    action: 'entitlement.assign',
    details: JSON.stringify({
      member: 'hassan',
      changes: [{ field: 'expiresAt', before: iso(-40), after: iso(-5) }],
    }),
    timestamp: iso(-40),
  },
  {
    id: 'll_1',
    username: 'ebrahim',
    action: 'entitlement.assign',
    details: JSON.stringify({
      member: 'nour',
      changes: [
        { field: 'stoppedAt', before: 'not set', after: iso(-2) },
        { field: 'stoppedBy', before: 'not set', after: 'ebrahim' },
        { field: 'stopReason', before: 'not set', after: 'سافر ومش بيروح' },
      ],
    }),
    timestamp: iso(-2),
  },
];

/**
 * Security-logs scenarios. The rows are shaped exactly like the ones the app writes:
 * a simulated test row, a row whose "IP" field holds the site host, and real sign-ins.
 */
const securityLogs = (kind: 'simulated' | 'empty'): UserActivityLog[] => {
  const base = Date.parse('2026-12-19T13:00:00.000Z');
  const at = (minutes: number) => new Date(base + minutes * 60_000).toISOString();
  const rows: UserActivityLog[] = [
    { id: 'log-1', username: 'instinct', action: 'login_success', details: 'Member sign-in. IP: 197.38.12.9', timestamp: at(0) },
    { id: 'log-2', username: 'instinct', action: 'logout', details: 'Signed out', timestamp: at(35) },
  ];
  if (kind === 'simulated') {
    rows.push(
      {
        id: 'log-3',
        username: 'Intruder_Probe',
        action: 'security_simulated_event',
        details: 'SIMULATED test event (not a real sign-in). Failed login password attempt (4/5). IP: 203.0.113.44 | Written 03:42 local time',
        timestamp: '2026-12-19T03:42:00.000Z',
      },
      {
        id: 'log-4',
        username: 'instinct',
        action: 'security_login_attempt',
        details: 'Failed login password attempt (1/5). IP: e-gymworkout.vercel.app',
        timestamp: at(120),
      }
    );
  }
  return rows;
};


/**
 * The Progress tab in the three states the member's model distinguishes:
 *   imported only  - a sheet was uploaded, nothing was logged in the app;
 *   logged only    - everything was logged in the app, at its real time;
 *   both           - imported history beside work logged in the app.
 * The same aggregate the app calls produces every number here.
 */
const PROGRESS_NOW = '2026-12-19T12:00:00.000Z';
const progressIndex = buildCatalog(SEED_CATALOG);
const daysAgo = (days: number, hour = 18) =>
  new Date(Date.parse(PROGRESS_NOW) - days * 86_400_000 + (hour - 12) * 3_600_000).toISOString();

const pSet = (weight: string, reps: string, performedAt?: string): SetLogEntry => ({
  setNumber: 1, weight, unit: 'kg', reps, rpe: '', rir: '', ...(performedAt ? { performedAt } : {}),
});
const pEntry = (sets: SetLogEntry[], updatedAt: string): ExerciseLogEntry => ({
  sets: String(sets.length), weight: sets[0]?.weight || '', unit: 'kg', reps: sets[0]?.reps || '',
  setEntries: sets, updatedAt,
});
const progressPlan = (over: Partial<WorkoutPlan>): WorkoutPlan => ({
  id: 'plan-preview', ownerUsername: 'instinct', title: 'Workout Sheet', weeks: 8,
  exercises: [
    { id: 'ex-bench', name: 'Barbell Bench Press', day: 'DAY 1 — TORSO A', sets: '3', reps: '8' },
    { id: 'ex-squat', name: 'Full-Depth Back Squat', day: 'DAY 4 — LIMBS B', sets: '4', reps: '8' },
  ],
  createdBy: 'coach', createdAt: '2026-11-21T18:34:01.417Z',
  ...over,
} as WorkoutPlan);

const importedOnly = progressPlan({
  exerciseLogs: {
    w1: { 'ex-bench': pEntry([pSet('80', '8'), pSet('80', '7'), pSet('80', '6')], '2026-11-25T20:00:00.000Z') },
    w2: { 'ex-squat': pEntry([pSet('120', '8'), pSet('120', '8'), pSet('120', '7'), pSet('120', '6')], '2026-12-02T20:00:00.000Z') },
  },
});
const loggedOnly = progressPlan({
  sessions: [
    { id: 's1', weekKey: 'w7', day: 'DAY 1 — TORSO A', startedAt: daysAgo(2), endedAt: daysAgo(2, 19) } as any,
    { id: 's2', weekKey: 'w8', day: 'DAY 4 — LIMBS B', startedAt: daysAgo(9), endedAt: daysAgo(9, 19) } as any,
  ],
  exerciseLogs: {
    w7: { 'ex-bench': pEntry([pSet('85', '8', daysAgo(2)), pSet('85', '8', daysAgo(2)), pSet('85', '6', daysAgo(2))], daysAgo(2)) },
    w8: { 'ex-squat': pEntry([pSet('125', '8', daysAgo(9)), pSet('125', '7', daysAgo(9))], daysAgo(9)) },
  },
});
const both = progressPlan({
  sessions: [
    { id: 's3', weekKey: 'w8', day: 'DAY 1 — TORSO A', startedAt: daysAgo(3), endedAt: daysAgo(3, 19) } as any,
  ],
  exerciseLogs: {
    w1: { 'ex-bench': pEntry([pSet('80', '8'), pSet('80', '7')], '2026-11-25T20:00:00.000Z') },
    w2: { 'ex-squat': pEntry([pSet('120', '8'), pSet('120', '8')], '2026-12-02T20:00:00.000Z') },
    w8: { 'ex-bench': pEntry([pSet('90', '6', daysAgo(3)), pSet('90', '5', daysAgo(3))], daysAgo(3)) },
  },
});

const ProgressScenario: React.FC = () => {
  const states: Array<[string, WorkoutPlan]> = [
    ['Imported only (nothing logged in the app)', importedOnly],
    ['Logged only (sessions logged in the app)', loggedOnly],
    ['Both (imported history plus logged sessions)', both],
  ];
  return (
    <div style={{ background: '#0a0a0a', minHeight: '100vh', padding: 12, display: 'grid', gap: 16 }}>
      {states.map(([label, plan]) => (
        <div key={label} style={{ display: 'grid', gap: 8 }}>
          <div style={{ color: '#e5e5e5', fontFamily: 'monospace', fontSize: 12 }}>{label}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            {[7, 30].map((period) => (
              <ProgressOverview
                key={period}
                summary={aggregateMuscleFocus([plan], {
                  now: PROGRESS_NOW, windowDays: period, index: progressIndex,
                })}
                period={period as 7 | 30}
                onPeriodChange={() => {}}
                loggedWeeks={0}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
};

const SecurityScenario: React.FC<{ kind: 'simulated' | 'empty' }> = ({ kind }) => (
  <div style={{ background: '#0a0a0a', minHeight: '100vh', padding: 12 }}>
    <SecurityLogsDashboard activityLogs={securityLogs(kind)} defaultCollapsed={false} />
  </div>
);

const Scenario = () => {
  const [config, setConfig] = useState(sampleConfig);
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const panel = scenario();
  // A shot can name the member whose exception block is open, so the date field is on
  // screen instead of behind a click.
  useEffect(() => {
    const key = (window as any).__PREVIEW_SCENARIO?.openMember;
    if (!key) return;
    const button = document.querySelector(`[data-testid="member-${key}"] button`) as HTMLButtonElement | null;
    button?.click();
  }, []);
  return (
    <div style={{ background: '#0a0a0a', minHeight: '100vh', padding: 12 }}>
      {panel !== 'review' && panel !== 'ledger' ? (
        <EntitlementPackagesPanel
          config={config}
          members={sampleMembers}
          lang={previewLang()}
          status={status}
          onSave={(next) => {
            setConfig(next);
            setStatus({ kind: 'ok', text: 'اتحفظت الباقات. القرار الجديد بيتطبق على السيرفر والبوت فورًا.' });
          }}
        />
      ) : null}
      {panel === 'ledger' ? (
        <SubscriptionLedgerPanel
          config={ledgerConfig}
          members={sampleMembers}
          log={ledgerLog}
          lang={previewLang()}
          now={REVIEW_NOW}
          status={status}
          onAction={(username, action: SubscriptionAction, options) => {
            const applied = applySubscriptionAction(ledgerConfig, username, {
              action,
              months: options?.months,
              reason: options?.reason,
              actor: 'ebrahim',
              now: REVIEW_NOW,
            });
            setStatus(
              applied.ok
                ? { kind: 'ok', text: `${username}: ${applied.summary}` }
                : { kind: 'error', text: applied.error || 'refused' }
            );
          }}
        />
      ) : null}
      {panel !== 'packages' && panel !== 'ledger' ? (
        <div style={{ marginTop: panel === 'both' ? 18 : 0 }}>
          <EntitlementReviewPanel
            config={reviewConfig}
            log={reviewLog}
            members={sampleMembers}
            lang={previewLang()}
            now={REVIEW_NOW}
            onDeleteLogEntry={() => {}}
          />
        </div>
      ) : null}
    </div>
  );
};

const securityKind = (window as any).__PREVIEW_SCENARIO?.security as 'simulated' | 'empty' | undefined;
const progressPreview = (window as any).__PREVIEW_SCENARIO?.progress === true;

createRoot(document.getElementById('root')!).render(
  <LangProvider>
    {progressPreview ? <ProgressScenario /> : securityKind ? <SecurityScenario kind={securityKind} /> : <Scenario />}
  </LangProvider>,
);
