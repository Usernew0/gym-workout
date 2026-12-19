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
        details: 'SIMULATED test event (not a real sign-in). Failed login password attempt (4/5). IP: 203.0.113.44 | Late-night / Unusual Hour (03:42)',
        timestamp: at(90),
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
          />
        </div>
      ) : null}
    </div>
  );
};

const securityKind = (window as any).__PREVIEW_SCENARIO?.security as 'simulated' | 'empty' | undefined;

createRoot(document.getElementById('root')!).render(
  <LangProvider>
    {securityKind ? <SecurityScenario kind={securityKind} /> : <Scenario />}
  </LangProvider>,
);
