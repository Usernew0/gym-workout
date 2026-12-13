/**
 * The workouts a member already recorded outside the plan, for one day.
 *
 * The props are exactly what the loader hands over: the sessions it read, newest day first, already
 * through the read-side sanity pass, and the local day the recording card is on. This component
 * filters to that day and shows it; it does not re-check the documents and does not reshape them,
 * so there is one place where a session is judged and it is not here.
 *
 * Nothing on the day means nothing on screen: no header, no empty state, no zero.
 *
 * What the card is careful about is what a session left out. A warm-up and a set with no numbers are
 * named under the counts rather than quietly missing from them, because a member comparing their
 * sheet to the screen will notice the difference before they notice anything else.
 */
import React from 'react';
import { Clock, Dumbbell } from 'lucide-react';
import { useLang } from '../../lib/lang';
import { summariseSession, summaryLineParts, type FreeSession, type SessionSummary } from '../../lib/freeSession';
import { phraseForCount } from '../../lib/counts';
import type { WeightUnit } from '../../types';

export interface FreeSessionListProps {
  /** Exactly what the loader returns: newest day first, already sanity-checked. */
  sessions: FreeSession[];
  /** The local day the recording card is on, YYYY-MM-DD. */
  day: string;
  /** The unit the numbers are shown in. */
  unit?: WeightUnit;
}

const fill = (template: string, values: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));

const fmt = (value: number): string => String(Math.round(value * 10) / 10);

const formatDay = (dateISO: string, lang: string): string => {
  const ms = Date.parse(`${dateISO}T12:00:00Z`);
  if (!Number.isFinite(ms)) return dateISO;
  return new Date(ms).toLocaleDateString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
    day: 'numeric', month: 'short', year: 'numeric',
  });
};

const FreeSessionList: React.FC<FreeSessionListProps> = ({ sessions, day, unit = 'kg' }) => {
  const { t, lang } = useLang();
  const onDay = sessions.filter((session) => session.date === day);
  if (onDay.length === 0) return null;

  const incompleteOf = (summary: SessionSummary): number =>
    summary.excluded.filter((row) => row.reason === 'incomplete').length;
  /** Sets the loader's own check set aside. Its codes are its own, so they are named as a group. */
  const refusedOf = (summary: SessionSummary): number =>
    summary.excluded.filter((row) => typeof row.reason === 'number').length;

  const rows: { session: FreeSession; summary: SessionSummary }[] = onDay.map((session) => ({
    session,
    summary: summariseSession(session, unit),
  }));

  return (
    <div className="rd-free-list rounded-xl border border-white/10 bg-neutral-900/70 p-3 space-y-2.5" data-free-list={day}>
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-neutral-300">
          <Dumbbell className="w-3 h-3" /> {t('free.list.title')}
        </span>
        <span className="text-[10px] text-neutral-500">
          <bdi dir="auto">{formatDay(day, lang)}</bdi>
        </span>
      </div>

      {rows.map(({ session, summary }) => {
        const incomplete = incompleteOf(summary);
        const refused = refusedOf(summary);
        return (
        <div key={session.id} className="rounded-lg border border-white/10 bg-black/40 p-2 space-y-1.5" data-free-saved-session={session.id}>
          <div className="flex items-start justify-between gap-2">
            <span className="text-[11px] font-semibold text-white">
              {session.title || t('free.list.untitled')}
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] text-neutral-500" data-free-list-duration={summary.durationMinutes ?? ''}>
              <Clock className="w-3 h-3" />
              {summary.durationMinutes !== null
                ? fill(t('free.duration'), { n: summary.durationMinutes })
                : t(`free.noDuration.${summary.durationMissing || 'noStart'}`)}
            </span>
          </div>

          {session.exercises.map((exercise) => (
            <div key={exercise.id} className="space-y-0.5">
              <p className="text-[10px] text-neutral-300">
                {exercise.name}
                {!exercise.catalogueId && (
                  <span className="ml-1.5 text-[9px] text-amber-300/80">{t('free.unmatched')}</span>
                )}
              </p>
              <p className="text-[10px] leading-relaxed text-neutral-400">
                {exercise.sets.filter((set) => (set.weight || '').trim() !== '' || (set.reps || '').trim() !== '').map((set) => (
                  <span key={set.setNumber} className="inline-block mr-2">
                    <bdi dir="ltr">{set.weight || '-'} {unit} x {set.reps || '-'}</bdi>
                    {(set.setType || 'working') !== 'working' && (
                      <span className="ml-1 text-[9px] text-amber-300/80">{t(`setType.${set.setType}`)}</span>
                    )}
                  </span>
                ))}
              </p>
            </div>
          ))}

          <p className="text-[10px] text-neutral-400" data-free-list-summary={`${summary.workingSets}-${summary.warmupSets}-${Math.round(summary.volumeKg)}`}>
            {(() => {
              const parts = summaryLineParts(summary, unit);
              return [
                `${t('free.list.working')}: ${phraseForCount(lang, 'set', parts.working)}`,
                parts.warmup === null ? null : `${t('free.list.warmup')}: ${phraseForCount(lang, 'set', parts.warmup)}`,
                `${t('free.list.moved')}: ${parts.moved.toLocaleString('en-US')} ${parts.unit}`,
              ].filter(Boolean).join(' · ');
            })()}
          </p>

          {/* Only sets the member cannot see in the list are named here. A warm-up is already a
              quantity of its own in the counts above, and naming it again as "not counted" made the
              two lines contradict each other while both were true. */}
          {incomplete > 0 && (
            <p className="text-[10px] text-neutral-500" data-free-excluded={incomplete} data-free-excluded-reason="incomplete">
              {fill(t('free.list.excluded.incomplete'), { value: phraseForCount(lang, 'set', incomplete) })}
            </p>
          )}
          {refused > 0 && (
            <p className="text-[10px] text-neutral-500" data-free-excluded={refused} data-free-excluded-reason="refused">
              {fill(t('free.list.excluded.refused'), { value: phraseForCount(lang, 'set', refused) })}
            </p>
          )}
        </div>
        );
      })}
    </div>
  );
};

export default FreeSessionList;
