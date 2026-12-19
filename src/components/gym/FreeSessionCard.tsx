/**
 * Recording a workout that is not on any plan.
 *
 * The card owns nothing: the session and the catalogue come in, and every edit goes back out
 * through `onSessionChange`, so the model in lib/freeSession stays the only place a session is
 * changed. `onSave` returns whether the write landed, and the card says "saved" only when it did,
 * keeping the numbers on screen when it did not.
 *
 * What it deliberately does not do: it does not put the session into a plan, and it does not claim
 * a personal best. A free session counts for the streak if the caller asks for it, and nothing
 * else yet.
 */
import React, { useState } from 'react';
import { Check, Clock, Dumbbell, Plus, Trash2, X } from 'lucide-react';
import { useLang } from '../../lib/lang';
import {
  SET_SIGN, addSet, matchedExercise, newSession, removeSet, sessionHasWork, sessionSignature, summariseSession, summaryLineParts,
  unmatchedExercise, updateSet,
  type FreeSession,
} from '../../lib/freeSession';
import { nextSetType } from './SetTypeButton';
import { phraseForCount } from '../../lib/counts';
import type { WeightUnit } from '../../types';
import type { FreeSessionWriter } from '../../lib/freeSessionWriter';

export interface CatalogueOption {
  id: string;
  name: string;
}

export interface FreeSessionCardProps {
  session: FreeSession;
  /** The member's own today, YYYY-MM-DD, so a new session is dated by their day. */
  todayISO: string;
  unit?: WeightUnit;
  /** Catalogue entries offered as suggestions. A name that matches exactly is matched; anything
   *  else is kept as the member typed it and reported as unmatched. */
  catalogue?: CatalogueOption[];
  /**
   * How a typed name is matched to the catalogue. The app passes the same matcher a plan exercise
   * goes through, so an alias matches here too; the card falls back to an exact name when it is
   * not given one, and an unmatched name is kept as the member typed it.
   */
  match?: (name: string) => CatalogueOption | null;
  onChange: (session: FreeSession) => void;
  /**
   * Saves the session and says whether it landed. The card knows nothing about storage: swapping
   * the writer is the only change between the app today and the app once the collection exists.
   */
  writer: FreeSessionWriter;
  /**
   * Whether work recorded here counts for the streak, and whether that day already has plan work.
   * The caller owns that decision, and the member sees it before saving rather than working it out
   * afterwards from a streak that did not move.
   */
  streak: { counts: boolean; dayAlreadyTrained?: boolean };
}

/** A day as a member writes it, in their own language, from the stored YYYY-MM-DD. */
const formatDay = (dateISO: string, lang: string): string => {
  const ms = Date.parse(`${dateISO}T12:00:00Z`);
  if (!Number.isFinite(ms)) return dateISO;
  // Arabic month names, Latin digits: the numbers in the rest of the card are Latin, and a card
  // that mixes two digit sets reads as two different records.
  return new Date(ms).toLocaleDateString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
    day: 'numeric', month: 'short', year: 'numeric',
  });
};

const fill = (template: string, values: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));

