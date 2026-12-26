/**
 * Ending a session, in one place.
 *
 * Two screens offer it - the dashboard hero and the plan's day card - so the control is a
 * component rather than a block of JSX in each: the confirm cannot exist in one and be
 * missing in the other.
 *
 * The first press asks and the second one writes, because ending a session is not undoable.
 * The sentence names the session it is about, and a session that has been open longer than
 * a session may claim says so and says what will be recorded instead.
 */
import { Check } from 'lucide-react';
import { useLang } from '../../lib/lang';
import { fill } from '../../lib/i18n';
import { SESSION_MAX_MINUTES, sessionMinutes } from '../../lib/sessionMinutes';
import type { WorkoutSession } from '../../types';

export interface SessionFinishControlProps {
  session: WorkoutSession;
  /** The clock the parent ticks, so the minutes here match the ones beside it. */
  now: number;
  /** Whether the first press has been made. Owned by the parent so a new session resets it. */
  armed: boolean;
  onArm: () => void;
  onCancel: () => void;
  onConfirm: () => void;
  /** The class for the button before it is armed, so each screen keeps its own styling. */
  buttonClass: string;
  remainingCount?: number;
}

export default function SessionFinishControl({
  session,
  now,
  armed,
  onArm,
  onCancel,
  onConfirm,
  buttonClass,
  remainingCount = 0,
}: SessionFinishControlProps) {
  const { t, lang } = useLang();
  const meter = sessionMinutes(session.startedAt, undefined, now);
  const startedLabel = new Date(session.startedAt).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

  if (!armed) {
    return (
      <button type="button" onClick={onArm} data-testid="finish-session" className={buttonClass}>
        <Check className="w-3.5 h-3.5" />
        {t('session.finish')}
        <span className="font-mono font-bold tabular-nums">
          <bdi dir="ltr">{meter.minutes}</bdi> {t('session.min')}
        </span>
      </button>
    );
  }

  return (
    <div
      role="alertdialog"
      aria-label={t('session.finishTitle')}
      data-testid="finish-session-confirm"
      className="w-full rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 space-y-2"
    >
      <p className="text-[11px] font-semibold text-amber-100 leading-snug">
        {meter.capped
          ? fill(t('session.finishCapped'), { started: startedLabel, cap: SESSION_MAX_MINUTES / 60 })
          : fill(t('session.finishAsk'), { started: startedLabel, minutes: meter.minutes })}
      </p>
      {remainingCount > 0 && (
        <p className="text-[11px] font-bold text-amber-200 leading-snug">
          {lang === 'ar' ? `لسه فيه ${remainingCount} تمرين ما اتعلمش عليهم Done. لو قفلت دلوقتي الجلسة هتتسجل كده.` : `${remainingCount} exercise${remainingCount === 1 ? '' : 's'} not marked done yet. Finishing now records the session as-is.`}
        </p>
      )}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onConfirm}
          data-testid="finish-session-confirm-yes"
          className="rounded-lg bg-rose-600 hover:bg-rose-500 px-2.5 py-1.5 text-[11px] font-bold text-white cursor-pointer"
        >
          {t('session.finishYes')}
        </button>
        <button
          type="button"
          onClick={onCancel}
          data-testid="finish-session-cancel"
          className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-neutral-200 cursor-pointer"
        >
          {t('session.finishNo')}
        </button>
      </div>
    </div>
  );
}
