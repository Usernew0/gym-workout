/**
 * The member-facing body map card: what the last 7 or 30 days of logged work went to,
 * muscle by muscle, with the caveats the numbers need beside them.
 *
 * The headline counts only sets dated by a real session record. A set that only has a
 * last-edit time is excluded from the map and reported underneath, because an edit is
 * not a workout date: correcting an old week must never move work into this week.
 *
 * Data comes from `aggregateMuscleFocus`; this file holds no counting logic of its own.
 */
import { useMemo, useState } from 'react';
import { Activity, Info } from 'lucide-react';
import { useLang } from '../../../lib/lang';
import type { MuscleId } from '../../../lib/exerciseCatalog/taxonomy';
import { selectRegionsForMuscle } from '../../../lib/exerciseCatalog/access';
import type { CatalogAccessPolicy } from '../../../lib/exerciseCatalog/access';
import type { MuscleFocusSummary } from '../../../lib/exerciseCatalog/aggregate';
import BodyMap from './BodyMap';

export interface MuscleFocusCardProps {
  week: MuscleFocusSummary;
  month: MuscleFocusSummary;
  /**
   * The same two windows with late-written sets kept in. Used only when the dated
   * windows have nothing at all to show, so a member whose history was imported sees
   * their own work labelled as an estimate rather than an empty map.
   */
  weekEstimate?: MuscleFocusSummary;
  monthEstimate?: MuscleFocusSummary;
  initialPeriod?: 7 | 30;
  /**
   * The period when the caller owns it. The map and the focus panel sit side by side, so the
   * screen lifts this state: the panel has to know which window the map is showing to say
   * that its own judgement is on a different one.
   */
  period?: 7 | 30;
  onPeriodChange?: (period: 7 | 30) => void;
  /** Region detail the member's package allows. Unlimited when omitted. */
  policy?: CatalogAccessPolicy;
  /** Open the card with a muscle already selected. */
  initialSelected?: MuscleId;
  className?: string;
}

const REASON_KEY: Record<string, string> = {
  'many-unmapped-exercises': 'anatomy.reason.unmapped',
  'few-sets': 'anatomy.reason.fewSets',
  'some-sets-undated': 'anatomy.reason.undated',
  'some-sets-dated-from-edit': 'anatomy.reason.edited',
  'some-sets-have-no-training-date': 'anatomy.reason.edited',
  'no-dated-sets': 'anatomy.reason.noDated',
  'no-logged-sets': 'anatomy.reason.noLogged',
  'dates-are-session-associations': 'anatomy.reason.associations',
};

