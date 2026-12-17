/**
 * The three questions a new member answers before the report has anything to read.
 *
 * Why only three: every extra question at sign-up is a reason to close the app. These are
 * the three the report actually uses.
 *   1. How long he has been training. Without it, a member with no logs and a member who
 *      trained for three years elsewhere look identical.
 *   2. Whether he follows a programme now. If he does, the app records what he does instead
 *      of recommending something over it.
 *   3. His core lifts, if he knows them. Optional, and each field can be left empty: a
 *      member who does not know his numbers is normal, and the app must not fill the gap
 *      with a guess.
 *
 * The card is a form, not a survey: it saves what is filled in, skips what is not, and can
 * be skipped entirely. It makes no promise about what training will do to his body, and it
 * asks for no photo, no weight and no goal.
 */
import { useState } from 'react';
import { ClipboardList } from 'lucide-react';
import { useLang } from '../../lib/lang';
import type { WeightUnit } from '../../types';
import {
  CORE_LIFT_IDS, PROGRAMME_STATUS_IDS, TRAINING_EXPERIENCE_IDS,
} from '../../lib/trainingProfile';
import type {
  CoreLiftAnswer, CoreLiftId, ProgrammeStatus, TrainingExperience, TrainingProfile,
} from '../../lib/trainingProfile';

export interface TrainingSetupCardProps {
  /** What he answered before, so the card reopens with his own values. */
  profile?: TrainingProfile | null;
  /** The account's weight unit, used as the default for the lift inputs. */
  defaultUnit?: WeightUnit;
  /**
   * Save the answers. Returning a promise lets the card tell the member the truth: it closes
   * only when the write has landed, and says so when it has not. A void return is still
   * accepted for a caller with nothing to wait on.
   */
  onSave: (profile: TrainingProfile) => void | Promise<void>;
  /** Shown only when the member is allowed to answer later. */
  onSkip?: () => void;
  className?: string;
}

type LiftDraft = Record<CoreLiftId, { weight: string; reps: string }>;

const emptyLifts = (): LiftDraft => ({
  squat: { weight: '', reps: '' },
  bench: { weight: '', reps: '' },
  deadlift: { weight: '', reps: '' },
});

