/**
 * The exercise-mapping queue: every name a plan uses, and what it means.
 *
 * A plan names exercises in its own words, and the catalogue knows a fixed set of names. This
 * screen is where a person settles the difference once, for everybody: the names that resolve to
 * nothing come first, ranked by how much history sits behind them, each with the closest catalogue
 * entry already suggested. Deciding a name relinks every plan exercise that carries it, so the
 * member's own records and muscle colouring start working immediately, and any plan that uses the
 * name later resolves without asking again.
 *
 * Nothing here rewrites a logged set. A decision writes one alias document, optionally one new
 * catalogue entry, and `catalogueId` on the plan exercises it covers.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Check, Link2, Loader2, Plus, Sparkles, X } from 'lucide-react';
import { useLang } from '../../lib/lang';
import { MUSCLE_IDS } from '../../lib/exerciseCatalog/taxonomy';
import { buildCatalog } from '../../lib/exerciseCatalog/catalog';
import { SEED_CATALOG } from '../../lib/exerciseCatalog/catalog.seed';
import {
  buildMappingIndex,
  buildMappingQueue,
  displayNameFor,
  entryFromDecision,
  previewDecision,
  type MappingRow,
} from '../../lib/exerciseCatalog/aliasQueue';
import { commitDecision, loadAliases, loadAllPlans, loadCreatedEntries } from '../../lib/exerciseCatalog/aliasStore';
import type { ExerciseAlias } from '../../lib/exerciseCatalog/aliases';
import type { CatalogExercise } from '../../lib/exerciseCatalog/types';
import type { WorkoutPlan } from '../../types';

export interface ExerciseMappingPanelProps {
  /** Who is deciding. Shown on the record and on any entry it creates. */
  decidedBy: string;
}

const number = (value: number) => value.toLocaleString('en-US');

