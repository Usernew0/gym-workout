/**
 * The Progress tab, in the order the member approved:
 *
 *   1. the title, then the ٧ أيام / ٣٠ يوم switch;
 *   2. three equal cards: workouts, total volume, sets, each with its change against the
 *      equal period before it;
 *   3. the body map, coloured by the volume each muscle got in the chosen period, with a
 *      legend;
 *   4. three lines: what improved, what was neglected, what to focus on next week.
 *
 * One rule holds the whole screen together: the cards, the map and the three lines are all
 * read from the SAME `MuscleFocusSummary`. The screen computes one summary per period and
 * passes that one object down, so a card can never say 216 sets while the map colours 180.
 * Nothing here counts anything; `aggregateMuscleFocus` does.
 *
 * The period is owned by the caller (`AnatomyScreen`) because the focus panel beside the map
 * has to know which window the map is showing.
 */
import { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { useLang } from '../../../lib/lang';
import type { Lang } from '../../../lib/i18n';
import type { MuscleFocusSummary } from '../../../lib/exerciseCatalog/aggregate';
import { cardChange, periodHasData } from '../../../lib/progressCards';
import { buildProgressHeadlines } from '../../../lib/exerciseCatalog/focus';
import type { ProgressHeadline } from '../../../lib/exerciseCatalog/focus';
import { MUSCLE_BY_ID } from '../../../lib/exerciseCatalog/taxonomy';
import type { MuscleId } from '../../../lib/exerciseCatalog/taxonomy';
import type { CatalogAccessPolicy } from '../../../lib/exerciseCatalog/access';
import { selectRegionsForMuscle } from '../../../lib/exerciseCatalog/access';
import { daysUnit } from '../anatomy/FocusPanel';
import BodyMap from '../anatomy/BodyMap';
import ProgressLines from './ProgressLines';
import LockedSurface from '../anatomy/LockedSurface';

export interface ProgressOverviewProps {
  /** The summary for the selected period. The cards, the map and the lines all read this. */
  summary: MuscleFocusSummary;
  /**
   * The same window with late-written sets kept in. Used only when the dated window holds
   * nothing at all, so a member whose history came from an imported sheet sees his own work
   * labelled as an estimate instead of an empty body.
   */
  estimate?: MuscleFocusSummary;
  period: 7 | 30;
  onPeriodChange: (period: 7 | 30) => void;
  /** Distinct weeks with real evidence of training, for the landmark gate on the third line. */
  loggedWeeks: number;
  /** Region detail the member's package allows. Unlimited when omitted. */
  policy?: CatalogAccessPolicy;
  /** The package does not open the map: the cards and the lines still show, the map does not. */
  mapLocked?: boolean;
  /** Re-open the three-answer card. Absent means the answers cannot be edited here. */
  onEditAnswers?: () => void;
  className?: string;
}

/** 12480 -> "12,480". Latin digits with grouping, which is how the rest of the app prints them. */
const grouped = (value: number): string => {
  const rounded = Math.round(value);
  return rounded.toLocaleString('en-US');
};

/**
 * The day count in the comparison line follows the switch above it: ٧ and ٣٠ in Arabic, so the
 * sentence reads in the same numerals as the control the member just pressed. Big numbers keep
 * Latin digits, which is what the rest of the screen uses for weights and counts.
 */
const dayCount = (lang: Lang, days: number): string => (lang === 'ar'
  ? String(days).replace(/\d/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)])
  : String(days));

/** 62.5 -> "62.5", 62 -> "62". A volume never shows a trailing .0. */
const oneDecimal = (value: number): string => {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
};

