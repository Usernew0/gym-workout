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
import React, { useState } from 'react';
import { Clock, Dumbbell, Trash2 } from 'lucide-react';
import { useLang } from '../../lib/lang';
import {
  SET_SIGN,
  summariseSession,
  summaryLineParts,
  type FreeSession,
  type SessionSummary,
} from '../../lib/freeSession';
import { countCase, phraseForCount } from '../../lib/counts';
import type { WeightUnit } from '../../types';

export interface FreeSessionListProps {
  /** Exactly what the loader returns: newest day first, already sanity-checked. */
  sessions: FreeSession[];
  /** The local day the recording card is on, YYYY-MM-DD. */
  day: string;
  /** The unit the numbers are shown in. */
  unit?: WeightUnit;
  /**
   * Deletes one saved session and says whether it went. Absent means the list is read-only, and
   * the control is not shown at all rather than shown and dead.
   *
   * The deletion is confirmed in place first: the row asks, and only a second press removes it.
   * A saved workout is the only copy of what the member did that day, so one mis-tap must not be
   * enough.
   */
  onDelete?: (id: string) => Promise<boolean> | boolean;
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

const FreeSessionList: React.FC<FreeSessionListProps> = ({ sessions, day, unit = 'kg', onDelete }) => {
  const { t, lang } = useLang();
  // Which row is asking for confirmation, which one is being deleted, and which one failed.
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);
  const remove = async (id: string) => {
    if (!onDelete) return;
    setDeletingId(id);
    setFailedId(null);
    let ok = true;
    try {
      ok = (await onDelete(id)) !== false;
    } catch {
      ok = false;
    }
    setDeletingId(null);
    setConfirmId(null);
    // The caller drops the row from the list it passes back in; a failure keeps it and says so.
    if (!ok) setFailedId(id);
  };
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
            {onDelete && (
              <button
                type="button"
                onClick={() => { setFailedId(null); setConfirmId(confirmId === session.id ? null : session.id); }}
                disabled={deletingId === session.id}
                aria-label={`${t('free.list.delete')} · ${session.title || t('free.list.untitled')}`}
                className="shrink-0 rounded p-1 text-neutral-400 hover:text-rose-300 hover:bg-white/10 cursor-pointer disabled:opacity-40"
                data-free-delete={session.id}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {onDelete && confirmId === session.id && (
            <div className="rounded border border-rose-400/30 bg-rose-500/10 px-2 py-1.5 space-y-1" data-free-delete-confirm={session.id}>
              <p className="text-[10px] text-rose-200">{t('free.list.deleteConfirm')}</p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => remove(session.id)}
                  disabled={deletingId === session.id}
                  className="rounded bg-rose-500 px-2 py-0.5 text-[10px] font-bold text-white cursor-pointer disabled:opacity-50"
                  data-free-delete-yes={session.id}
                >
                  {t('free.list.deleteYes')}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmId(null)}
                  className="rounded bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-neutral-200 cursor-pointer"
                  data-free-delete-no={session.id}
                >
                  {t('free.list.deleteNo')}
                </button>
              </div>
            </div>
          )}

          {failedId === session.id && (
            <p className="text-[10px] text-rose-300" data-free-delete-failed={session.id}>{t('free.list.deleteFailed')}</p>
          )}

          {session.exercises.map((exercise) => (
            <div key={exercise.id} className="space-y-0.5">
              <p className="text-[10px] text-neutral-300">
                {exercise.name}
                {!exercise.catalogueId && (
                  <span className="ml-1.5 text-[9px] text-amber-300/80">{t('free.unmatched')}</span>
                )}
              </p>
              <p className="text-[10px] leading-relaxed text-neutral-400">
                {/* A set the check set aside is named below, not shown as if it counted. */}
                {exercise.sets
                  .filter((set) => !set.excludedReason)
                  .filter((set) => (set.weight || '').trim() !== '' || (set.reps || '').trim() !== '')
                  .map((set) => (
                  <span key={set.setNumber} className="inline-block mr-2">
                    {/* The sign is its own element with margin on both sides: a space at this size
                        is too narrow to read as a separator. */}
                    <bdi dir="ltr">{(set.weight || '').trim() || '-'} {unit}</bdi>
                    <span className="mx-1 text-neutral-500">{SET_SIGN}</span>
                    <bdi dir="ltr">{(set.reps || '').trim() || '-'}</bdi>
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

          {(() => {
            // Two groups, because the member needs to know a set was left out, not which field the
            // check faulted on. A warm-up is shown and counted, so it is never one of these.
            //
            // The refused count is taken from the sets the loader faulted, which are exactly the
            // rows hidden above, so the line cannot disagree with the screen; a summary that does
            // not carry the fault forward would otherwise name nothing.
            const refused = session.exercises.reduce(
              (total, exercise) => total + exercise.sets.filter((set) => set.excludedReason).length,
              0,
            );
            const incomplete = summary.excluded.filter((row) => row.reason === 'incomplete').length;
            if (refused === 0 && incomplete === 0) return null;
            // The dual is not the plural with a different number: Arabic marks the case on the
            // subject and the dual takes its own verb, so that line comes from its own key whole.
            const line = (count: number, key: 'incomplete' | 'refused') =>
              fill(t(`free.list.excluded.${key}${countCase(lang, count) === 'two' ? '.two' : ''}`), {
                value: phraseForCount(lang, 'set', count),
              });
            return (
              <div className="space-y-0.5" data-free-excluded={refused + incomplete}>
                {incomplete > 0 && (
                  <p className="text-[10px] text-neutral-500" data-free-excluded-reason="incomplete">
                    {line(incomplete, 'incomplete')}
                  </p>
                )}
                {refused > 0 && (
                  <p className="text-[10px] text-neutral-500" data-free-excluded-reason="refused">
                    {line(refused, 'refused')}
                  </p>
                )}
              </div>
            );
          })()}
        </div>
        );
      })}
    </div>
  );
};

export default FreeSessionList;
