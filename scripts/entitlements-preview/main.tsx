/**
 * Proof entry for the admin packages screen.
 *
 * Renders the real `EntitlementPackagesPanel` with sample packages and members, so a
 * screenshot shows the shipped markup rather than a mock-up. Nothing here ships.
 */
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LangProvider } from '../../src/lib/lang';
import { EntitlementPackagesPanel } from '../../src/components/admin/EntitlementPackagesPanel';
import { EntitlementReviewPanel } from '../../src/components/admin/EntitlementReviewPanel';
import { normalizeEntitlementConfig } from '../../src/lib/entitlements';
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
      overrides: { chartsMax: 1, referenceEnabled: false },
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
    salma: { packageId: 'pro', updatedBy: 'ebrahim', updatedAt: iso(-5) },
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

const Scenario = () => {
  const [config, setConfig] = useState(sampleConfig);
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const panel = scenario();
  return (
    <div style={{ background: '#0a0a0a', minHeight: '100vh', padding: 12 }}>
      {panel !== 'review' ? (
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
      {panel !== 'packages' ? (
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

createRoot(document.getElementById('root')!).render(
  <LangProvider>
    <Scenario />
  </LangProvider>,
);