export default function ProgressOverview({
  summary: dated, estimate, period, onPeriodChange, loggedWeeks, policy, mapLocked = false,
  onEditAnswers, className,
}: ProgressOverviewProps) {
  const { t, lang } = useLang();
  const [selected, setSelected] = useState<MuscleId | null>(null);

  // The dated window wins whenever it has anything to show. The estimate only steps in when
  // the honest answer would be an empty body, and the card says so where it is used.
  const usingEstimate = dated.totals.workingSets === 0 && (estimate?.totals.workingSets ?? 0) > 0;
  const summary = usingEstimate && estimate ? estimate : dated;

  const { current, previous, hasPrevious } = summary.period;
  const headlines = useMemo(() => buildProgressHeadlines(summary, loggedWeeks), [summary, loggedWeeks]);
  const hasData = periodHasData(current);
  /** A change is shown only when this window holds something AND a window before it exists. */
  const changeFor = (nowValue: number, beforeValue: number) =>
    cardChange(hasData, hasPrevious, nowValue, beforeValue);

  const fill = (key: string, values: Record<string, string | number>) =>
    t(key).replace(/\{(\w+)\}/g, (whole, name: string) => (
      name in values ? String(values[name]) : whole
    ));

  /** One card. `unit` is printed small beside the number, never inside it. */
  const Card = ({
    labelKey, value, unit, change, testId,
  }: {
    labelKey: string; value: string; unit?: string; change: number | null; testId: string;
  }) => {
    const up = change !== null && change > 0;
    const down = change !== null && change < 0;
    return (
      <div
        data-testid={testId}
        data-change={change === null ? 'none' : String(change)}
        className="flex-1 min-w-0 rounded-2xl border border-white/10 bg-neutral-900/70 px-2 py-2.5 flex flex-col gap-1"
      >
        <p className="text-[10px] font-semibold text-neutral-400 truncate">{t(labelKey)}</p>
        <p className="flex items-baseline gap-0.5 whitespace-nowrap">
          <span className="gym-num text-[19px] font-extrabold text-white leading-none tracking-tight">
            <bdi dir="ltr">{value}</bdi>
          </span>
          {unit && <span className="text-[9px] font-semibold text-neutral-500">{unit}</span>}
        </p>
        <p
          className={`flex items-center gap-0.5 text-[10px] font-bold leading-none ${
            up ? 'text-emerald-400' : down ? 'text-rose-400' : 'text-neutral-500'
          }`}
        >
          {up ? <ArrowUpRight className="w-3 h-3 shrink-0" />
            : down ? <ArrowDownRight className="w-3 h-3 shrink-0" />
              : <Minus className="w-3 h-3 shrink-0" />}
          <span className="tabular-nums">
            <bdi dir="ltr">{change === null ? '—' : `${change > 0 ? '+' : ''}${change}%`}</bdi>
          </span>
        </p>
      </div>
    );
  };

  const selectedRow = selected ? summary.muscles.find((row) => row.muscle === selected) || null : null;
  const visibleRegions = selected && policy
    ? new Set(selectRegionsForMuscle(selected, policy).map((region) => region.id))
    : null;
  const selectedRegions = selectedRow
    ? summary.regions.filter((region) => region.muscle === selectedRow.muscle
      && region.estimated > 0
      && (!visibleRegions || visibleRegions.has(region.region)))
    : [];

  return (
    <section className={`space-y-3 ${className || ''}`} dir={lang === 'ar' ? 'rtl' : 'ltr'} data-testid="progress-overview">
      {/* 1. Title and the period switch */}
      <header className="flex items-end justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[17px] font-extrabold text-white leading-tight">{t('progress.heading')}</h2>
          <p className="text-[11px] text-neutral-400 mt-0.5">{t('progress.sub')}</p>
        </div>
        <div
          className="shrink-0 flex rounded-xl border border-white/10 bg-black/40 p-0.5"
          role="tablist"
          aria-label={t('progress.heading')}
          data-testid="progress-period-switch"
        >
          {([7, 30] as const).map((days) => (
            <button
              key={days}
              type="button"
              role="tab"
              aria-selected={period === days}
              data-testid={`progress-period-${days}`}
              onClick={() => onPeriodChange(days)}
              // Inline, because the app's own button styling wins over a utility class on this
              // surface: the selected segment has to be the primary colour with its on-colour
              // text, and the other one transparent with muted text. The three colours come from
              // CSS variables so a theme can set them; the fallbacks are the shipped red, so
              // every other theme paints exactly as before.
              style={period === days
                ? { backgroundColor: 'var(--period-on, #E11D2E)', color: 'var(--period-on-tx, #FFFFFF)' }
                : { backgroundColor: 'transparent', color: 'var(--period-off-tx, #9CA3AF)' }}
              // No bg-* utility on purpose: the theme sheets key their own pill rules off
              // `bg-red-600` and would repaint this segment.
              className={`px-2.5 py-1.5 text-[11px] font-bold rounded-lg transition-colors ${
                period === days ? 'text-white' : 'text-neutral-400'
              }`}
            >
              {days === 7 ? t('anatomy.period7') : t('anatomy.period30')}
            </button>
          ))}
        </div>
      </header>
      {onEditAnswers && (
        <button
          type="button"
          onClick={onEditAnswers}
          data-testid="progress-edit-answers"
          className="text-[10px] font-semibold text-neutral-400 underline underline-offset-2 -mt-1.5"
        >
          {t('setup.edit')}
        </button>
      )}

      {/* 2. Three equal cards, each against the equal period before it */}
      <div className="flex items-stretch gap-2" data-testid="progress-stats">
        <Card
          testId="stat-workouts"
          labelKey="progress.stat.workouts"
          value={grouped(current.workouts)}
          change={changeFor(current.workouts, previous.workouts)}
        />
        <Card
          testId="stat-volume"
          labelKey="progress.stat.volume"
          value={grouped(current.volumeKg)}
          unit={t('progress.kg')}
          change={changeFor(current.volumeKg, previous.volumeKg)}
        />
        <Card
          testId="stat-sets"
          labelKey="progress.stat.sets"
          value={grouped(current.sets)}
          change={changeFor(current.sets, previous.sets)}
        />
      </div>
      <p className="text-[10px] text-neutral-500 -mt-1" data-testid="progress-vs">
        {!hasData
          ? t('progress.noDataYet')
          : hasPrevious
            ? fill('progress.vsPrev', { days: dayCount(lang, period), daysUnit: daysUnit(lang, period) })
            : t('progress.noPrev')}
      </p>
      {dated.imported.sets > 0 && (
        /* The imported sheet weeks carry no dates, so they are volume and history, never a
           training day. Said once, in plain words, next to the number it explains. */
        <p className="text-[10px] text-neutral-400 leading-snug" data-testid="progress-imported">
          {t('progress.importedNote')}{' '}
          {/* One run: a figure and its unit never split across lines in either language. */}
          <span className="font-mono text-neutral-300 whitespace-nowrap" data-testid="progress-imported-figure">
            <bdi>{grouped(dated.imported.volumeKg)} {t('progress.kg')}</bdi>
            {' · '}
            <bdi>{grouped(dated.imported.sets)} {t('progress.importedSetsUnit')}</bdi>
          </span>
        </p>
      )}

      {/* 3. The map: the app's own anatomy art, one tint per muscle by its volume */}
      {mapLocked ? (
        <LockedSurface testId="charts-locked" titleKey="anatomy.locked" hintKey="anatomy.lockedHint" />
      ) : (
      <div className="rounded-2xl border border-white/10 bg-neutral-900/70 p-3 space-y-2" data-testid="progress-map">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-[13px] font-bold text-white">{t('progress.mapTitle')}</h3>
            <p className="text-[10px] text-neutral-400 mt-0.5">{t('progress.mapSub')}</p>
            {/* One plan, or all of them: the month card beside this screen counts the plan
                it is showing, so the map says which question it answers. */}
            <p className="text-[10px] text-neutral-500 mt-0.5" data-testid="progress-map-scope">{t('progress.scopeAllPlans')}</p>
          </div>
          <span className="shrink-0 text-[10px] text-neutral-500 gym-num">
            <bdi dir="ltr">{grouped(current.sets)}</bdi> {t('anatomy.sets')}
          </span>
        </div>

        {/* The scale the colour is read on: faint is less, saturated is more. */}
        <div className="flex items-center gap-1.5 text-[10px] text-neutral-400" data-testid="progress-legend">
          <span>{t('progress.legend.low')}</span>
          <span
            className="h-1.5 flex-1 rounded-full"
            style={{ background: 'linear-gradient(to left, rgba(143,189,228,0.25), #2f6aa8)' }}
          />
          <span>{t('progress.legend.high')}</span>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-neutral-400">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-[3px] border border-[#1f548c]/60" style={{ background: 'linear-gradient(160deg,#8fbde4,#2f6aa8)' }} />
            {t('anatomy.legend.primary')}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-[3px] border border-dashed border-[#5a82a5]/70" style={{ background: 'linear-gradient(160deg,#d7e5f2,#a9c4de)' }} />
            {t('anatomy.legend.synergist')}
          </span>
        </div>

        <BodyMap
          summary={summary}
          lang={lang}
          selected={selected}
          onSelect={setSelected}
          labels={{ front: t('anatomy.front'), back: t('anatomy.back') }}
          legend={false}
          wide
        />

        {selectedRow && (
          <div className="rounded-xl border border-white/10 bg-black/30 p-2.5" data-testid="progress-selected">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold text-white flex items-center gap-1.5">
                {selectedRow.label[lang]}
                <span className={`px-1.5 py-0.5 rounded-full border text-[9px] font-semibold ${selectedRow.direct > 0 ? 'border-sky-400/40 bg-sky-400/10 text-sky-300' : 'border-dashed border-sky-200/30 bg-sky-200/5 text-sky-200/80'}`}>
                  {t(selectedRow.direct > 0 ? 'anatomy.role.primary' : 'anatomy.role.synergist')}
                </span>
              </p>
              <p className="text-[10px] text-neutral-400">
                <span className="gym-num text-emerald-300 font-bold">{selectedRow.direct}</span>{' '}
                {t('anatomy.direct')}
                {selectedRow.assisted > 0 && (
                  <span className="text-neutral-500"> · {t('anatomy.assistsAt')} {selectedRow.assisted}</span>
                )}
              </p>
            </div>
            {selectedRow.direct === 0 && selectedRow.assisted > 0 && (
              <p className="text-[10px] text-sky-200/70 mt-1">{t('anatomy.synergistNote')}</p>
            )}
            {selectedRegions.length > 0 && (
              <ul className="mt-1.5 space-y-1">
                {selectedRegions.map((region) => (
                  <li key={region.region} className="flex items-center gap-2 text-[10px] text-neutral-300">
                    <span className="w-24 truncate">{region.label[lang]}</span>
                    <span className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <span
                        className="block h-full bg-emerald-400/80"
                        style={{ width: `${selectedRow.estimated > 0 ? Math.round((region.estimated / selectedRow.estimated) * 100) : 0}%` }}
                      />
                    </span>
                    <span className="gym-num text-neutral-400 w-8 text-end">{region.estimated}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {usingEstimate && (
          <p className="text-[10px] text-amber-200/80 flex items-start gap-1.5" data-testid="progress-estimate">
            <span className="mt-1 w-1 h-1 rounded-full bg-amber-300 shrink-0" />
            <span>{t('anatomy.estimateNote')}</span>
          </p>
        )}
        <p className="text-[10px] text-neutral-500">{t('anatomy.notActivation')}</p>
      </div>
      )}

      {/* 4. Three lines, always in this order */}
      {hasData ? (
        <ProgressLines headlines={headlines} />
      ) : (
        <p
          className="rounded-2xl border border-dashed border-white/15 bg-white/[0.02] p-3 text-[11px] text-neutral-400"
          data-testid="progress-lines-empty"
        >
          {t('progress.empty')}
        </p>
      )}
    </section>
  );
}

/** The period the screen opens on: the shorter one, so a fresh member sees this week. */
export const DEFAULT_PROGRESS_PERIOD: 7 | 30 = 7;

/** Which summary a period reads. Exported so a test can hold the screen to it. */
export const summaryForPeriod = (
  summaries: { week: MuscleFocusSummary; month: MuscleFocusSummary },
  period: 7 | 30,
): MuscleFocusSummary => (period === 7 ? summaries.week : summaries.month);

/** Re-exported for the type-only imports other files need. */
export type { Lang };