const FreeSessionCard: React.FC<FreeSessionCardProps> = ({
  session, todayISO, unit = 'kg', catalogue = [], match, onChange, writer, streak,
}) => {
  const { t, lang } = useLang();
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  /** The session as it was when the write landed, not just the fact that one did. */
  const [savedSignature, setSavedSignature] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);

  const summary = summariseSession(session, unit);
  const hasWork = sessionHasWork(session);
  // A save is about one set of numbers. Once the member changes any of them, those numbers are not
  // what was written, so the card stops claiming they are: it says "saved" only while the session
  // on screen is the session that landed.
  const signature = sessionSignature(session);
  const saved = savedSignature !== null && savedSignature === signature;

  const addExercise = () => {
    const typed = name.trim();
    if (!typed) return;
    const seed = Date.now() + session.exercises.length;
    const found = match
      ? match(typed)
      : catalogue.find((entry) => entry.name.toLowerCase() === typed.toLowerCase()) || null;
    const exercise = found ? matchedExercise(seed, found) : unmatchedExercise(seed, typed);
    onChange({ ...session, exercises: [...session.exercises, exercise] });
    setName('');
  };

  const save = async () => {
    if (!hasWork) return;
    const savingSignature = signature;
    setSaving(true);
    setSavedSignature(null);
    setSaveFailed(false);
    let landed = true;
    try {
      const result = await writer.save(session);
      landed = !!result && result.ok === true;
    } catch {
      landed = false;
    }
    setSaving(false);
    if (!landed) { setSaveFailed(true); return; }
    setSavedSignature(savingSignature);
  };

  return (
    <div className="rd-free rounded-xl border border-white/10 bg-neutral-900/70 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-neutral-300">
          <Dumbbell className="w-3 h-3" /> {t('free.title')}
        </span>
        <span className="text-[10px] text-neutral-500">
          <bdi dir="auto">{formatDay(session.date, lang)}</bdi>
        </span>
      </div>

      <p
        className={`text-[10px] ${streak.counts ? 'text-neutral-400' : 'text-amber-300/80'}`}
        data-free-streak={streak.counts ? (streak.dayAlreadyTrained ? 'adds' : 'counts') : 'not-counted'}
      >
        {!streak.counts
          ? t('free.streakNotCounted')
          : streak.dayAlreadyTrained
            ? fill(t('free.streakAddsToDay'), { date: formatDay(session.date, lang) })
            : fill(t('free.streakCounts'), { date: formatDay(session.date, lang) })}
      </p>

      <div className="flex items-center gap-1.5">
        {!session.startedAt && (
          <button
            type="button"
            onClick={() => onChange({ ...session, startedAt: new Date().toISOString() })}
            className="rounded-lg bg-white/10 px-2 py-1 text-[10px] font-semibold text-white cursor-pointer"
          >
            {t('free.start')}
          </button>
        )}
        {session.startedAt && !session.endedAt && (
          <button
            type="button"
            onClick={() => onChange({ ...session, endedAt: new Date().toISOString() })}
            className="rounded-lg bg-white/10 px-2 py-1 text-[10px] font-semibold text-white cursor-pointer"
          >
            {t('free.finish')}
          </button>
        )}
        <span className="inline-flex items-center gap-1 text-[10px] text-neutral-400" data-free-duration={summary.durationMinutes ?? ''}>
          <Clock className="w-3 h-3" />
          {summary.durationMinutes !== null
            ? fill(t('free.duration'), { n: summary.durationMinutes })
            : t(`free.noDuration.${summary.durationMissing || 'noStart'}`)}
        </span>
      </div>

      {session.exercises.map((exercise) => (
        <div key={exercise.id} className="rounded-lg border border-white/10 bg-black/40 p-2 space-y-1.5" data-free-exercise={exercise.id}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-white">
              {exercise.name}
              {!exercise.catalogueId && (
                <span className="ml-1.5 text-[9px] font-normal text-amber-300/80" data-free-unmatched="true">
                  {t('free.unmatched')}
                </span>
              )}
            </span>
            <button
              type="button"
              onClick={() => onChange({ ...session, exercises: session.exercises.filter((e) => e.id !== exercise.id) })}
              className="text-neutral-500 hover:text-rose-300 cursor-pointer"
              aria-label={t('free.removeExercise')}
            >
              <X className="w-3 h-3" />
            </button>
          </div>

          {exercise.sets.map((set) => (
            <div key={set.setNumber} className="flex items-center gap-1.5" data-free-set={set.setNumber}>
              <span className="w-4 text-[10px] text-neutral-500">{set.setNumber}</span>
              <input
                type="text"
                inputMode="decimal"
                value={set.weight}
                onChange={(event) => onChange(updateSet(session, exercise.id, set.setNumber, { weight: event.target.value }))}
                aria-label={`${exercise.name} ${t('free.weight')} ${set.setNumber}`}
                className="w-16 rounded border border-white/10 bg-black/50 px-1.5 py-0.5 text-[11px] text-white"
              />
              {/* The unit and the sign are one island in the direction they are read, so the pair
                  between the two numbers presents as "kg ×" and the row reads 40 kg × 10. Split
                  into two elements they mirror and the island reads "× kg". */}
              <bdi dir="ltr" className="mx-1 shrink-0 whitespace-nowrap text-[10px] text-neutral-500">
                {unit}{'\u00a0'}{SET_SIGN}
              </bdi>
              <input
                type="text"
                inputMode="numeric"
                value={set.reps}
                onChange={(event) => onChange(updateSet(session, exercise.id, set.setNumber, { reps: event.target.value }))}
                aria-label={`${exercise.name} ${t('free.reps')} ${set.setNumber}`}
                className="w-12 rounded border border-white/10 bg-black/50 px-1.5 py-0.5 text-[11px] text-white"
              />
              <button
                type="button"
                onClick={() => onChange(updateSet(session, exercise.id, set.setNumber, { setType: nextSetType(set.setType) }))}
                className={`rounded px-1.5 py-0.5 text-[9px] font-bold cursor-pointer ${
                  (set.setType || 'working') === 'warmup'
                    ? 'bg-amber-500/20 text-amber-200'
                    : 'bg-white/10 text-neutral-300'
                }`}
                data-free-settype={set.setType || 'working'}
              >
                {t(`setType.${set.setType || 'working'}`)}
              </button>
              <button
                type="button"
                onClick={() => onChange(removeSet(session, exercise.id, set.setNumber))}
                className="text-neutral-600 hover:text-rose-300 cursor-pointer"
                aria-label={t('free.removeSet')}
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}

          <button
            type="button"
            onClick={() => onChange({
              ...session,
              exercises: session.exercises.map((e) => (e.id === exercise.id ? addSet(e, unit) : e)),
            })}
            className="inline-flex items-center gap-1 text-[10px] text-neutral-400 hover:text-white cursor-pointer"
          >
            <Plus className="w-3 h-3" /> {t('free.addSet')}
          </button>
        </div>
      ))}

      <div className="flex items-center gap-1.5">
        <input
          type="text"
          value={name}
          list="free-catalogue"
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addExercise(); } }}
          placeholder={t('free.exercisePlaceholder')}
          aria-label={t('free.addExercise')}
          className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/50 px-2 py-1 text-[11px] text-white"
        />
        <datalist id="free-catalogue">
          {catalogue.map((entry) => <option key={entry.id} value={entry.name} />)}
        </datalist>
        <button
          type="button"
          onClick={addExercise}
          className="rounded-lg bg-white/10 px-2 py-1 text-[10px] font-semibold text-white cursor-pointer"
        >
          {t('free.addExercise')}
        </button>
      </div>

      {(summary.workingSets > 0 || summary.warmupSets > 0) && (
      <p className="text-[10px] text-neutral-400" data-free-summary={`${summary.workingSets}-${summary.warmupSets}-${Math.round(summary.volumeKg)}`}>
        {(() => {
          const parts = summaryLineParts(summary, unit);
          return [
            `${t('free.list.working')}: ${phraseForCount(lang, 'set', parts.working)}`,
            parts.warmup === null ? null : `${t('free.list.warmup')}: ${phraseForCount(lang, 'set', parts.warmup)}`,
            `${t('free.list.moved')}: ${parts.moved.toLocaleString('en-US')} ${parts.unit}`,
          ].filter(Boolean).join(' · ');
        })()}
      </p>
      )}

      <button
        type="button"
        onClick={save}
        disabled={saving || !hasWork}
        className={`w-full rounded-lg px-3 py-1.5 text-[12px] font-bold inline-flex items-center justify-center gap-1.5 border transition-colors ${
          saving || !hasWork
            ? 'bg-neutral-800 text-neutral-500 border-white/10 cursor-not-allowed'
            : 'bg-emerald-500 text-black border-emerald-400 cursor-pointer hover:bg-emerald-400'
        }`}
      >
        <Check className="w-3.5 h-3.5" /> {saving ? t('free.saving') : t('free.save')}
      </button>

      {saved && !saveFailed && (
        <p className="text-[10px] text-emerald-300" data-free-saved="true">{t('free.saved')}</p>
      )}
      {!saved && !saveFailed && !saving && hasWork && savedSignature !== null && (
        <p className="text-[10px] text-amber-300" data-free-unsaved-changes="true">{t('free.unsavedChanges')}</p>
      )}
      {saveFailed && (
        <p className="text-[10px] text-rose-300" data-free-save-failed="true">{t('free.saveFailed')}</p>
      )}
      {!hasWork && <p className="text-[10px] text-neutral-500">{t('free.nothingYet')}</p>}
    </div>
  );
};

export default FreeSessionCard;
