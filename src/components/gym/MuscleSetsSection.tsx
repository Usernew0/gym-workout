/**
 * The sets-per-muscle section of Progress: a window picker and the chart.
 *
 * It reads the plan the Progress tab is showing, the same way the rest of that tab does, so
 * the numbers on screen belong to what the member is looking at. The window is the only
 * thing the member chooses; nothing else is computed locally that the aggregation did not
 * already count.
 */
import React, { useMemo, useState } from 'react';
import { useLang } from '../../lib/lang';
import { SEED_CATALOG } from '../../lib/exerciseCatalog/catalog.seed';
import { aggregateMuscleFocus, buildCatalog } from '../../lib/exerciseCatalog/index.js';
import type { WorkoutPlan } from '../../types';
import MuscleSetChart from './MuscleSetChart';

export interface MuscleSetsSectionProps {
  plans: WorkoutPlan[];
  /** Injected for a proof or a preview; the app passes nothing and the clock is used. */
  now?: string | Date;
}

const MuscleSetsSection: React.FC<MuscleSetsSectionProps> = ({ plans, now }) => {
  const { t } = useLang();
  const [windowDays, setWindowDays] = useState<7 | 30>(30);
  const index = useMemo(() => buildCatalog(SEED_CATALOG), []);
  const summary = useMemo(
    () => aggregateMuscleFocus(plans, { now: now ?? new Date(), windowDays, index }),
    [plans, windowDays, index, now],
  );

  return (
    <div className="space-y-2" data-muscle-section>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-neutral-400">
          {t('muscleSection.title')}
        </span>
        <div className="flex items-center gap-1">
          {([7, 30] as const).map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => setWindowDays(days)}
              aria-pressed={windowDays === days}
              className={`h-7 px-2 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                windowDays === days
                  ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                  : 'bg-white/5 border-white/10 text-neutral-400 hover:text-neutral-200'
              }`}
            >
              {days === 7 ? t('anatomy.period7') : t('anatomy.period30')}
            </button>
          ))}
        </div>
      </div>
      <MuscleSetChart
        summary={summary}
        windowLabel={windowDays === 7 ? t('anatomy.period7') : t('anatomy.period30')}
      />
    </div>
  );
};

export default MuscleSetsSection;
