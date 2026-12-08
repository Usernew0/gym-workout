import React from 'react';

interface IdleWarningProps {
  secondsLeft: number;
  minutes: number;
  onStay: () => void;
}

/**
 * Shown while the idle timer is running out. The button pushes the deadline back, so a person
 * who is reading rather than typing is not thrown out mid-thought.
 */
export const IdleWarning: React.FC<IdleWarningProps> = ({ secondsLeft, minutes, onStay }) => {
  const minuteLabel = `${minutes} minute${minutes === 1 ? '' : 's'}`;
  return (
    <div
      role="alertdialog"
      aria-live="assertive"
      className="fixed bottom-4 right-4 z-[9999] w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-amber-500/40 bg-neutral-950/95 p-4 shadow-2xl backdrop-blur"
    >
      <div className="flex items-start gap-2">
        <span className="mt-0.5 text-amber-300" aria-hidden="true">⏳</span>
        <div className="min-w-0">
          <div className="text-sm font-semibold text-amber-300">Still there?</div>
          <p className="mt-1 text-[11px] leading-relaxed text-neutral-300">
            No activity for a while. You will be signed out in{' '}
            <span className="font-bold text-white">{secondsLeft}</span> second{secondsLeft === 1 ? '' : 's'},
            because the site signs out after {minuteLabel} of inactivity.
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={onStay}
        className="mt-3 w-full rounded-xl bg-amber-500 px-3 py-2 text-xs font-bold text-black hover:bg-amber-400 cursor-pointer"
      >
        Stay signed in
      </button>
    </div>
  );
};

export default IdleWarning;
