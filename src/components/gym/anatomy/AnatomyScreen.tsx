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
import { useEffect, useMemo, useState } from 'react';
import { Activity, Info } from 'lucide-react';
import type { WorkoutPlan } from '../../../types';
import { useLang } from '../../../lib/lang';
import { SEED_CATALOG } from '../../../lib/exerciseCatalog/catalog.seed';
import { buildCatalog } from '../../../lib/exerciseCatalog/catalog';
import { aggregateMuscleFocus } from '../../../lib/exerciseCatalog/aggregate';
import { resolveCatalogAccess } from '../../../lib/exerciseCatalog/access';
import { SAMPLE_VIDEOS } from '../../../lib/exerciseCatalog/sampleVideos';
import { localReferencePayload, referenceView } from '../../../lib/exerciseCatalog/referenceSource';
import type { ReferencePayload } from '../../../lib/exerciseCatalog/referenceSource';
import FocusPanel from './FocusPanel';
import ExerciseReference from './ExerciseReference';
import LockedSurface from './LockedSurface';
import { useCatalogueReference } from './useCatalogueReference';
import type { MuscleId } from '../../../lib/exerciseCatalog/taxonomy';
import { buildFocus, countLoggedWeeks } from '../../../lib/exerciseCatalog/focus';
import type { TrainingProfile } from '../../../lib/trainingProfile';
import ProgressOverview from '../progress/ProgressOverview';
import type { FreeSession } from '../../../lib/freeSession';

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
  /** Workouts logged outside any plan. They count as days of work on the same cards. */
  freeSessions?: FreeSession[];
  /** The member's local offset in minutes, so a day on the card is their day. */
  offsetMinutes?: number;
  /** The member's resolved entitlements. Defaults to the legacy full package. */
  entitlements?: AnatomyEntitlements;
  /**
   * The server's answer for the reference, when there is one. The fetch lives outside this
   * component so the seam can be tested without a network: 403 closes the surface with the
   * same card an entitlement does, and anything else falls back to the local bundle.
   */
  referenceResponse?: { status: number; payload?: ReferencePayload } | null;
  /** 'sample' keeps the approved roadmap samples; 'library' shows only approved rows. */
  videoSource?: 'sample' | 'library';
  /** What the member answered at sign-up. Absent means the focus panel has no context. */
  profile?: TrainingProfile | null;
  /** Latest recorded body weight in kilograms, used only for relative strength. */
  bodyWeightKg?: number | null;
  /** Re-open the three-answer card, so the answers stay editable after the first save. */
  onEditAnswers?: () => void;
  className?: string;
}

export default function AnatomyScreen({
  plans, freeSessions = [], offsetMinutes = 0,
  entitlements = FULL_ANATOMY_ENTITLEMENTS, referenceResponse = null, videoSource = 'sample',
  profile = null, bodyWeightKg = null, onEditAnswers, className,
}: AnatomyScreenProps) {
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
  // The map's period is lifted here so the focus panel can say which window the map is
  // showing: the two sit side by side and must never imply they are the same window.
  const [mapPeriod, setMapPeriod] = useState<7 | 30>(7);
  const catalogue = useCatalogueReference();
  const [referenceMuscle, setReferenceMuscle] = useState<MuscleId>('chest');
  useEffect(() => {
    if (!referenceResponse && entitlements.reference.enabled) catalogue.load(referenceMuscle);
    // `load` is stable and already a no-op for a muscle it has answered, so this asks once per
    // muscle. Depending on the hook object itself would re-run on every render and every answer.
  }, [referenceMuscle, referenceResponse, entitlements.reference.enabled, catalogue.load]);

  const reference = useMemo(
    () => referenceView({
      entitlementEnabled: entitlements.reference.enabled,
      // The server answers per muscle; a test can pass the answer directly.
      response: referenceResponse ?? catalogue.responseFor(referenceMuscle),
      local: () => localReferencePayload(index, referencePolicy),
    }),
    [entitlements.reference.enabled, referenceResponse, catalogue, referenceMuscle, index, referencePolicy],
  );
  const week = useMemo(
    () => aggregateMuscleFocus(plans, { now, windowDays: 7, index, freeSessions, offsetMinutes }),
    [plans, now, index],
  );
  const month = useMemo(
    () => aggregateMuscleFocus(plans, { now, windowDays: 30, index, freeSessions, offsetMinutes }),
    [plans, now, index],
  );
  // The same two windows with late-written sets kept in. A member whose history came
  // from an imported sheet has no set the app can date on its own, so without this the
  // map is empty on data he does have. The card only uses it when the dated map has
  // nothing, and labels it as an estimate.
  const weekEstimate = useMemo(
    () => aggregateMuscleFocus(plans, { now, windowDays: 7, index, lateLoggedPolicy: 'include', freeSessions, offsetMinutes }),
    [plans, now, index],
  );
  const monthEstimate = useMemo(
    () => aggregateMuscleFocus(plans, { now, windowDays: 30, index, lateLoggedPolicy: 'include', freeSessions, offsetMinutes }),
    [plans, now, index],
  );

  // The focus panel reads the same plans as the map, so the two can never disagree about
  // what a set counted for. It sits under the map on every width, because the map now runs
  // the full width of the tab.
  const focus = useMemo(
    () => buildFocus({ plans, index, now, profile, bodyWeightKg }),
    [plans, index, now, profile, bodyWeightKg],
  );
  // The map, the three cards and the three lines all read this ONE summary: the one for the
  // period the switch is on. Nothing on the screen recounts the sets for itself.
  const summary = mapPeriod === 7 ? week : month;
  const estimate = mapPeriod === 7 ? weekEstimate : monthEstimate;
  const loggedWeeks = useMemo(() => countLoggedWeeks(plans), [plans]);

  return (
    <div className={`space-y-3 ${className || ''}`}>
      <ProgressOverview
        summary={summary}
        estimate={estimate}
        period={mapPeriod}
        onPeriodChange={setMapPeriod}
        loggedWeeks={loggedWeeks}
        policy={anatomyPolicy}
        mapLocked={!entitlements.anatomy.enabled}
        onEditAnswers={onEditAnswers}
      />
      {/* The panel is text derived from his own logs, so it stays open even when the
          package closes the map. */}
      <FocusPanel focus={focus} mapPeriodDays={mapPeriod} />

      {reference.status === 'open' ? (
        // Sample videos from the approved roadmap examples; the reference workstream
        // replaces them with reviewed data.
        <ExerciseReference
          index={index}
          policy={referencePolicy}
          initialMuscle="chest"
          videos={SAMPLE_VIDEOS}
          videosAreSample
          videoSource={videoSource}
          approvedVideos={reference.payload.approvedVideos}
          sections={reference.payload.sections}
          // Only a server answer states limits it applied; the local bundle is cut by the
          // same policy, so it shows its cap note instead of claiming a package limit.
          applied={reference.payload.source === 'server' ? reference.payload.applied : undefined}
          onMuscleChange={setReferenceMuscle}
        />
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
