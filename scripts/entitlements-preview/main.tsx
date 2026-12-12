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
import { normalizeEntitlementConfig } from '../../src/lib/entitlements';
import '../../src/index.css';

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
  return (
    <div style={{ background: '#0a0a0a', minHeight: '100vh', padding: 12 }}>
      <EntitlementPackagesPanel
        config={config}
        members={sampleMembers}
        lang="ar"
        status={status}
        onSave={(next) => {
          setConfig(next);
          setStatus({ kind: 'ok', text: 'اتحفظت الباقات. القرار الجديد بيتطبق على السيرفر والبوت فورًا.' });
        }}
      />
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <LangProvider>
    <Scenario />
  </LangProvider>,
);
