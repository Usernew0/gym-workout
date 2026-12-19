import { useMemo } from 'react';
import { Activity, AlertTriangle, CheckCircle2, MinusCircle, UserX, Users, X } from 'lucide-react';

import { UserAccount, WorkoutPlan } from '../../types';
import { useLang } from '../../lib/lang';

const weekKey = (weekIdx: number) => `w${weekIdx + 1}`;
const DAY_MS = 24 * 60 * 60 * 1000;
const ACTIVE_WINDOW_DAYS = 7;
const INACTIVE_DAYS = 14;

type AdherenceStatus = 'behind' | 'slipping' | 'on_track' | 'inactive' | 'no_plan';

interface MemberRow {
  username: string;
  displayName: string;
  plans: number;
  expectedWeeklySets: number;
  setsLast7: number;
  adherencePct: number | null;
  completionPct: number;
  lastActivityMs: number | null;
  status: AdherenceStatus;
}

/** First number in a target string ("4", "3-4", "3 x 12") is the set count. */
function parseTargetSets(sets?: string): number {
  const match = String(sets || '').match(/\d+/);
  return match ? Number(match[0]) : 0;
}

function statusOf(row: { plans: number; adherencePct: number | null; lastActivityMs: number | null }, now: number): AdherenceStatus {
  if (row.plans === 0) return 'no_plan';
  if (row.lastActivityMs === null) return 'inactive';
  if (now - row.lastActivityMs > INACTIVE_DAYS * DAY_MS) return 'inactive';
  if (row.adherencePct === null) return 'on_track';
  if (row.adherencePct >= 70) return 'on_track';
  if (row.adherencePct >= 30) return 'slipping';
  return 'behind';
}

