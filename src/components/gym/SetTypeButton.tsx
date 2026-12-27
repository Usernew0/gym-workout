/**
 * The set number, which is also the set-type control.
 *
 * One tap cycles working -> warm-up -> drop -> failure. The number stays the thing you
 * read at a glance; the type is a letter and a colour, so a warm-up is visible in the row
 * without a second column on a phone.
 */
import React from 'react';
import type { SetType } from '../../types';

export const SET_TYPE_ORDER: SetType[] = ['working', 'warmup', 'drop', 'failure'];

export const nextSetType = (current?: SetType): SetType => {
  const index = SET_TYPE_ORDER.indexOf(current || 'working');
  return SET_TYPE_ORDER[(index + 1) % SET_TYPE_ORDER.length];
};

const MARKER: Record<Exclude<SetType, 'working'>, string> = { warmup: 'W', drop: 'D', failure: 'F' };

export interface SetTypeButtonProps {
  setNumber: number;
  setType?: SetType;
  isSuperset?: boolean;
  /** Localized word for the set, e.g. "Set". */
  setLabel: string;
  /** Localized name of the current type. */
  typeLabel: string;
  /** Localized explanation, shown as the tooltip. */
  hint: string;
  onCycle: () => void;
}

const SetTypeButton: React.FC<SetTypeButtonProps> = ({
  setNumber, setType, isSuperset, setLabel, typeLabel, hint, onCycle,
}) => {
  const type = setType || 'working';
  const tone = type === 'warmup'
    ? 'text-sky-200 bg-sky-500/20 border-sky-400/40'
    : type === 'drop'
    ? 'text-amber-200 bg-amber-500/20 border-amber-400/40'
    : type === 'failure'
    ? 'text-rose-200 bg-rose-500/25 border-rose-400/45'
    : isSuperset
    ? 'text-fuchsia-200 bg-fuchsia-500/20 border-fuchsia-400/35'
    : 'text-red-300 bg-red-500/10 border-red-500/20';

  return (
    <button
      type="button"
      onClick={onCycle}
      title={`${typeLabel} — ${hint}`}
      aria-label={`${setLabel} ${setNumber}: ${typeLabel}`}
      data-set-type={type}
      className={`rd-set-type h-11 sm:h-auto w-full px-2.5 sm:px-3 whitespace-nowrap flex items-center justify-center gap-0.5 text-xs font-mono font-bold border rounded-lg sm:py-1.5 cursor-pointer ${tone}`}
    >
      <span className="sm:hidden">{setNumber}</span>
      <span className="hidden sm:inline">{setLabel} <bdi dir="ltr">{setNumber}</bdi></span>
      {type !== 'working' && (
        <span className="text-[9px] font-bold uppercase leading-none">{MARKER[type]}</span>
      )}
    </button>
  );
};

export default SetTypeButton;
