/**
 * One set's row inside the exercise card: the set number with its type marker, the weight
 * and reps fields, the RPE field, the sheet's RIR reading and the per-set rest timer.
 *
 * It was inline JSX inside GymApp, which meant the row could not be rendered on its own and
 * so could never be looked at outside the running app. The move is mechanical: every
 * handler and every timer value arrives as a prop, and the component owns nothing.
 */
import React from 'react';
import { Pause, Play, RotateCcw, Timer } from 'lucide-react';
import { useLang } from '../../lib/lang';
import { fill } from '../../lib/i18n';
import SetTypeButton from './SetTypeButton';
import type { SetLogEntry, WeightUnit, WorkoutExercise } from '../../types';

export interface SetRowTimer {
  isThisTimer: boolean;
  isTimerRunning: boolean;
  isTimerDone: boolean;
  remainingSeconds: number;
  defaultRestSeconds: number;
}

export interface SetEntryRowProps {
  setRow: SetLogEntry;
  sIdx: number;
  setUnit: WeightUnit;
  ex: WorkoutExercise;
  prevForThisSet?: SetLogEntry;
  showRpe: boolean;
  hasSheetRirDisplay: boolean;
  rowGridClasses: string;
  sheetRirDisplay: string;
  isSuperset: boolean;
  rtl: boolean;
  timer: SetRowTimer;
  formatClock: (seconds: number) => string;
  onField: (field: 'weight' | 'reps' | 'rpe' | 'unit', value: string) => void;
  /** Tells the card this row's weight is the one being worked on, so the plate panel follows it. */
  onFocusWeight?: () => void;
  onBlur: () => void;
  onCycleType: () => void;
  onTimerToggle: () => void;
  onTimerStop: () => void;
}