export default function TrainingSetupCard({
  profile, defaultUnit = 'kg', onSave, onSkip, className,
}: TrainingSetupCardProps) {
  const { t, lang } = useLang();
  const [experience, setExperience] = useState<TrainingExperience | null>(profile?.experience ?? null);
  const [programme, setProgramme] = useState<ProgrammeStatus | null>(profile?.programme ?? null);
  const [unit, setUnit] = useState<WeightUnit>(defaultUnit);
  const [lifts, setLifts] = useState<LiftDraft>(() => {
    const draft = emptyLifts();
    for (const id of CORE_LIFT_IDS) {
      const saved = profile?.coreLifts?.[id];
      if (saved) draft[id] = { weight: saved.weight, reps: saved.reps };
    }
    return draft;
  });

  // Only the first question is required: it is the one the report cannot work without.
  const canSave = experience !== null;
  // A save is not done when the button is pressed. The card waits for the write and says
  // what happened, because a card that closes on a refused write is how a member loses his
  // answers without ever being told.
  const [status, setStatus] = useState<'idle' | 'saving' | 'failed'>('idle');

  const save = async () => {
    if (!experience || status === 'saving') return;
    const coreLifts: Partial<Record<CoreLiftId, CoreLiftAnswer>> = {};
    for (const id of CORE_LIFT_IDS) {
      const weight = lifts[id].weight.trim();
      const reps = lifts[id].reps.trim();
      // Half an answer is no answer: a weight without reps is not a lift.
      if (weight && reps) coreLifts[id] = { weight, unit, reps };
    }
    setStatus('saving');
    try {
      await onSave({
        experience,
        ...(programme ? { programme } : {}),
        ...(Object.keys(coreLifts).length > 0 ? { coreLifts } : {}),
        answeredAt: new Date().toISOString(),
      });
      setStatus('idle');
    } catch {
      setStatus('failed');
    }
  };

  const chip = (active: boolean) => `px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border transition-colors ${
    active
      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
      : 'border-white/10 bg-black/30 text-neutral-300'
  }`;

  const liftLabel = (id: CoreLiftId) => t(`setup.lift.${id}`);

  return (
    <section
      className={`gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-3 sm:p-4 space-y-3 ${className || ''}`}
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      data-testid="training-setup"
    >
      <header>
        <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
          <ClipboardList className="w-4 h-4 text-emerald-400" />
          {t('setup.title')}
        </h3>
        <p className="text-[11px] text-neutral-400 mt-0.5">{t('setup.sub')}</p>
      </header>

      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold text-neutral-200">{t('setup.q.experience')}</p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('setup.q.experience')}>
          {TRAINING_EXPERIENCE_IDS.map((id) => (
            <button key={id} type="button" onClick={() => setExperience(id)} className={chip(experience === id)}>
              {t(`setup.exp.${id}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold text-neutral-200">{t('setup.q.programme')}</p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('setup.q.programme')}>
          {PROGRAMME_STATUS_IDS.map((id) => (
            <button key={id} type="button" onClick={() => setProgramme(id)} className={chip(programme === id)}>
              {t(`setup.prog.${id}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold text-neutral-200">{t('setup.q.lifts')}</p>
          <div className="flex rounded-lg border border-white/10 bg-black/40 p-0.5" role="tablist">
            {(['kg', 'lbs'] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={unit === value}
                onClick={() => setUnit(value)}
                className={`px-2 py-0.5 text-[10px] font-semibold rounded-md ${
                  unit === value ? 'bg-emerald-500/20 text-emerald-300' : 'text-neutral-400'
                }`}
              >
                {value}
              </button>
            ))}
          </div>
        </div>
        <p className="text-[10px] text-neutral-500">{t('setup.liftsHint')}</p>
        <div className="space-y-1.5">
          {CORE_LIFT_IDS.map((id) => (
            <div key={id} className="flex items-center gap-2">
              <span className="w-16 text-[11px] text-neutral-300 shrink-0">{liftLabel(id)}</span>
              <input
                value={lifts[id].weight}
                onChange={(event) => setLifts((prev) => ({ ...prev, [id]: { ...prev[id], weight: event.target.value } }))}
                inputMode="decimal"
                placeholder={t('setup.weight')}
                aria-label={`${liftLabel(id)} · ${t('setup.weight')}`}
                className="w-full min-w-0 rounded-lg border border-white/10 bg-black/30 px-2 py-1 text-[11px] text-white placeholder:text-neutral-600"
              />
              <span className="text-[10px] text-neutral-500 shrink-0">{unit}</span>
              <input
                value={lifts[id].reps}
                onChange={(event) => setLifts((prev) => ({ ...prev, [id]: { ...prev[id], reps: event.target.value } }))}
                inputMode="numeric"
                placeholder={t('setup.repsShort')}
                aria-label={`${liftLabel(id)} · ${t('setup.reps')}`}
                className="w-20 shrink-0 rounded-lg border border-white/10 bg-black/30 px-2 py-1 text-[11px] text-white placeholder:text-neutral-600"
              />
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-2 pt-0.5">
        <button
          type="button"
          onClick={save}
          disabled={!canSave || status === 'saving'}
          data-testid="setup-save"
          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold ${
            canSave && status !== 'saving' ? 'bg-emerald-500 text-neutral-950' : 'bg-white/10 text-neutral-500'
          }`}
        >
          {status === 'saving' ? t('setup.saving') : t('setup.save')}
        </button>
        {onSkip && (
          <button type="button" onClick={onSkip} className="text-[11px] text-neutral-400 px-2 py-1.5">
            {t('setup.skip')}
          </button>
        )}
        {!canSave && <span className="text-[10px] text-neutral-500">{t('setup.needExperience')}</span>}
      </div>
      {status === 'failed' && (
        <p className="text-[11px] text-rose-300" role="alert" data-testid="setup-save-failed">
          {t('setup.saveFailed')}
        </p>
      )}
    </section>
  );
}
