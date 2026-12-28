import { useMemo, useState } from 'react';
import {
  ResponsiveContainer, BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Cell,
} from 'recharts';
import { TrendingUp, BarChart3, Dumbbell } from 'lucide-react';
import { WorkoutPlan, WeightUnit } from '../../types';
import { CHART_IDS, ChartId } from '../../lib/entitlements';
import { useLang } from '../../lib/lang';
import MuscleSetsSection from './MuscleSetsSection';
import StreakMonthCard from './StreakMonthCard';
import { localDateKey, localOffsetMinutes, monthOf } from '../../lib/streak';
import { freeDayScan } from '../../lib/freeSessionMount';
import { useMemberCatalogIndex } from '../../lib/exerciseCatalog/memberIndex';
import { aggregateMuscleFocus } from '../../lib/exerciseCatalog/index.js';
import type { FreeSession } from '../../lib/freeSession';

const weekKey = (weekIdx: number) => `w${weekIdx + 1}`;
const LBS_PER_KG = 2.2046226218;

const num = (v?: string) => {
  const n = parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

/** Everything is summed in kg so a plan that mixes kg and lbs still adds up. */
const toKg = (value: number, unit?: WeightUnit) => (unit === 'lbs' ? value / LBS_PER_KG : value);

const tooltipStyle = {
  backgroundColor: '#0a0a0a',
  borderColor: 'rgba(255,255,255,0.15)',
  borderRadius: '12px',
  fontSize: '12px',
  color: '#fff',
};

const emptyBox = (text: string, hint: string) => (
  <div className="gym-card h-48 rounded-xl border border-dashed border-white/10 bg-neutral-950/50 flex flex-col items-center justify-center text-center p-4">
    <BarChart3 className="w-7 h-7 text-neutral-600 mb-2" />
    <p className="text-xs font-semibold text-neutral-300">{text}</p>
    <p className="text-xs text-neutral-500 mt-1">{hint}</p>
  </div>
);

/**
 * Training progress over the weeks of one plan: sets, completion and the top-set weight
 * trend of a single exercise. Reads only what is already logged (plan.exerciseLogs /
 * plan.progress), so it works offline and adds no reads. No tonnage: weight moved follows the
 * load rather than the work, so it cannot be compared across exercises.
 */
const LBS_PER_KG_CONST = 2.2046226218;
const fromKg = (kg: number, unit: WeightUnit) => (unit === 'lbs' ? kg * LBS_PER_KG_CONST : kg);

/**
 * The weekly rows: sets, top set and completion for each week of the plan. Volume is still
 * summed here because the counter proofs reconcile against it, but nothing on the screen
 * prints it any more.
 *
 * Exported and pure so a proof can hold it against planLoggedTotals: a week's bar and the plan's
 * total are the same rule applied to different spans, and they must add up.
 */
export function buildWeeklyRows(
  plan: WorkoutPlan,
  options: { weeks: number; displayUnit: WeightUnit; rtl: boolean },
) {
  const { weeks, displayUnit, rtl } = options;
  const weeksWithSession = new Set((plan.sessions || []).map((session) => session.weekKey));
  return Array.from({ length: weeks }, (_, i) => {
    const key = weekKey(i);
    const logs = plan.exerciseLogs?.[key] || {};
    const weekHasSession = weeksWithSession.has(key);
    let volumeKg = 0;
    let sets = 0;
    let topKg = 0;

    Object.values(logs).forEach((entry) => {
      (entry?.setEntries || []).forEach((s) => {
        // The same rule as the totals above these bars, so a week's bar and the plan's total
        // cannot disagree about one set.
        if (!planSetIsWork(s, weekHasSession)) return;
        const kg = toKg(num(s.weight), s.unit || displayUnit);
        volumeKg += kg * num(s.reps);
        sets += 1;
        if (kg > topKg) topKg = kg;
      });
    });

    const done = (plan.progress?.[key] || []).length;
    return {
      week: rtl ? String(i + 1) : `W${i + 1}`,
      volume: Math.round(fromKg(volumeKg, displayUnit)),
      sets,
      topSet: Math.round(fromKg(topKg, displayUnit) * 10) / 10,
      completion: plan.exercises.length ? (done / plan.exercises.length) * 100 : 0,
    };
  });
}

/**
 * Whether a logged set counts as work on this tab.
 *
 * One answer, used by the plan's totals and by the weekly bars under them, so the two cannot
 * disagree: a warm-up is logged and kept and is not work, and a set that neither its own performed
 * time nor its week's session can place belongs to no period. A drop set and a set to failure are
 * work, which is the same answer qualifiesForRecords gives.
 */
export const planSetIsWork = (
  set: { setType?: string; weight?: string; reps?: string; performedAt?: string },
  weekHasSession: boolean,
): boolean => {
  if (set.setType === 'warmup') return false;
  if (!set.performedAt && !weekHasSession) return false;
  const weight = num(set.weight);
  const reps = num(set.reps);
  return weight > 0 && reps > 0;
};

/**
 * Total logged volume and logged set count for a plan, summed in kg the same way
 * this screen does it. Exported so another screen can quote the same numbers
 * instead of growing a second implementation that drifts.
 */
export function planLoggedTotals(plan: WorkoutPlan): { volumeKg: number; sets: number } {
  const weeks = Math.max(1, plan.weeks || 1);
  const displayUnit: WeightUnit = plan.defaultWeightUnit || 'kg';
  let volumeKg = 0;
  let sets = 0;
  // A set belongs to a period if it carries its own performed time, or if its plan week has a
  // session that can place it. A set with neither belongs to no period, and every other surface
  // excludes it for that reason.
  const weeksWithSession = new Set((plan.sessions || []).map((session) => session.weekKey));
  for (let i = 0; i < weeks; i += 1) {
    const key = weekKey(i);
    const logs = plan.exerciseLogs?.[key] || {};
    const weekHasSession = weeksWithSession.has(key);
    Object.values(logs).forEach((entry) => {
      (entry?.setEntries || []).forEach((s) => {
        if (!planSetIsWork(s, weekHasSession)) return;
        volumeKg += toKg(num(s.weight), s.unit || displayUnit) * num(s.reps);
        sets += 1;
      });
    });
  }
  return { volumeKg, sets };
}

export default function ProgressTrends({
  plan,
  allowedCharts,
  freeSessions,
}: {
  plan: WorkoutPlan;
  /** Charts the member's package opens. Omitted means all of them. */
  allowedCharts?: ChartId[];
  /**
   * What the loader returned for workouts outside the plan. Their days join the plan's days in the
   * streak, so the run here is the same run the recording card promises before the member saves.
   */
  freeSessions?: FreeSession[];
}) {
  const shows = (id: ChartId) => !allowedCharts || allowedCharts.includes(id);
  const { t, rtl } = useLang();
  const weeks = Math.max(1, plan.weeks || 1);
  const displayUnit: WeightUnit = plan.defaultWeightUnit || 'kg';
  const fromKg = (kg: number) => (displayUnit === 'lbs' ? kg * LBS_PER_KG : kg);
  /* The streak reads the plan this tab is showing, on the device's own clock: the same day the
     water counter uses. Past sets are placed with today's offset, which is right except across a
     daylight-saving change, where a set near midnight can land on the neighbouring day. */
  const todayISO = localDateKey();
  const streakScan = useMemo(
    () => freeDayScan(freeSessions || [], {
      planLogs: plan.exerciseLogs,
      offsetMinutes: localOffsetMinutes(),
      unit: displayUnit,
      countsForStreak: true,
      plan,
    }),
    [plan, displayUnit, freeSessions],
  );

  /* The imported count, from the same aggregation the body map reads: one computation, so the
     month card cannot print a larger number than the chart for the same plan. */
  const catalogIndex = useMemberCatalogIndex();
  const importedSets = useMemo(
    () => aggregateMuscleFocus([plan], { now: new Date(), windowDays: 30, index: catalogIndex }).imported.sets,
    [plan, catalogIndex],
  );

  const weeksWithSession = useMemo(
    () => new Set((plan.sessions || []).map((session) => session.weekKey)),
    [plan.sessions],
  );
  const weekly = useMemo(
    () => buildWeeklyRows(plan, { weeks, displayUnit, rtl }),
    [plan, weeks, displayUnit, rtl],
  );

  const loggedWeeks = weekly.filter((w) => w.sets > 0);
  const totalSets = weekly.reduce((sum, w) => sum + w.sets, 0);
  /* The best week is the one that carried the most hard sets, not the most tonnage. */
  const bestWeek = weekly.reduce((best, w) => (w.sets > best.sets ? w : best), weekly[0]);
  const avgCompletion = Math.round((weekly.reduce((sum, w) => sum + w.completion, 0) / weeks) * 10) / 10;

  const exerciseOptions = useMemo(() => {
    const logged = new Set<string>();
    Object.values(plan.exerciseLogs || {}).forEach((byExercise) => {
      Object.entries(byExercise || {}).forEach(([exerciseId, entry]) => {
        if ((entry?.setEntries || []).some((s) => num(s.weight) > 0 && num(s.reps) > 0)) {
          logged.add(exerciseId);
        }
      });
    });
    return plan.exercises.filter((ex) => logged.has(ex.id));
  }, [plan]);

  const [selectedExerciseId, setSelectedExerciseId] = useState<string>('');
  const activeExercise =
    exerciseOptions.find((ex) => ex.id === selectedExerciseId) || exerciseOptions[0] || null;

  const exerciseTrend = useMemo(() => {
    if (!activeExercise) return [];
    return Array.from({ length: weeks }, (_, i) => {
      const key = weekKey(i);
      const entry = plan.exerciseLogs?.[key]?.[activeExercise.id];
      const weekHasSession = weeksWithSession.has(key);
      let topKg = 0;
      let reps = 0;
      (entry?.setEntries || []).forEach((s) => {
        // The same rule as the bars beside it: a warm-up is not a top set, and a set with no place
        // in time is not a week's best.
        if (!planSetIsWork(s, weekHasSession)) return;
        const kg = toKg(num(s.weight), s.unit || displayUnit);
        if (kg > topKg) {
          topKg = kg;
          reps = num(s.reps);
        }
      });
      return {
        week: rtl ? String(i + 1) : `W${i + 1}`,
        // A week with nothing logged is a gap in the line, not a drop to zero.
        topSet: topKg > 0 ? Math.round(fromKg(topKg) * 10) / 10 : null,
        reps,
      };
    });
  }, [activeExercise, plan, weeks, displayUnit, weeksWithSession]);

  const trendPoints = exerciseTrend.filter((p) => p.topSet !== null);
  // The peak is the week that carried the most, so a flat theme can draw one bar
  // and one dot in the accent colour without knowing any palette itself.
  const peakSetsIdx = weekly.reduce((best, w, i) => (w.sets > weekly[best].sets ? i : best), 0);
  const peakTrendIdx = exerciseTrend.reduce(
    (best, p, i) => (p.topSet !== null && p.topSet > (exerciseTrend[best]?.topSet ?? -1) ? i : best),
    0,
  );

  const firstPoint = trendPoints[0];
  const lastPoint = trendPoints[trendPoints.length - 1];
  const gain =
    firstPoint && lastPoint && trendPoints.length > 1
      ? Math.round((lastPoint.topSet - firstPoint.topSet) * 10) / 10
      : 0;

  return (
    <div className="mt-3 space-y-3 border-t border-white/10 pt-3">
      {/* No tonnage tile: weight moved follows the load, not the work, so it cannot be
          compared across exercises. The set count is the number that means something. */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {[
          { label: t('trends.setsLogged'), value: String(totalSets) },
          { label: t('trends.avgCompletion'), value: `${avgCompletion}%` },
          { label: t('trends.bestWeek'), value: totalSets > 0 ? `${bestWeek.week} · ${bestWeek.sets}` : '—' },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border border-white/10 bg-neutral-950/70 px-3 py-2">
            <div className="text-xs uppercase tracking-wider text-neutral-400 font-semibold">{stat.label}</div>
            <div className="text-sm font-black text-white font-mono tabular-nums mt-0.5 truncate">{stat.value}</div>
          </div>
        ))}
      </div>

      {/* Sets per muscle: the aggregation the body map already uses, on the plan in view. */}
      <MuscleSetsSection plans={[plan]} />

      {/* The run and the month, from the same plan. The imported count comes from the same
          aggregation the body map uses, so the card can never print more than the chart. */}
      <StreakMonthCard
        scan={streakScan}
        todayISO={todayISO}
        month={monthOf(todayISO)}
        importedSets={importedSets}
      />

      {shows('volume') && (
      <div data-chart="volume" className="gym-card rounded-xl border border-white/10 bg-neutral-950/60 p-3 space-y-2">
        <h4 className="text-xs font-bold text-neutral-200 uppercase tracking-wider flex items-center gap-2">
          <BarChart3 className="chart-icon w-3.5 h-3.5 text-neutral-500" /> {t('trends.weeklySets')}
        </h4>
        {loggedWeeks.length === 0 ? (
          emptyBox(t('trends.noSets'), t('trends.noSetsHint'))
        ) : (
          <div className="w-full h-48">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weekly} margin={{ top: 8, right: 12, left: -14, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#262626" />
                <XAxis dataKey="week" stroke="#737373" tick={{ fill: '#a3a3a3', fontSize: 11 }} />
                {/* A set count has no halves: 0.75 of a set on the axis reads as noise. */}
                <YAxis allowDecimals={false} stroke="#737373" tick={{ fill: '#a3a3a3', fontSize: 11 }} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(val: unknown) => [`${val}`, t('trends.setsLogged')]}
                  labelFormatter={(label) => (rtl ? `${t('progress.week')} ${String(label).replace('W', '')}` : `Week ${String(label).replace('W', '')}`)}
                />
                <Bar dataKey="sets" fill="#ef4444" radius={[6, 6, 0, 0]}>
                  {weekly.map((w, i) => (
                    <Cell
                      key={w.week}
                      className={i === peakSetsIdx ? 'chart-bar chart-bar-peak' : 'chart-bar'}
                      fill="#ef4444"
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
      )}

      {shows('topSet') && (
      <div data-chart="topSet" className="gym-card rounded-xl border border-white/10 bg-neutral-950/60 p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold text-neutral-200 uppercase tracking-wider flex items-center gap-2">
            <TrendingUp className="chart-icon w-3.5 h-3.5 text-neutral-500" /> {t('trends.topSetPerWeek')}
          </h4>
          {exerciseOptions.length > 0 && (
            <label className="flex items-center gap-1.5">
              <Dumbbell className="w-3.5 h-3.5 text-neutral-500" />
              <select
                value={activeExercise?.id || ''}
                onChange={(e) => setSelectedExerciseId(e.target.value)}
                className="min-h-11 max-w-[190px] bg-neutral-950 border border-white/15 focus:border-red-500/60 rounded-lg px-2 text-xs text-white outline-none cursor-pointer"
              >
                {exerciseOptions.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {trendPoints.length === 0 ? (
          emptyBox(t('trends.noWeight'), t('trends.noWeightHint'))
        ) : (
          <>
            <div className="w-full h-48">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={exerciseTrend} margin={{ top: 14, right: 12, left: -14, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#262626" />
                  <XAxis dataKey="week" stroke="#737373" tick={{ fill: '#a3a3a3', fontSize: 11 }} />
                  <YAxis
                    stroke="#737373"
                    domain={[(min: number) => Math.floor(min * 0.94), (max: number) => Math.ceil(max * 1.08)]}
                    tick={{ fill: '#a3a3a3', fontSize: 11 }}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(val: unknown, _name, item: any) => [
                      `${val} ${displayUnit}${item?.payload?.reps ? ` × ${item.payload.reps}` : ''}`,
                      t('trends.topSet'),
                    ]}
                    labelFormatter={(label) => (rtl ? `${t('progress.week')} ${String(label).replace('W', '')}` : `Week ${String(label).replace('W', '')}`)}
                  />
                  <Line
                    type="monotone"
                    dataKey="topSet"
                    stroke="#ef4444"
                    strokeWidth={2.5}
                    connectNulls
                    className="chart-line"
                    dot={(props: { index?: number; cx?: number; cy?: number; payload?: { topSet?: number | null } }) => {
                      /* A week with no logged top set has no point: recharts still
                         calls the dot renderer for it and hands back cy 0, which
                         painted a sliver above the plot. Draw nothing instead. */
                      const value = props.payload?.topSet;
                      if (value === null || value === undefined) return <g key={`dot-${props.index}`} />;
                      return (
                        <circle
                          key={`dot-${props.index}`}
                          cx={props.cx}
                          cy={props.cy}
                          r={props.index === peakTrendIdx ? 5 : 4}
                          className={props.index === peakTrendIdx ? 'chart-dot chart-dot-peak' : 'chart-dot'}
                          fill="#ef4444"
                          stroke="#171717"
                          strokeWidth={2}
                        />
                      );
                    }}
                    activeDot={{ r: 6, fill: '#f87171', stroke: '#fff', strokeWidth: 2 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <p className="text-xs text-neutral-400 font-mono">
              {activeExercise?.name}: {firstPoint.topSet} → {lastPoint.topSet} {displayUnit}
              {trendPoints.length > 1 && (
                <span className="text-white">
                  {' '}
                  ({gain > 0 ? '+' : ''}
                  {gain} {displayUnit})
                </span>
              )}
            </p>
          </>
        )}
      </div>
      )}
    </div>
  );
}