const SetEntryRow: React.FC<SetEntryRowProps> = ({
  setRow, sIdx, setUnit, ex, prevForThisSet, showRpe, hasSheetRirDisplay, rowGridClasses,
  sheetRirDisplay, isSuperset, rtl, timer, formatClock, onField, onBlur, onCycleType,
  onTimerToggle, onTimerStop, onFocusWeight,
}) => {
  const { t } = useLang();
  return (
      <div
        
        className={`grid ${rowGridClasses} items-center`}
      >
        <SetTypeButton
          setNumber={sIdx + 1}
          setType={setRow.setType}
          isSuperset={isSuperset}
          setLabel={t('sheet.set')}
          typeLabel={t(`setType.${setRow.setType || 'working'}`)}
          hint={t('setType.hint')}
          onCycle={() => onCycleType()}
        />

        {/* Weight */}
        <div className="relative flex items-center min-w-0">
          <span className={`hidden sm:block absolute left-2.5 text-xs font-mono text-neutral-500 pointer-events-none ${rtl ? '' : 'uppercase'}`}>{t('sheet.wt')}</span>
          <input
            type="text"
            inputMode="decimal"
            value={setRow.weight}
            onChange={(e) => onField('weight', e.target.value)}
            onFocus={() => onFocusWeight?.()}
            onBlur={(e) => onBlur()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                (e.currentTarget as HTMLInputElement).blur();
              }
            }}
            placeholder={prevForThisSet?.weight || '0'}
            aria-label={`${t('gym.set')} ${sIdx + 1} ${t('gym.weight')} (${setUnit})`}
            className="w-full min-w-0 h-11 sm:h-auto bg-neutral-900 border border-white/15 focus:border-red-500/70 rounded-lg pl-2 pr-10 sm:pl-8 sm:pr-11 sm:py-1.5 text-base sm:text-xs text-white font-mono font-semibold outline-none rd-set-input"
          />
          <button
            type="button"
            onClick={() => onField('unit', setUnit === 'kg' ? 'lbs' : 'kg')}
            aria-label={t('ar.kgLbs')}
            className="rd-unit-btn absolute right-1 h-8 sm:h-auto px-1.5 sm:py-0.5 rounded-md bg-white/10 active:bg-white/25 text-xs font-bold uppercase text-neutral-200 cursor-pointer"
          >
            {setUnit}
          </button>
        </div>

        {/* Reps */}
        <label className="relative flex items-center min-w-0">
          <span className="hidden sm:block absolute left-2 text-xs uppercase font-mono text-neutral-500 pointer-events-none">{t('ex.reps')}</span>
          <input
            type="text"
            inputMode="numeric"
            value={setRow.reps}
            onChange={(e) => onField('reps', e.target.value)}
            onBlur={(e) => onBlur()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                (e.currentTarget as HTMLInputElement).blur();
              }
            }}
            placeholder={prevForThisSet?.reps || '0'}
            aria-label={`${t('gym.set')} ${sIdx + 1} ${t('gym.reps')}`}
            className="w-full min-w-0 h-11 sm:h-auto bg-neutral-900 border border-white/15 focus:border-red-500/70 rounded-lg px-1.5 sm:pl-11 sm:pr-2 sm:py-1.5 text-base sm:text-xs text-white font-mono font-semibold outline-none rd-set-input"
          />
        </label>

        {/* Conditional RPE (only if sheet/plan includes RPE column) */}
        {showRpe && (
          <label className="relative flex items-center min-w-0">
            <span className="hidden sm:block absolute left-2 text-xs uppercase font-mono text-neutral-500 pointer-events-none">RPE</span>
            <input
              type="text"
              inputMode="decimal"
              value={setRow.rpe || ''}
              onChange={(e) => onField('rpe', e.target.value)}
              onBlur={(e) => onBlur()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  (e.currentTarget as HTMLInputElement).blur();
                }
              }}
              placeholder={ex.targetRpe || prevForThisSet?.rpe || 'RPE'}
              aria-label={`${t('gym.set')} ${sIdx + 1} RPE`}
              className="w-full min-w-0 h-11 sm:h-auto bg-neutral-900 border border-white/15 focus:border-amber-500/70 rounded-lg px-1 sm:pl-9 sm:pr-2 sm:py-1.5 text-base sm:text-xs text-amber-200 font-mono font-semibold outline-none rd-set-input"
            />
          </label>
        )}

        {/* Read-only RIR / RIP display (only rendered when RIR content exists in workout sheet) */}
        {hasSheetRirDisplay && (
          <div
            title={sheetRirDisplay ? fill(t('gym.sheetRir'), { v: sheetRirDisplay }) : t('gym.noRir')}
            aria-label={fill(t('gym.setSheetRir'), { n: sIdx + 1 })}
            className={`h-11 sm:h-auto sm:py-1.5 px-1 sm:px-2 rounded-lg border font-mono text-xs flex items-center justify-center sm:justify-between gap-1 select-text ${
              sheetRirDisplay
                ? 'bg-sky-950/35 border-sky-500/30 text-sky-200'
                : 'bg-neutral-900/40 border-white/10 text-neutral-600'
            }`}
          >
            <span className="hidden sm:inline text-xs uppercase text-sky-400/80">RIR</span>
            <span className="whitespace-nowrap font-semibold">{sheetRirDisplay || '—'}</span>
          </div>
        )}

  {/* User-Controlled Per-Set Rest Timer */}
  <div className="flex items-center gap-1 justify-end shrink-0">
    <button
      type="button"
      onClick={() => onTimerToggle()}
      aria-label={
        timer.isThisTimer
          ? timer.isTimerRunning
            ? fill(t('gym.restTimerPauseWith'), { clock: formatClock(timer.remainingSeconds) })
            : timer.isTimerDone
            ? fill(t('gym.restTimerRestart'), { s: timer.defaultRestSeconds })
            : t('gym.restTimerResume')
          : fill(t('gym.restTimerStartFor'), { s: timer.defaultRestSeconds, n: sIdx + 1 })
      }
      title={
        timer.isThisTimer
          ? timer.isTimerRunning
            ? t('gym.restTimerPause')
            : t('gym.restTimerResume')
          : fill(t('gym.restTimerStart'), { s: timer.defaultRestSeconds })
      }
      className={`h-11 sm:h-auto sm:py-1.5 px-1.5 sm:px-2.5 rounded-lg border text-xs font-mono tabular-nums font-bold inline-flex items-center justify-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
        timer.isTimerDone
          ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
          : timer.isTimerRunning
          ? 'bg-amber-500/25 border-amber-400/60 text-amber-200'
          : timer.isThisTimer
          ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
          : 'bg-white/5 hover:bg-amber-500/15 border-white/10 hover:border-amber-400/40 text-neutral-300 hover:text-amber-200'
      }`}
    >
      {timer.isTimerRunning ? (
        <Pause className="w-3 h-3 shrink-0 max-[22rem]:hidden" />
      ) : timer.isThisTimer && !timer.isTimerDone ? (
        <Play className="w-3 h-3 shrink-0 max-[22rem]:hidden" />
      ) : (
        <Timer className="w-3.5 h-3.5 shrink-0 max-[22rem]:hidden" />
      )}
      {timer.isThisTimer ? (
        <span>{timer.isTimerDone ? t('gym.timerDone') : formatClock(timer.remainingSeconds)}</span>
      ) : (
        <>
          <span className="hidden sm:inline">{fill(t('gym.restLabel'), { s: timer.defaultRestSeconds })}</span>
          <span className="sm:hidden text-xs">{timer.defaultRestSeconds}s</span>
        </>
      )}
    </button>

    {timer.isThisTimer && (
      <button
        type="button"
        onClick={onTimerStop}
        aria-label={fill(t('gym.resetSetTimer'), { n: sIdx + 1 })}
        title={t('ar.resetStopwatch')}
        className="h-11 sm:h-7 w-7 inline-flex items-center justify-center rounded-lg bg-white/5 hover:bg-red-500/20 border border-white/10 text-neutral-400 hover:text-red-300 cursor-pointer shrink-0"
      >
        <RotateCcw className="w-3 h-3" />
      </button>
    )}
  </div>
</div>
  );
};

export default SetEntryRow;