const ExerciseMappingPanel: React.FC<ExerciseMappingPanelProps> = ({ decidedBy }) => {
  const { t } = useLang();
  const [plans, setPlans] = useState<WorkoutPlan[]>([]);
  const [aliases, setAliases] = useState<ExerciseAlias[]>([]);
  const [created, setCreated] = useState<CatalogExercise[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showMapped, setShowMapped] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** The row whose "create a new entry" form is open. */
  const [creating, setCreating] = useState<MappingRow | null>(null);
  const [draft, setDraft] = useState({ en: '', ar: '', muscle: 'chest', secondary: '', equipment: 'machine' });

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextPlans, nextAliases, nextCreated] = await Promise.all([loadAllPlans(), loadAliases(), loadCreatedEntries()]);
      setPlans(nextPlans);
      setAliases(nextAliases);
      setCreated(nextCreated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'could not load the mapping queue');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const index = useMemo(
    () => buildMappingIndex(created, aliases, buildCatalog(SEED_CATALOG)),
    [created, aliases]
  );
  const queue = useMemo(() => buildMappingQueue(plans, index, aliases), [plans, index, aliases]);

  const link = async (row: MappingRow, catalogueId: string) => {
    setBusyKey(row.nameKey);
    setNotice(null);
    try {
      const alias = {
        nameKey: row.nameKey,
        name: row.name,
        catalogueId,
        source: 'link' as const,
        decidedBy,
        decidedAt: new Date().toISOString(),
      };
      const effect = previewDecision(plans, aliases, alias);
      const result = await commitDecision({ name: row.name, catalogueId, decidedBy }, plans, aliases);
      setNotice(
        t('mapping.done')
          .replace('{name}', row.name)
          .replace('{plans}', number(result.relinked.planExercises))
          .replace('{sets}', number(result.relinked.loggedSets))
      );
      setNotice((prev) => (prev ? `${prev} (${number(effect.members)} ${t('mapping.membersShort')})` : prev));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'the decision did not save');
    } finally {
      setBusyKey(null);
    }
  };

  const create = async (row: MappingRow) => {
    setBusyKey(row.nameKey);
    setNotice(null);
    try {
      const id = `ex.admin.${row.nameKey.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
      const entry = entryFromDecision({
        id,
        nameEn: draft.en || row.name,
        nameAr: draft.ar || row.name,
        primaryMuscle: draft.muscle,
        secondaryMuscles: draft.secondary.split(',').map((s) => s.trim()).filter(Boolean),
        equipment: draft.equipment || 'other',
        decidedBy,
      });
      const result = await commitDecision(
        { name: row.name, catalogueId: entry.id, decidedBy, source: 'create', newEntry: entry },
        plans,
        aliases
      );
      setNotice(
        t('mapping.done')
          .replace('{name}', row.name)
          .replace('{plans}', number(result.relinked.planExercises))
          .replace('{sets}', number(result.relinked.loggedSets))
      );
      setCreating(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'the new entry did not save');
    } finally {
      setBusyKey(null);
    }
  };

  const rowHeader = (row: MappingRow, mapped: boolean) => (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <span className="text-[12px] font-semibold text-white" dir="auto">{row.name}</span>
      <span className="text-[10px] font-mono text-neutral-400" dir="ltr">
        {mapped ? row.catalogueId : `${number(row.users)} · ${number(row.loggedSets)}`}
      </span>
    </div>
  );

  return (
    <div className="rounded-2xl border border-white/10 bg-neutral-900/60 p-3 space-y-3" data-exercise-mapping="true">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-white inline-flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-amber-300" /> {t('mapping.title')}
        </h3>
        <span className="text-[10px] font-mono text-neutral-400" dir="ltr" data-mapping-totals="true">
          {number(queue.totals.unmapped)} / {number(queue.totals.names)}
        </span>
      </div>
      <p className="text-[10px] leading-relaxed text-neutral-400">{t('mapping.help')}</p>

      {error && <p className="text-[11px] text-rose-300" data-mapping-error="true">{error}</p>}
      {notice && <p className="text-[11px] text-emerald-300" data-mapping-notice="true">{notice}</p>}
      {loading && (
        <p className="text-[11px] text-neutral-400 inline-flex items-center gap-1.5">
          <Loader2 className="w-3 h-3 animate-spin" /> {t('mapping.loading')}
        </p>
      )}

      {!loading && queue.needsDecision.length === 0 && (
        <p className="text-[11px] text-emerald-300" data-mapping-empty="true">{t('mapping.allDone')}</p>
      )}

      {!loading && queue.needsDecision.map((row) => (
        <div key={row.nameKey} className="rounded-xl border border-amber-400/25 bg-amber-950/10 p-2 space-y-1.5" data-mapping-row={row.nameKey}>
          {rowHeader(row, false)}
          <p className="text-[10px] text-neutral-400" dir="auto">
            {t('mapping.rowMeta')
              .replace('{users}', number(row.users))
              .replace('{sets}', number(row.loggedSets))
              .replace('{plans}', number(row.planExercises))}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            {row.suggestions.slice(0, 2).map((suggestion) => (
              <button
                key={suggestion.id}
                type="button"
                disabled={busyKey === row.nameKey}
                onClick={() => void link(row, suggestion.id)}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 border border-emerald-400/40 px-2 py-1 text-[10px] font-bold text-emerald-200 cursor-pointer disabled:opacity-40"
                data-mapping-suggest={suggestion.id}
              >
                <Link2 className="w-3 h-3" /> {suggestion.name}
                <span className="font-mono text-[9px] text-emerald-300/80" dir="ltr">{suggestion.score}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setCreating(creating?.nameKey === row.nameKey ? null : row);
                setDraft({ en: displayNameFor(row.name), ar: displayNameFor(row.name), muscle: 'chest', secondary: '', equipment: 'machine' });
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[10px] font-semibold text-neutral-200 cursor-pointer"
              data-mapping-create={row.nameKey}
            >
              <Plus className="w-3 h-3" /> {t('mapping.create')}
            </button>
            {busyKey === row.nameKey && <Loader2 className="w-3 h-3 animate-spin text-amber-300" />}
          </div>

          {creating?.nameKey === row.nameKey && (
            <div className="rounded-lg border border-white/10 bg-black/40 p-2 space-y-2" data-mapping-form={row.nameKey}>
              <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">{t('mapping.formTitle')}</p>
              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-0.5">
                  <span className="block text-[10px] text-neutral-400">{t('mapping.fieldEnglish')}</span>
                  <input
                    value={draft.en}
                    onChange={(event) => setDraft({ ...draft, en: event.target.value })}
                    placeholder="Bench Press"
                    className="w-full rounded border border-white/10 bg-black/50 px-2 py-1 text-[11px] text-white"
                    dir="ltr"
                    data-mapping-field="en"
                  />
                </label>
                <label className="block space-y-0.5">
                  <span className="block text-[10px] text-neutral-400">{t('mapping.fieldArabic')}</span>
                  <input
                    value={draft.ar}
                    onChange={(event) => setDraft({ ...draft, ar: event.target.value })}
                    placeholder="بنش برس"
                    className="w-full rounded border border-white/10 bg-black/50 px-2 py-1 text-[11px] text-white"
                    dir="rtl"
                    data-mapping-field="ar"
                  />
                </label>
                <label className="block space-y-0.5">
                  <span className="block text-[10px] text-neutral-400">{t('mapping.fieldMuscle')}</span>
                  <select
                    value={draft.muscle}
                    onChange={(event) => setDraft({ ...draft, muscle: event.target.value })}
                    className="w-full rounded border border-white/10 bg-neutral-950 px-2 py-1 text-[11px] text-white"
                    data-mapping-field="muscle"
                  >
                    {MUSCLE_IDS.map((muscle) => <option key={muscle} value={muscle}>{muscle}</option>)}
                  </select>
                </label>
                <label className="block space-y-0.5">
                  <span className="block text-[10px] text-neutral-400">{t('mapping.fieldSecondary')}</span>
                  <input
                    value={draft.secondary}
                    onChange={(event) => setDraft({ ...draft, secondary: event.target.value })}
                    placeholder="triceps, shoulders"
                    className="w-full rounded border border-white/10 bg-black/50 px-2 py-1 text-[11px] text-white"
                    dir="ltr"
                    data-mapping-field="secondary"
                  />
                </label>
                <label className="col-span-2 block space-y-0.5">
                  <span className="block text-[10px] text-neutral-400">{t('mapping.fieldEquipment')}</span>
                  <input
                    value={draft.equipment}
                    onChange={(event) => setDraft({ ...draft, equipment: event.target.value })}
                    placeholder="cable"
                    className="w-full rounded border border-white/10 bg-black/50 px-2 py-1 text-[11px] text-white"
                    dir="ltr"
                    data-mapping-field="equipment"
                  />
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={busyKey === row.nameKey}
                  onClick={() => void create(row)}
                  className="inline-flex items-center gap-1 rounded-lg bg-red-600 hover:bg-red-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer disabled:opacity-40"
                  data-mapping-create-save={row.nameKey}
                >
                  <Check className="w-3 h-3" /> {t('mapping.save')}
                </button>
                <button
                  type="button"
                  onClick={() => setCreating(null)}
                  className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[10px] font-semibold text-neutral-300 cursor-pointer"
                >
                  <X className="w-3 h-3" /> {t('mapping.cancel')}
                </button>
                <span className="text-[10px] text-neutral-400" data-mapping-preview="true">
                  {t('mapping.preview')
                    .replace('{plans}', number(row.planExercises))
                    .replace('{sets}', number(row.loggedSets))}
                </span>
              </div>
            </div>
          )}
        </div>
      ))}

      {!loading && queue.mapped.length > 0 && (
        <div className="rounded-xl border border-white/10 bg-black/30 p-2 space-y-1.5">
          <button
            type="button"
            onClick={() => setShowMapped((prev) => !prev)}
            className="w-full flex items-center justify-between text-[11px] font-semibold text-neutral-300 cursor-pointer"
            data-mapping-mapped-toggle="true"
          >
            <span>{t('mapping.mappedTitle')} ({number(queue.mapped.length)})</span>
            <span className="text-neutral-500">{showMapped ? '−' : '+'}</span>
          </button>
          {showMapped && queue.mapped.map((row) => (
            <div key={row.nameKey} className="rounded-lg border border-white/10 bg-black/40 p-2" data-mapping-mapped={row.nameKey}>
              {rowHeader(row, true)}
              <p className="text-[10px] text-neutral-500" dir="auto">
                {row.via === 'decision' ? t('mapping.viaDecision') : row.via === 'alias' ? t('mapping.viaAlias') : t('mapping.viaName')}
                {' · '}
                {t('mapping.rowMeta')
                  .replace('{users}', number(row.users))
                  .replace('{sets}', number(row.loggedSets))
                  .replace('{plans}', number(row.planExercises))}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default ExerciseMappingPanel;
