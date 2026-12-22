/**
 * The streak and the month, on one card.
 *
 * Every number here comes from lib/streak, and the card's job is to say what the numbers are
 * and what they are not. Two lines exist only to be honest: a count of imported sets that carry
 * no date and so cannot be counted, and a note that warm-ups are left out. Both appear only
 * when they are true, so a clean record is not padded with zeros.
 */
import React from 'react';
import { CalendarDays, Flame } from 'lucide-react';
import { useLang } from '../../lib/lang';
import { monthReport, streaks, type DayScan } from '../../lib/streak';
import { nounForCount, phraseForCount } from '../../lib/counts';
import type { WeightUnit } from '../../types';

export interface StreakMonthCardProps {
  scan: DayScan;
  /** Today in the member's own timezone, YYYY-MM-DD. */
  todayISO: string;
  /** The month to report, YYYY-MM. */
  month: string;
  /** The unit the volume is shown in. The scan itself is always in kilograms. */
  unit?: WeightUnit;
  /**
   * The imported-set count from the same aggregation the body map reads, when the caller has it.
   *
   * The card used to print the scanner's own "sets I could not place", which is a different
   * question from the map's "sets with no date and no session": on the live member the two read
   * 309 and 302 for the same plan, and a card beside a chart must never print a larger number
   * for the same fact. One computation, passed in, so the two cannot disagree again.
   */
  importedSets?: number;
}

const LB_PER_KG = 2.2046226218;

const fill = (template: string, values: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));

const fmtNumber = (value: number): string =>
  Math.abs(value) >= 1000 ? Math.round(value).toLocaleString('en-US') : String(Math.round(value * 10) / 10);

const StreakMonthCard: React.FC<StreakMonthCardProps> = ({ scan, todayISO, month, unit = 'kg', importedSets }) => {
  const { t, lang } = useLang();
  const run = streaks(scan.days, todayISO);
  const report = monthReport(scan, month);
  const undatedSets = importedSets ?? report.undatedSets;
  const volume = unit === 'lbs' ? report.volumeKg * LB_PER_KG : report.volumeKg;

  return (
    <div className="rd-streak rounded-xl border border-white/10 bg-neutral-900/70 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-neutral-300">
          <Flame className="w-3 h-3" /> {t('streak.title')}
        </span>
        <span className="text-[10px] text-neutral-500">
          <CalendarDays className="inline w-3 h-3 mr-1" />
          <bdi>{month}</bdi>
        </span>
      </div>
      {/* The card counts one plan: the one this screen is showing. Said here because the
          progress tab's map counts every plan the member owns, and without this line the
          two read as the same number disagreeing with itself. */}
      <p className="text-[10px] text-neutral-500" data-testid="month-card-scope">{t('streak.scopePlan')}</p>

      <div className="flex items-end gap-3">
        <div>
          <p className="text-[26px] font-black leading-none text-white" data-streak-current={run.current}>
            <bdi>{run.current}</bdi>
          </p>
          <p className="mt-0.5 text-[10px] text-neutral-400">
            {fill(t('streak.inARow'), { noun: nounForCount(lang, 'day', run.current) })}
          </p>
        </div>
        <div className="pb-0.5 space-y-0.5">
          <p className="text-[10px] text-neutral-500">
            {run.current === 0
              ? t('streak.noRunYet')
              : run.trainedToday ? t('streak.todayLogged') : t('streak.todayNotYet')}
          </p>
          <p className="text-[10px] text-neutral-500">
            {fill(t('streak.longest'), { value: phraseForCount(lang, 'day', run.longest) })}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 border-t border-white/10 pt-2">
        <div>
          <p className="text-[14px] font-bold text-white" data-month-days={report.trainedDays}>
            <bdi>{report.trainedDays}</bdi>
          </p>
          <p className="text-[10px] text-neutral-500">
            {fill(t('streak.trained'), { noun: nounForCount(lang, 'day', report.trainedDays) })}
          </p>
        </div>
        <div>
          <p className="text-[14px] font-bold text-white" data-month-sets={report.workingSets}>
            <bdi>{report.workingSets}</bdi>
          </p>
          <p className="text-[10px] text-neutral-500">
            {fill(t('streak.working'), { noun: nounForCount(lang, 'set', report.workingSets) })}
          </p>
        </div>
        <div>
          <p className="text-[14px] font-bold text-white" data-month-volume={Math.round(volume)}>
            <bdi>{fmtNumber(volume)}</bdi> <span className="text-[10px] text-neutral-400">{unit}</span>
          </p>
          <p className="text-[10px] text-neutral-500">{t('streak.monthVolume')}</p>
        </div>
      </div>

      {report.firstDay && report.lastDay ? (
        <p className="text-[10px] text-neutral-500">
          {fill(t('streak.monthSpan'), { first: report.firstDay, last: report.lastDay })}
        </p>
      ) : (
        <p className="text-[10px] text-neutral-500">{t('streak.monthEmpty')}</p>
      )}

      {(undatedSets > 0 || report.warmupSets > 0) && (
        <div className="space-y-0.5">
          {undatedSets > 0 && (
            <p className="text-[10px] text-amber-300/80" data-streak-undated={undatedSets}>
              {fill(t('streak.importedSets'), { value: phraseForCount(lang, 'set', undatedSets) })}
            </p>
          )}
          {report.warmupSets > 0 && (
            <p className="text-[10px] text-neutral-500" data-streak-warmups={report.warmupSets}>
              {fill(t('streak.warmupsLeftOut'), { value: phraseForCount(lang, 'set', report.warmupSets) })}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

export default StreakMonthCard;
