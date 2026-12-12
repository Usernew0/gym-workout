/**
 * The exercise reference: pick a muscle, then read its regions and the exercises at each
 * angle. Everything here is reviewed catalogue data; a draft entry never appears.
 *
 * Videos are not stored in this component. `videos` is keyed by catalogue exercise id and
 * is filled by the reference workstream once its reviewed list exists; an exercise with no
 * entry shows nothing rather than a dead link. The package decides how much is visible
 * (`policy`), and the footer says when it is showing part of the catalogue.
 */
import { useMemo, useState } from 'react';
import { BookOpen, Dumbbell, Lock, PlayCircle } from 'lucide-react';
import { useLang } from '../../../lib/lang';
import { MUSCLES } from '../../../lib/exerciseCatalog/taxonomy';
import type { MuscleId } from '../../../lib/exerciseCatalog/taxonomy';
import type { CatalogIndex } from '../../../lib/exerciseCatalog/types';
import type { CatalogAccessPolicy } from '../../../lib/exerciseCatalog/access';
import { buildReference } from '../../../lib/exerciseCatalog/reference';

export interface ExerciseReferenceProps {
  index: CatalogIndex;
  policy: CatalogAccessPolicy;
  initialMuscle?: MuscleId;
  /** Reviewed videos per catalogue exercise id. Absent means none yet. */
  videos?: Record<string, { title: string; url: string }[]>;
  /** True when those videos are roadmap samples rather than a reviewed library. */
  videosAreSample?: boolean;
  className?: string;
}

export default function ExerciseReference({
  index, policy, initialMuscle = 'chest', videos, videosAreSample, className,
}: ExerciseReferenceProps) {
  const { t, lang } = useLang();
  const [muscle, setMuscle] = useState<MuscleId>(initialMuscle);
  const sections = useMemo(() => buildReference(index, policy), [index, policy]);
  const available = sections.filter((section) => section.totalExercises > 0);
  const section = sections.find((s) => s.muscle === muscle) || available[0];
  const muscleLabel = MUSCLES.find((m) => m.id === (section?.muscle ?? muscle))?.label;

  return (
    <section
      className={`gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-3 sm:p-4 space-y-3 ${className || ''}`}
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
    >
      <header>
        <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
          <BookOpen className="w-4 h-4 text-sky-400" />
          {t('anatomy.referenceTitle')}
        </h3>
        <p className="text-[11px] text-neutral-400 mt-0.5">{t('anatomy.referenceSub')}</p>
      </header>

      <div className="flex flex-wrap gap-1.5">
        {available.map((row) => {
          const label = MUSCLES.find((m) => m.id === row.muscle)?.label;
          const active = section?.muscle === row.muscle;
          return (
            <button
              key={row.muscle}
              type="button"
              onClick={() => setMuscle(row.muscle)}
              className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold transition-colors ${
                active
                  ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                  : 'border-white/10 bg-black/30 text-neutral-400'
              }`}
            >
              {label?.[lang]}
            </button>
          );
        })}
      </div>

      {section && section.regions.length > 0 ? (
        <div className="space-y-3">
          {section.regions.map((region) => (
            <div key={region.region}>
              <p className="text-[11px] font-bold text-white/90 mb-1">{region.label[lang]}</p>
              <ul className="space-y-1.5">
                {region.angles.map((angle) => (
                  <li key={angle.angle} className="rounded-lg border border-white/5 bg-black/25 px-2 py-1.5">
                    <p className="text-[10px] uppercase tracking-wide text-sky-300/80">{angle.label[lang]}</p>
                    <ul className="mt-0.5 space-y-0.5">
                      {angle.exercises.map((exercise) => {
                        const clips = videos?.[exercise.id] || [];
                        return (
                          <li key={exercise.id} className="flex items-center gap-1.5 text-[11.5px] text-neutral-200">
                            <Dumbbell className="w-3 h-3 text-neutral-500 shrink-0" />
                            <span className="truncate">{exercise.name[lang]}</span>
                            {!exercise.primaryForMuscle && (
                              <span className="shrink-0 px-1.5 py-px rounded-full bg-white/5 border border-white/10 text-[9px] text-neutral-400">
                                {t('anatomy.assists')}
                              </span>
                            )}
                            {clips.length > 0 && (
                              <a
                                href={clips[0].url}
                                target="_blank"
                                rel="noreferrer"
                                className="ms-auto shrink-0 flex items-center gap-1 text-[10px] text-sky-300"
                              >
                                <PlayCircle className="w-3.5 h-3.5" />
                                {t('anatomy.watch')}
                              </a>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-neutral-400">{t('anatomy.referenceEmpty')}</p>
      )}

      <footer className="rounded-xl bg-black/25 border border-white/5 p-2.5 space-y-1">
        {section?.capped && (
          <p className="text-[11px] text-amber-200/80 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" />
            {t('anatomy.capped')}
          </p>
        )}
        <p className="text-[10px] text-neutral-500">
          {muscleLabel?.[lang]} · {section?.totalExercises ?? 0} {t('anatomy.exercises')}
        </p>
        <p className="text-[10px] text-neutral-500">
          {videosAreSample ? t('anatomy.sampleVideos') : t('anatomy.videosLater')}
        </p>
      </footer>
    </section>
  );
}