const STATUS_META: Record<AdherenceStatus, { labelKey: string; chip: string; icon: typeof CheckCircle2; rank: number }> = {
  behind: { labelKey: 'admin.status.behind', chip: 'border-red-500/40 bg-red-500/10 text-red-300', icon: AlertTriangle, rank: 0 },
  inactive: { labelKey: 'admin.status.inactive', chip: 'border-orange-500/40 bg-orange-500/10 text-orange-300', icon: UserX, rank: 1 },
  slipping: { labelKey: 'admin.status.slipping', chip: 'border-amber-500/40 bg-amber-500/10 text-amber-300', icon: Activity, rank: 2 },
  on_track: { labelKey: 'admin.status.onTrack', chip: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300', icon: CheckCircle2, rank: 3 },
  no_plan: { labelKey: 'admin.status.noPlan', chip: 'border-white/10 bg-white/5 text-neutral-400', icon: MinusCircle, rank: 4 },
};

function relativeDay(ms: number | null, now: number, t: (key: string) => string): string {
  if (ms === null) return t('admin.day.never');
  const days = Math.floor((now - ms) / DAY_MS);
  if (days <= 0) return t('admin.day.today');
  if (days === 1) return t('admin.day.yesterday');
  return `${days}${t('admin.day.agoSuffix')}`;
}

/**
 * Coach view: who is following their plan and who has gone quiet.
 *
 * Adherence compares the sets a member logged in the last 7 days against the sets
 * their own plan asks for in a week, so it is fair between a 2-day and a 5-day
 * plan. Reads only the plans already in memory; no extra Firestore reads.
 */
export default function CoachAdherence({
  plans,
  userAccounts,
  activeMember,
  onSelectMember,
}: {
  plans: WorkoutPlan[];
  userAccounts: UserAccount[];
  activeMember?: string;
  onSelectMember?: (username: string) => void;
}) {
  const { t } = useLang();
  const rows = useMemo<MemberRow[]>(() => {
    const now = Date.now();
    const windowStart = now - ACTIVE_WINDOW_DAYS * DAY_MS;

    const usernames = new Map<string, string>();
    userAccounts.forEach((u) => {
      if (u.username) usernames.set(u.username.toLowerCase().trim(), u.displayName?.trim() || u.username);
    });
    plans.forEach((p) => {
      const key = String(p.ownerUsername || '').toLowerCase().trim();
      if (key && !usernames.has(key)) usernames.set(key, p.ownerUsername);
    });

    return Array.from(usernames.entries()).map(([key, displayName]) => {
      const memberPlans = plans.filter((p) => String(p.ownerUsername || '').toLowerCase().trim() === key);
      let expectedWeeklySets = 0;
      let setsLast7 = 0;
      let done = 0;
      let total = 0;
      let lastActivityMs: number | null = null;

      memberPlans.forEach((plan) => {
        const weeks = Math.max(1, plan.weeks || 1);
        (plan.exercises || []).forEach((ex) => {
          expectedWeeklySets += parseTargetSets(ex.sets);
        });
        total += (plan.exercises || []).length * weeks;
        for (let w = 0; w < weeks; w++) {
          done += (plan.progress?.[weekKey(w)] || []).length;
        }

        const logs = plan.exerciseLogs || {};
        Object.values(logs).forEach((byExercise) => {
          Object.values(byExercise || {}).forEach((entry) => {
            if (!entry) return;
            const stamp = entry.updatedAt ? Date.parse(entry.updatedAt) : NaN;
            const populated = (entry.setEntries || []).filter(
              (s) => (s.weight || '').trim() !== '' || (s.reps || '').trim() !== '',
            );
            if (Number.isFinite(stamp)) {
              if (lastActivityMs === null || stamp > lastActivityMs) lastActivityMs = stamp;
              if (stamp >= windowStart) setsLast7 += populated.length;
            }
          });
        });

        Object.values(plan.warmupLogs || {}).forEach((byWarmup) => {
          Object.values(byWarmup || {}).forEach((entry) => {
            const stamp = entry?.updatedAt ? Date.parse(entry.updatedAt) : NaN;
            if (Number.isFinite(stamp) && (lastActivityMs === null || stamp > lastActivityMs)) {
              lastActivityMs = stamp;
            }
          });
        });
      });

      const adherencePct =
        expectedWeeklySets > 0 ? Math.round((setsLast7 / expectedWeeklySets) * 100) : null;
      const completionPct = total > 0 ? Math.round((done / total) * 100) : 0;

      const base = { plans: memberPlans.length, adherencePct, lastActivityMs };
      return {
        username: key,
        displayName,
        plans: memberPlans.length,
        expectedWeeklySets,
        setsLast7,
        adherencePct,
        completionPct,
        lastActivityMs,
        status: statusOf(base, now),
      };
    });
  }, [plans, userAccounts]);

  const now = Date.now();
  const counts = useMemo(() => {
    const acc: Record<AdherenceStatus, number> = { behind: 0, inactive: 0, slipping: 0, on_track: 0, no_plan: 0 };
    rows.forEach((r) => {
      acc[r.status] += 1;
    });
    return acc;
  }, [rows]);

  const sorted = useMemo(
    () =>
      [...rows].sort((a, b) => {
        const byRank = STATUS_META[a.status].rank - STATUS_META[b.status].rank;
        if (byRank !== 0) return byRank;
        return (a.adherencePct ?? 0) - (b.adherencePct ?? 0);
      }),
    [rows],
  );

  const needsAttention = counts.behind + counts.inactive + counts.slipping;

  return (
    <div className="gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-bold text-neutral-200 uppercase tracking-wider flex items-center gap-2">
          <Users className="w-4 h-4 text-red-500" /> {t('admin.adherence.title')}
        </h3>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-bold rounded-lg px-2 py-1 border border-emerald-500/40 bg-emerald-500/10 text-emerald-300">
            {counts.on_track} {t('admin.adherence.onTrack')}
          </span>
          <span className="text-xs font-bold rounded-lg px-2 py-1 border border-amber-500/40 bg-amber-500/10 text-amber-300">
            {counts.slipping} {t('admin.adherence.slipping')}
          </span>
          <span className="text-xs font-bold rounded-lg px-2 py-1 border border-red-500/40 bg-red-500/10 text-red-300">
            {counts.behind + counts.inactive} {t('admin.adherence.behind')}
          </span>
        </div>
      </div>

      <p className="text-xs text-neutral-500">
        {t('admin.adherence.help')}
        {needsAttention > 0
          ? ` ${needsAttention} ${needsAttention === 1 ? t('admin.adherence.nudgeOne') : t('admin.adherence.nudgeMany')}`
          : ` ${t('admin.adherence.allGood')}`}
      </p>

      {onSelectMember && (
        <div className="flex flex-wrap items-center gap-2">
          {activeMember && activeMember !== 'all' ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold rounded-lg pl-2 pr-1 py-1 border border-red-500/40 bg-red-500/10 text-red-200">
              {t('admin.adherence.showing')} {sorted.find((r) => r.username === activeMember)?.displayName || activeMember} {t('admin.adherence.only')}
              <button
                type="button"
                onClick={() => onSelectMember('all')}
                className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs font-bold text-red-100 hover:bg-red-500/20"
                aria-label={t('admin.adherence.clearAria')}
              >
                <X className="w-3 h-3" /> {t('admin.adherence.clear')}
              </button>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs text-neutral-500">
              <Activity className="w-3.5 h-3.5 text-neutral-600" />
              {t('admin.adherence.tapRow')}
            </span>
          )}
        </div>
      )}

      {sorted.length === 0 ? (
        <div className="gym-card h-32 rounded-xl border border-dashed border-white/10 bg-neutral-950/50 flex flex-col items-center justify-center text-center p-4">
          <Users className="w-7 h-7 text-neutral-600 mb-2" />
          <p className="text-xs font-semibold text-neutral-300">{t('admin.adherence.noMembers')}</p>
          <p className="text-[11px] text-neutral-500 mt-1">{t('admin.adherence.noMembersHint')}</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="text-xs uppercase tracking-wider text-neutral-500">
                <th className="py-1.5 pr-3 font-semibold">{t('admin.col.member')}</th>
                <th className="py-1.5 pr-3 font-semibold">{t('admin.col.status')}</th>
                <th className="py-1.5 pr-3 font-semibold text-right">{t('admin.col.sets7')}</th>
                <th className="py-1.5 pr-3 font-semibold text-right">{t('admin.col.adherence')}</th>
                <th className="py-1.5 pr-3 font-semibold text-right">{t('admin.col.planDone')}</th>
                <th className="py-1.5 pr-3 font-semibold text-right">{t('admin.col.lastLogged')}</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((row) => {
                const meta = STATUS_META[row.status];
                const Icon = meta.icon;
                const isActive = activeMember === row.username;
                return (
                  <tr
                    key={row.username}
                    onClick={() => onSelectMember?.(isActive ? 'all' : row.username)}
                    className={`border-t border-white/5 text-xs ${onSelectMember ? 'cursor-pointer hover:bg-white/5' : ''} ${
                      isActive ? 'bg-red-500/10 ring-1 ring-inset ring-red-500/30' : ''
                    }`}
                  >
                    <td className="py-2 pr-3">
                      <div className="font-semibold text-white truncate max-w-[150px]">
                        {row.displayName}
                      </div>
                      <div className="text-xs text-neutral-500 font-mono">
                        {row.username} · {row.plans} {row.plans === 1 ? t('admin.plan.one') : t('admin.plan.many')}
                      </div>
                    </td>
                    <td className="py-2 pr-3">
                      <span className={`inline-flex items-center gap-1 text-xs font-bold rounded-lg px-2 py-1 border ${meta.chip}`}>
                        <Icon className="w-3 h-3" /> {t(meta.labelKey)}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums text-neutral-300">
                      {row.setsLast7}
                      {row.expectedWeeklySets > 0 && (
                        <span className="text-neutral-600"> / {row.expectedWeeklySets}</span>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums">
                      {row.adherencePct === null ? (
                        <span className="text-neutral-600">—</span>
                      ) : (
                        <span
                          className={
                            row.adherencePct >= 70
                              ? 'text-emerald-300'
                              : row.adherencePct >= 30
                                ? 'text-amber-300'
                                : 'text-red-300'
                          }
                        >
                          {row.adherencePct}%
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums text-neutral-300">{row.completionPct}%</td>
                    <td className="py-2 pr-3 text-right text-neutral-400 whitespace-nowrap">
                      {relativeDay(row.lastActivityMs, now, t)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
