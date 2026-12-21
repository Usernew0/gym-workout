/**
 * Visual proof for the two findings that can be rendered on their own: the unusual-hours band
 * (finding 6) and the export that now says what it wrote (finding 8).
 *
 * Real components, fixture rows, no member data, not part of the app bundle.
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { LangProvider } from '../../src/lib/lang';
import { LANG_STORAGE_KEY, strings } from '../../src/lib/i18n';
import { SecurityLogsDashboard } from '../../src/components/SecurityLogsDashboard';
import { PlanExportControl } from '../../src/components/gym/PlanExportControl';
import type { WorkoutPlan } from '../../src/types';

if (location.hash.toLowerCase().includes('ar')) localStorage.setItem(LANG_STORAGE_KEY, 'ar');
/* The band the admin set. The caption has to follow it, not a fixed string. */
localStorage.setItem('admin_unusual_hours', JSON.stringify({ from: 21, to: 23 }));

const LOGS = [
  { id: 'l1', username: 'ebrahim', action: 'security_login_success', details: 'Sign-in verified. IP: 102.46.103.152', timestamp: '2026-12-21T21:30:00+02:00' },
  { id: 'l2', username: 'ebrahim', action: 'login', details: 'Signed in from the admin panel', timestamp: '2026-12-21T12:05:00+02:00' },
  { id: 'l3', username: 'instinct', action: 'user_synced', details: 'Synchronized account "instinct" to Firestore.', timestamp: '2026-12-21T11:40:00+02:00' },
  { id: 'l4', username: 'ebrahim', action: 'all_users_synced', details: 'Synchronized all 2 user accounts to Firestore.', timestamp: '2026-12-21T11:39:00+02:00' },
  { id: 'l5', username: 'ebrahim', action: 'security_failed_login', details: 'Failed login password attempt (2/5). IP: 41.233.19.45', timestamp: '2026-12-21T22:10:00+02:00' },
  { id: 'l6', username: 'ebrahim', action: 'logout', details: 'Signed out', timestamp: '2026-12-20T19:00:00+02:00' },
];

const PLAN = {
  id: 'p1', title: 'TORSO A · 8 أسابيع', ownerUsername: 'instinct', weeks: 8, defaultWeightUnit: 'kg',
  createdAt: '2026-12-01T10:00:00+02:00',
  exercises: [
    { id: 'e1', name: 'Cable Crunches', day: 'TORSO A', sets: '4', reps: '12', notes: 'بطيء في النزول' },
    { id: 'e2', name: 'Barbell Bench Press', day: 'TORSO A', sets: '4', reps: '8' },
    { id: 'e3', name: 'Lat Pulldown', day: 'TORSO A', sets: '3', reps: '10' },
  ],
  progress: {}, exerciseLogs: {}, sessions: [],
} as unknown as WorkoutPlan;

const t = (key: string) => (strings[key]?.ar ?? key);

function App() {
  return (
    <LangProvider>
      <div className="min-h-screen bg-neutral-950 text-neutral-100 p-4 max-w-[1100px] mx-auto space-y-8" dir="rtl">
        <section>
          <h1 className="text-sm font-bold text-white">الأوقات غير المعتادة: القوايم على 21:00-23:00</h1>
          <p className="text-[11px] text-neutral-500">الكارت لازم يقول نفس الباند اللي في القوايم، والعدّاد يتحرك معاه.</p>
          <div className="mt-3">
            <SecurityLogsDashboard activityLogs={LOGS as never} defaultCollapsed={false} />
          </div>
        </section>
        <section>
          <h2 className="text-sm font-bold text-white">التصدير: بيقول الملف اللي اتنزّل</h2>
          <p className="text-[11px] text-neutral-500">افتح النافذة واضغط Excel: الحالة بتظهر جنب الزرار، والنافذة مش بتقفل لوحدها.</p>
          <div className="mt-3">
            <PlanExportControl plan={PLAN} ownerName="instinct" t={t} lang="ar" />
          </div>
        </section>
      </div>
    </LangProvider>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
