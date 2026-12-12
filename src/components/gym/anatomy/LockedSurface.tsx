/**
 * The closed state for a surface the member's package does not open.
 *
 * One component for every locked surface, so the styling cannot drift from the charts
 * lock that shipped first. The `testId` is per surface (charts-locked, reference-locked)
 * so a selector still matches exactly one element; the markup and classes stay identical.
 */
import { Lock } from 'lucide-react';
import { useLang } from '../../../lib/lang';

export interface LockedSurfaceProps {
  testId: string;
  titleKey: string;
  hintKey: string;
}

export default function LockedSurface({ testId, titleKey, hintKey }: LockedSurfaceProps) {
  const { t } = useLang();
  return (
    <div
      data-testid={testId}
      className="gym-card h-48 rounded-xl border border-dashed border-white/10 bg-neutral-950/50 flex flex-col items-center justify-center text-center p-4 gap-1.5"
    >
      <Lock className="w-6 h-6 text-neutral-600" />
      <p className="text-xs font-semibold text-neutral-300">{t(titleKey)}</p>
      <p className="text-[11px] text-neutral-500 max-w-xs">{t(hintKey)}</p>
    </div>
  );
}
