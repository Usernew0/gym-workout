/**
 * The records line inside one exercise card.
 *
 * It shows what the member's own logged sets say: the best set, an estimated 1RM that is
 * labelled as an estimate, the last five sessions, and a badge when the set just saved
 * beat the member's own history. An exercise whose name the catalogue has never seen is
 * shown as unmatched rather than being given someone else's records.
 */
import React from 'react';
import { useLang } from '../../lib/lang';
import { fromKg, type ExerciseRecords, type RecordEvent } from '../../lib/exerciseCatalog/records';
import type { WeightUnit } from '../../types';

const fmt = (value: number): string => {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
};

const weightLabel = (kg: number, unit: WeightUnit) => `${fmt(fromKg(kg, unit))} ${unit}`;

const dateLabel = (at: number | null, lang: 'en' | 'ar', fallback: string): string => {
  if (at === null) return fallback;
  try {
    return new Date(at).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB', {
      day: 'numeric', month: 'short',
    });
  } catch {
    return fallback;
  }
};

export interface ExerciseRecordsProps {
  /** Absent when this exercise has no logged sets yet. */
  records?: ExerciseRecords;
  /** True when the plan's exercise name did not resolve to a catalogue entry. */
  unmatched?: boolean;
  unit: WeightUnit;
  /** Set when the save that just landed beat the member's own history. */
  record?: RecordEvent | null;
}

const ExerciseRecordsCard: React.FC<ExerciseRecordsProps> = ({ records, unmatched, unit, record }) => {
  const { t, lang } = useLang();

  if (unmatched) {
    return (
      <div className="rd-records rd-records-unmatched rounded-xl border border-amber-400/30 bg-amber-950/20 px-2.5 py-2">
        <p className="text-[11px] leading-relaxed text-amber-200">
          {t('records.unmatched')}
        </p>
      </div>
    );
  }

  if (!records || records.sets === 0) return null;

  const best = records.bestSet;
  const heaviest = records.bestWeight;

  return (
    <div className="rd-records rounded-xl border border-white/10 bg-black/40 px-2.5 py-2 space-y-1.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">
          {t('records.title')}
        </span>
        {record && (
          <span
            className="rd-records-pr inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-200"
            data-record-kind={record.kind}
          >
            {record.kind === 'oneRepMax' ? t('records.prEstimate') : t('records.prWeight')}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[11px] text-neutral-300">
        {best && (
          <span>
            <span className="text-neutral-500">{t('records.bestSet')} </span>
            <span className="font-semibold text-white">
              {weightLabel(best.weightKg, unit)} × {best.reps}
            </span>
          </span>
        )}
        {heaviest && best && heaviest.setNumber !== best.setNumber && (
          <span>
            <span className="text-neutral-500">{t('records.bestWeight')} </span>
            <span className="font-semibold text-white">{weightLabel(heaviest.weightKg, unit)}</span>
          </span>
        )}
        {records.oneRepMax && (
          <span title={t('records.estimateNote')}>
            <span className="text-neutral-500">{t('records.est1rm')} </span>
            <span className="font-semibold text-white">{weightLabel(records.oneRepMax.kg, unit)}</span>
            <span className="text-neutral-500"> · {t('records.estimateShort')}</span>
          </span>
        )}
      </div>

      {records.oneRepMaxSkipped > 0 && !records.oneRepMax && (
        <p className="text-[10px] text-neutral-500">{t('records.tooManyReps')}</p>
      )}

      {records.sessions.length > 0 && (
        <div className="space-y-0.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
            {t('records.lastSessions')}
          </span>
          <ul className="space-y-0.5">
            {records.sessions.map((session) => (
              <li
                key={`${session.planId}-${session.weekKey}`}
                className="flex flex-wrap items-center gap-x-2 text-[11px] text-neutral-400"
              >
                <span className="text-neutral-300">
                  {dateLabel(session.at, lang, `${t('records.week')} ${session.weekKey.replace(/^w/i, '')}`)}
                </span>
                {session.topSet && (
                  <span>
                    {weightLabel(session.topSet.weightKg, unit)} × {session.topSet.reps}
                  </span>
                )}
                <span className="text-neutral-600">
                  {session.sets} {session.sets === 1 ? t('records.setOne') : t('records.sets')}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="text-[10px] leading-relaxed text-neutral-600">{t('records.estimateNote')}</p>
      <p className="text-[10px] leading-relaxed text-neutral-600">{t('records.ownHistoryOnly')}</p>
    </div>
  );
};

export default ExerciseRecordsCard;
