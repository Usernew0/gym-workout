/**
 * The map and the reference as one screen section.
 *
 * This is the integration point: a screen passes the member's plans and gets the body
 * map (session-dated only) plus the exercise reference. It builds the catalogue index
 * once, derives both windows from the same "now", and asks `resolveCatalogAccess` for
 * the visibility policy.
 *
 * Package wiring is deliberately absent: the policy here is the unlimited default until
 * the package workstream lands its resolved limits, which are passed straight into
 * `resolveCatalogAccess`. Nothing in this file reads a package document, and nothing here
 * enforces a cap: the server must re-derive the same policy before returning catalogue
 * rows.
 */
import { useMemo } from 'react';
import { Activity, Info } from 'lucide-react';
import type { WorkoutPlan } from '../../../types';
import { useLang } from '../../../lib/lang';
import { SEED_CATALOG } from '../../../lib/exerciseCatalog/catalog.seed';
import { buildCatalog } from '../../../lib/exerciseCatalog/catalog';
import { aggregateMuscleFocus } from '../../../lib/exerciseCatalog/aggregate';
import { resolveCatalogAccess } from '../../../lib/exerciseCatalog/access';
import { SAMPLE_VIDEOS } from '../../../lib/exerciseCatalog/sampleVideos';
import MuscleFocusCard from './MuscleFocusCard';
import ExerciseReference from './ExerciseReference';

export interface AnatomyScreenProps {
  plans: WorkoutPlan[];
  className?: string;
}

export default function AnatomyScreen({ plans, className }: AnatomyScreenProps) {
  const { t } = useLang();
  const now = useMemo(() => new Date().toISOString(), []);
  const index = useMemo(() => buildCatalog(SEED_CATALOG), []);
  // The package workstream replaces this with the member's resolved limits.
  const policy = useMemo(() => resolveCatalogAccess({}), []);
  const week = useMemo(
    () => aggregateMuscleFocus(plans, { now, windowDays: 7, index }),
    [plans, now, index],
  );
  const month = useMemo(
    () => aggregateMuscleFocus(plans, { now, windowDays: 30, index }),
    [plans, now, index],
  );

  return (
    <div className={`space-y-3 ${className || ''}`}>
      <MuscleFocusCard week={week} month={month} />
      {/* Sample videos from the approved roadmap examples; the reference workstream
          replaces them with reviewed data. */}
      <ExerciseReference index={index} policy={policy} initialMuscle="chest" videos={SAMPLE_VIDEOS} videosAreSample />
      {plans.length === 0 && (
        <p className="text-[11px] text-neutral-500 flex items-start gap-1.5">
          <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          {t('anatomy.noPlans')}
        </p>
      )}
      <p className="text-[10px] text-neutral-600 flex items-center gap-1.5">
        <Activity className="w-3 h-3" />
        {t('anatomy.footer')}
      </p>
    </div>
  );
}
