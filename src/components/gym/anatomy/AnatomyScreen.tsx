/**
 * The map and the reference as one screen section.
 *
 * Two independent surfaces, each gated by the member's entitlements:
 *   - the body map (session-dated only) with `anatomy.enabled` and `anatomy.maxRegions`;
 *   - the exercise reference with `reference.enabled`, `reference.maxRegions`,
 *     `reference.maxExercisesPerMuscle` and `reference.maxVideosPerExercise`.
 *
 * A cap is a fixed count of what is listed: null means unlimited, 0 means none, a number
 * means the first N in the catalogue's own order. Opening, refreshing or navigating spends
 * nothing, and nothing here counts views. `enabled: false` closes that surface with the
 * same closed state the charts use rather than showing an empty map.
 *
 * This module is presentation only. It does not resolve entitlements and does not enforce
 * anything: the caller passes the answer from `useMemberEntitlements`, and any endpoint
 * that returns catalogue rows must re-derive the same policy on the server.
 */
import { useMemo } from 'react';
import { Activity, Info, Lock } from 'lucide-react';
import type { WorkoutPlan } from '../../../types';
import { useLang } from '../../../lib/lang';
import { SEED_CATALOG } from '../../../lib/exerciseCatalog/catalog.seed';
import { buildCatalog } from '../../../lib/exerciseCatalog/catalog';
import { aggregateMuscleFocus } from '../../../lib/exerciseCatalog/aggregate';
import { resolveCatalogAccess } from '../../../lib/exerciseCatalog/access';
import { SAMPLE_VIDEOS } from '../../../lib/exerciseCatalog/sampleVideos';
import MuscleFocusCard from './MuscleFocusCard';
import ExerciseReference from './ExerciseReference';

/** The slice of the entitlements contract these two surfaces read. */
export interface AnatomyEntitlements {
  anatomy: { enabled: boolean; maxRegions: number | null };
  reference: {
    enabled: boolean;
    maxRegions: number | null;
    maxExercisesPerMuscle: number | null;
    maxVideosPerExercise: number | null;
  };
}

/** An unassigned member on the legacy package: everything open, nothing capped. */
export const FULL_ANATOMY_ENTITLEMENTS: AnatomyEntitlements = {
  anatomy: { enabled: true, maxRegions: null },
  reference: { enabled: true, maxRegions: null, maxExercisesPerMuscle: null, maxVideosPerExercise: null },
};

export interface AnatomyScreenProps {
  plans: WorkoutPlan[];
  /** The member's resolved entitlements. Defaults to the legacy full package. */
  entitlements?: AnatomyEntitlements;
  className?: string;
}

function LockedSurface({ testId, titleKey, hintKey }: { testId: string; titleKey: string; hintKey: string }) {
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

export default function AnatomyScreen({ plans, entitlements = FULL_ANATOMY_ENTITLEMENTS, className }: AnatomyScreenProps) {
  const { t } = useLang();
  const now = useMemo(() => new Date().toISOString(), []);
  const index = useMemo(() => buildCatalog(SEED_CATALOG), []);
  const anatomyPolicy = useMemo(
    () => resolveCatalogAccess({ packageLimits: { regionsPerMuscle: entitlements.anatomy.maxRegions } }),
    [entitlements.anatomy.maxRegions],
  );
  const referencePolicy = useMemo(
    () => resolveCatalogAccess({
      packageLimits: {
        regionsPerMuscle: entitlements.reference.maxRegions,
        exercisesPerMuscle: entitlements.reference.maxExercisesPerMuscle,
        videosPerExercise: entitlements.reference.maxVideosPerExercise,
      },
    }),
    [entitlements.reference.maxRegions, entitlements.reference.maxExercisesPerMuscle, entitlements.reference.maxVideosPerExercise],
  );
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
      {entitlements.anatomy.enabled ? (
        <MuscleFocusCard week={week} month={month} policy={anatomyPolicy} />
      ) : (
        <LockedSurface testId="charts-locked" titleKey="anatomy.locked" hintKey="anatomy.lockedHint" />
      )}

      {entitlements.reference.enabled ? (
        // Sample videos from the approved roadmap examples; the reference workstream
        // replaces them with reviewed data.
        <ExerciseReference index={index} policy={referencePolicy} initialMuscle="chest" videos={SAMPLE_VIDEOS} videosAreSample />
      ) : (
        <LockedSurface testId="reference-locked" titleKey="anatomy.referenceLocked" hintKey="anatomy.referenceLockedHint" />
      )}

      {plans.length === 0 && entitlements.anatomy.enabled && (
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