export default function MuscleFocusCard({
  week, month, weekEstimate, monthEstimate, initialPeriod = 7, period: controlledPeriod,
  onPeriodChange, policy, initialSelected, className,
}: MuscleFocusCardProps) {
  const { t, lang } = useLang();
  const [ownPeriod, setOwnPeriod] = useState<7 | 30>(initialPeriod);
  const period = controlledPeriod ?? ownPeriod;
  const setPeriod = (next: 7 | 30) => {
    setOwnPeriod(next);
    onPeriodChange?.(next);
  };
  const [selected, setSelected] = useState<MuscleId | null>(initialSelected ?? null);
  const dated = period === 7 ? week : month;
  const estimate = period === 7 ? weekEstimate : monthEstimate;
  // The dated map wins whenever it has anything to show. The estimate only steps in
  // when the honest answer would be an empty body, and it says so on the card.
  const usingEstimate = dated.totals.workingSets === 0 && (estimate?.totals.workingSets ?? 0) > 0;
  const summary = usingEstimate && estimate ? estimate : dated;
  const max = useMemo(() => Math.max(...summary.muscles.map((m) => m.estimated), 0), [summary]);
  const top = summary.muscles.filter((m) => m.estimated > 0).slice(0, 6);
  const selectedRow = summary.muscles.find((m) => m.muscle === selected) || null;
  // A package cap is a fixed count of regions in the catalogue's own order, so the same
  // member always sees the same subset and opening the card never spends anything.
  const visibleRegions = selected && policy
    ? new Set(selectRegionsForMuscle(selected, policy).map((region) => region.id))
    : null;
  const selectedRegions = summary.regions.filter(
    (r) => r.muscle === selected && r.estimated > 0 && (!visibleRegions || visibleRegions.has(r.region)),
  );
  const hiddenRegionCount = selected && visibleRegions
    ? summary.regions.filter((r) => r.muscle === selected && r.estimated > 0 && !visibleRegions.has(r.region)).length
    : 0;
  const hasData = summary.totals.workingSets > 0;
  const confidence = summary.coverage.confidence;
  // A member whose sets all carry their own performance time has nothing to qualify:
  // no association caveat and no confidence chip.
  const associated = summary.totals.datedBySessionSets > 0;
  const stampedShare = summary.totals.workingSets > 0
    ? summary.totals.datedByPerformedSets / summary.totals.workingSets
    : 0;
  const showConfidence = !hasData || stampedShare < 1;
  // Reasons already spelled out as a counted line underneath are not repeated.
  const shownReasons = summary.coverage.reasons.filter(
    (reason) => reason !== 'some-sets-dated-from-edit'
      && reason !== 'some-sets-have-no-training-date'
      // The association caveat below already says this.
      && reason !== 'dates-are-session-associations',
  );

  return (
    <section
      className={`gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-3 sm:p-4 space-y-3 ${className || ''}`}
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
    >
      <header className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
            <Activity className="w-4 h-4 text-emerald-400" />
            {t('anatomy.title')}
          </h3>
          <p className="text-[11px] text-neutral-400 mt-0.5">{t('anatomy.sub')}</p>
        </div>
        <div className="flex shrink-0 rounded-lg border border-white/10 bg-black/40 p-0.5" role="tablist">
          {([7, 30] as const).map((days) => (
            <button
              key={days}
              type="button"
              role="tab"
              aria-selected={period === days}
              onClick={() => setPeriod(days)}
              className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                period === days ? 'bg-emerald-500/20 text-emerald-300' : 'text-neutral-400'
              }`}
            >
              {days === 7 ? t('anatomy.period7') : t('anatomy.period30')}
            </button>
          ))}
        </div>
      </header>

      <div className="flex items-center gap-3 flex-wrap text-[11px] text-neutral-400">
        <span className="text-white font-bold gym-num">{summary.totals.workingSets}</span>
        <span>{t('anatomy.sets')}</span>
        <span className="text-neutral-600">·</span>
        <span>
          {summary.totals.datedBySessionSets + summary.totals.datedByPerformedSets} {t('anatomy.fromSessions')}
        </span>
        {showConfidence && (
        <span className={`ms-auto px-2 py-0.5 rounded-full border text-[10px] font-semibold ${
          confidence === 'none'
            ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
            : confidence === 'low'
              ? 'border-amber-500/30 bg-amber-500/5 text-amber-200'
              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
        }`}>
          {t(`anatomy.confidence.${confidence}`)}
        </span>
        )}
      </div>

      {confidence === 'low' && associated && (
        <p className="text-[10px] text-neutral-500">{t('anatomy.confidence.lowWhy')}</p>
      )}

      <BodyMap
        summary={summary}
        lang={lang}
        selected={selected}
        onSelect={setSelected}
        labels={{ front: t('anatomy.front'), back: t('anatomy.back') }}
      />

      {!hasData && (
        <div className="rounded-xl border border-dashed border-amber-500/30 bg-amber-500/5 p-3">
          <p className="text-xs font-semibold text-amber-200">{t('anatomy.empty.title')}</p>
          <p className="text-[11px] text-amber-200/70 mt-1">{t('anatomy.empty.hint')}</p>
        </div>
      )}

      {selectedRow && (
        <div className="rounded-xl border border-white/10 bg-black/30 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-white flex items-center gap-1.5">
              {selectedRow.label[lang]}
              <span className={`px-1.5 py-0.5 rounded-full border text-[9px] font-semibold ${selectedRow.direct > 0 ? 'border-sky-400/40 bg-sky-400/10 text-sky-300' : 'border-dashed border-sky-200/30 bg-sky-200/5 text-sky-200/80'}`}>
                {t(selectedRow.direct > 0 ? 'anatomy.role.primary' : 'anatomy.role.synergist')}
              </span>
            </p>
            <p className="text-[11px] text-neutral-400">
              <span className="gym-num text-emerald-300 font-bold">{selectedRow.direct}</span> {t('anatomy.direct')}
              {selectedRow.assisted > 0 && (
                <span className="text-neutral-500"> · {t('anatomy.assistsAt')} {selectedRow.assisted}</span>
              )}
            </p>
          </div>
          {selectedRow.direct === 0 && selectedRow.assisted > 0 && (
            <p className="text-[11px] text-sky-200/70 mt-1">{t('anatomy.synergistNote')}</p>
          )}
          {selectedRegions.length > 0 ? (
            <ul className="mt-1.5 space-y-1">
              {selectedRegions.map((region) => (
                <li key={region.region} className="flex items-center gap-2 text-[11px] text-neutral-300">
                  <span className="w-28 truncate">{region.label[lang]}</span>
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
          ) : (
            <p className="text-[11px] text-neutral-500 mt-1">{t('anatomy.regionsNone')}</p>
          )}
          {hiddenRegionCount > 0 && (
            <p className="text-[10px] text-amber-200/70 mt-1 flex items-center gap-1.5">
              <Info className="w-3 h-3 shrink-0" />
              {t('anatomy.regionsCapped')}
            </p>
          )}
        </div>
      )}

      {top.length > 0 && (
        <ul className="space-y-1">
          {top.map((row) => (
            <li key={row.muscle}>
              <button
                type="button"
                onClick={() => setSelected(selected === row.muscle ? null : row.muscle)}
                className="w-full flex items-center gap-2 text-[11px] text-neutral-300"
              >
                <span className="w-24 truncate text-start">{row.label[lang]}</span>
                {row.direct === 0 && row.assisted > 0 && (
                  <span className="shrink-0 px-1 py-px rounded-full border border-dashed border-sky-200/30 text-[9px] text-sky-200/80">{t('anatomy.role.synergist')}</span>
                )}
                <span className="flex-1 h-2 rounded-full bg-white/10 overflow-hidden">
                  <span className={`block h-full ${row.direct > 0 ? 'bg-emerald-400/70' : 'bg-sky-200/40'}`} style={{ width: `${max > 0 ? Math.round((row.estimated / max) * 100) : 0}%` }} />
                </span>
                <span className="gym-num w-9 text-end text-neutral-400">{row.estimated}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="rounded-xl bg-black/25 border border-white/5 p-2.5 space-y-1">
        {usingEstimate && (
          <p className="text-[11px] text-amber-200/80 flex items-start gap-1.5" data-testid="anatomy-estimate">
            <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span>{t('anatomy.estimateNote')}</span>
          </p>
        )}
        {summary.totals.editDatedSets > 0 && (
          <p className="text-[11px] text-amber-200/80 flex items-start gap-1.5">
            <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span>
              <b className="gym-num">{summary.totals.editDatedSets}</b> {t('anatomy.excludedEdit')}
            </span>
          </p>
        )}
        {summary.totals.lateLoggedSets > 0 && (
          <p className="text-[11px] text-amber-200/80 flex items-start gap-1.5">
            <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span>
              <b className="gym-num">{summary.totals.lateLoggedSets}</b> {t('anatomy.excludedLate')}
            </span>
          </p>
        )}
        {summary.totals.ambiguousDateSets > 0 && (
          <p className="text-[11px] text-neutral-400">
            <b className="gym-num">{summary.totals.ambiguousDateSets}</b> {t('anatomy.ambiguous')}
          </p>
        )}
        {summary.unmapped.length > 0 && (
          <p className="text-[11px] text-neutral-400">
            <b className="gym-num">{summary.unmapped.reduce((sum, row) => sum + row.sets, 0)}</b> {t('anatomy.unmapped')}
            <span className="text-neutral-500"> · {summary.unmapped.map((row) => row.name).join(', ')}</span>
          </p>
        )}
        {shownReasons.length > 0 && (
          <p className="text-[10px] text-neutral-500">
            {shownReasons.map((reason) => t(REASON_KEY[reason] || reason)).join(' · ')}
          </p>
        )}
        {associated && <p className="text-[10px] text-neutral-500">{t('anatomy.assocNote')}</p>}
        {summary.totals.datedByPerformedSets > 0 && (
          <p className="text-[10px] text-neutral-500">{t('anatomy.performedAtNote')}</p>
        )}
        <p className="text-[10px] text-neutral-500">{t('anatomy.notActivation')}</p>
      </div>
    </section>
  );
}
