/**
 * The exercise-mapping screen: every name a plan uses, and what it means.
 *
 * A plan names exercises in its own words, and the catalogue knows a fixed set of names. This
 * screen is where a person settles the difference once, for everybody: the names that resolve to
 * nothing come first, ranked by how much history sits behind them, each with the closest catalogue
 * entry already suggested. Deciding a name relinks every plan exercise that carries it, so the
 * member's own records and muscle colouring start working immediately, and any plan that uses the
 * name later resolves without asking again.
 *
 * The names that already resolve are not a read-only footnote any more: that list is the admin's
 * own record of decisions, so each row there can be re-pointed at another entry or have its
 * decision removed. A name the catalogue knows by its own spelling has no decision behind it and
 * says so, because there is nothing there to edit.
 *
 * Nothing here rewrites a logged set. A decision writes one alias document, optionally one new
 * catalogue entry, and `catalogueId` on the plan exercises it covers.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, Link2, Loader2, Pencil, Plus, Search, Sparkles, Trash2, X } from 'lucide-react';
import { useLang } from '../../lib/lang';
import { MUSCLE_BY_ID, MUSCLE_IDS } from '../../lib/exerciseCatalog/taxonomy';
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
import {
  commitDecision,
  deleteDecision,
  loadAliases,
  loadAllPlans,
  loadCreatedEntries,
} from '../../lib/exerciseCatalog/aliasStore';
import type { ExerciseAlias } from '../../lib/exerciseCatalog/aliases';
import type { CatalogExercise } from '../../lib/exerciseCatalog/types';
import { readableDate } from './formatDate';
import type { WorkoutPlan } from '../../types';

export interface ExerciseMappingPanelProps {
  /** Who is deciding. Shown on the record and on any entry it creates. */
  decidedBy: string;
}

const number = (value: number) => value.toLocaleString('en-US');

const ExerciseMappingPanel: React.FC<ExerciseMappingPanelProps> = ({ decidedBy }) => {
  const { t, lang } = useLang();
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
  /** The known name whose "point it somewhere else" picker is open. */
  const [relinking, setRelinking] = useState<string | null>(null);
  /** The known name whose decision is one click from being removed. */
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  /** Free text over the known names, and inside the entry picker. */
  const [knownQuery, setKnownQuery] = useState('');
  const [pickerQuery, setPickerQuery] = useState('');
  /** The "record a name by hand" form, for a name no plan uses yet. */
  const [addingName, setAddingName] = useState(false);
  const [addDraft, setAddDraft] = useState({ name: '', catalogueId: '' });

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

  /** The entry a name points at, with the words a person reads instead of an id. */
  const entryFor = (catalogueId: string): CatalogExercise | null =>
    (catalogueId ? index.byId.get(catalogueId) || null : null);

  const entryLabel = (entry: CatalogExercise | null): string => {
    if (!entry) return '';
    const muscle = MUSCLE_BY_ID[entry.primary.muscle];
    return `${lang === 'ar' ? entry.name.ar : entry.name.en} · ${muscle ? muscle.label[lang] : entry.primary.muscle}`;
  };

  const decisionFor = (nameKey: string): ExerciseAlias | undefined =>
    aliases.find((alias) => alias.nameKey === nameKey);

  const knownCount = queue.mapped.length;
  const decisionCount = queue.mapped.filter((row) => row.via === 'decision').length;

  const filteredKnown = useMemo(() => {
    const needle = knownQuery.trim().toLowerCase();
    if (!needle) return queue.mapped;
    return queue.mapped.filter((row) => {
      const entry = entryFor(row.catalogueId);
      return (
        row.name.toLowerCase().includes(needle) ||
        row.catalogueId.toLowerCase().includes(needle) ||
        (entry ? `${entry.name.en} ${entry.name.ar}`.toLowerCase().includes(needle) : false)
      );
    });
  }, [queue.mapped, knownQuery, index]);

  /** Every catalogue entry the admin can point a name at, best match to the search first. */
  const pickableEntries = useMemo(() => {
    const needle = pickerQuery.trim().toLowerCase();
    const list = index.entries;
    const matched = needle
      ? list.filter((entry) =>
          `${entry.name.en} ${entry.name.ar} ${entry.id}`.toLowerCase().includes(needle)
        )
      : list;
    return matched.slice(0, 40);
  }, [index, pickerQuery]);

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
      setRelinking(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'the decision did not save');
    } finally {
      setBusyKey(null);
    }
  };

  const removeDecision = async (row: MappingRow) => {
    setBusyKey(row.nameKey);
    setNotice(null);
    try {
      await deleteDecision(row.nameKey);
      setConfirmDelete(null);
      setNotice(t('mapping.removed').replace('{name}', row.name));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'the decision was not removed');
    } finally {
      setBusyKey(null);
    }
  };

  const addName = async () => {
    const name = addDraft.name.trim();
    if (!name || !addDraft.catalogueId) return;
    setBusyKey('__add__');
    setNotice(null);
    setError(null);
    try {
      const result = await commitDecision({ name, catalogueId: addDraft.catalogueId, decidedBy }, plans, aliases);
      setNotice(
        t('mapping.done')
          .replace('{name}', name)
          .replace('{plans}', number(result.relinked.planExercises))
          .replace('{sets}', number(result.relinked.loggedSets))
      );
      setAddingName(false);
      setAddDraft({ name: '', catalogueId: '' });
      setPickerQuery('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'the name did not save');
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

  /** The entry picker: one list, one click, and the row is re-pointed. */
  const picker = (onPick: (entry: CatalogExercise) => void, currentId?: string) => (
    <div className="rounded-lg border border-white/10 bg-black/40 p-2 space-y-1.5" data-mapping-picker="true">
      <div className="relative">
        <Search className="w-3 h-3 text-neutral-500 absolute start-2 top-1/2 -translate-y-1/2" />
        <input
          value={pickerQuery}
          onChange={(event) => setPickerQuery(event.target.value)}
          placeholder={t('mapping.pickerPlaceholder')}
          className="w-full rounded-lg border border-white/10 bg-neutral-950 ps-7 pe-2 py-1 text-[11px] text-white outline-none focus:border-amber-500/50"
          data-mapping-picker-search="true"
        />
      </div>
      <div className="max-h-52 overflow-y-auto space-y-1">
        {pickableEntries.map((entry) => (
          <button
            key={entry.id}
            type="button"
            disabled={busyKey === '__add__'}
            onClick={() => onPick(entry)}
            className={`w-full flex items-center justify-between gap-2 rounded-lg border px-2 py-1 text-start cursor-pointer ${
              entry.id === currentId
                ? 'border-amber-400/50 bg-amber-500/10 text-amber-100'
                : 'border-white/10 bg-white/[0.03] text-neutral-200 hover:bg-white/10'
            }`}
            data-mapping-pick={entry.id}
          >
            <span className="min-w-0 text-[11px]" dir="auto">
              {lang === 'ar' ? entry.name.ar : entry.name.en}
              <span className="ms-1.5 text-[10px] text-neutral-500">{MUSCLE_BY_ID[entry.primary.muscle]?.label[lang]}</span>
            </span>
            <span className="shrink-0 font-mono text-[9px] text-neutral-500" dir="ltr">{entry.id}</span>
          </button>
        ))}
        {pickableEntries.length === 0 && (
          <p className="px-2 py-1 text-[10px] text-neutral-500">{t('mapping.pickerEmpty')}</p>
        )}
      </div>
    </div>
  );

  return (
    <div className="rounded-2xl border border-white/10 bg-neutral-900/60 p-3 space-y-3" data-exercise-mapping="true">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-white inline-flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-amber-300" /> {t('mapping.title')}
        </h3>
        <span className="text-[10px] text-neutral-400" data-mapping-totals="true">
          {t('mapping.totalsLabel')
            .replace('{unmapped}', number(queue.totals.unmapped))
            .replace('{names}', number(queue.totals.names))}
        </span>
      </div>
      <p className="text-[10px] leading-relaxed text-neutral-400">{t('mapping.help')}</p>

      {/* How a name gets recorded. The question was asked in these words, so it is answered
          where the names are, not in a document somewhere else. */}
      <div className="rounded-xl border border-white/10 bg-neutral-950/50 px-3 py-2 space-y-1" data-mapping-howto="true">
        <p className="text-[10px] font-bold text-neutral-300">{t('mapping.howTitle')}</p>
        <ol className="space-y-0.5 text-[10px] leading-relaxed text-neutral-400">
          <li>{t('mapping.how1')}</li>
          <li>{t('mapping.how2')}</li>
          <li>{t('mapping.how3')}</li>
        </ol>
      </div>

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
                    {MUSCLE_IDS.map((muscle) => (
                      <option key={muscle} value={muscle}>{MUSCLE_BY_ID[muscle].label[lang]}</option>
                    ))}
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

      {/* The names that already resolve: what each one points at, and the two things an
          admin needs over his own decisions — point it somewhere else, or take it back. */}
      {!loading && knownCount > 0 && (
        <div className="rounded-xl border border-white/10 bg-black/30 p-2 space-y-1.5" data-mapping-known="true">
          <button
            type="button"
            onClick={() => setShowMapped((prev) => !prev)}
            aria-expanded={showMapped}
            className="w-full flex items-center justify-between gap-2 text-[11px] font-semibold text-neutral-300 cursor-pointer"
            data-mapping-mapped-toggle="true"
          >
            <span>
              {t('mapping.mappedTitle')} ({number(knownCount)})
              <span className="ms-1.5 text-[10px] font-normal text-neutral-500">
                {t('mapping.mappedBreakdown')
                  .replace('{decided}', number(decisionCount))
                  .replace('{named}', number(knownCount - decisionCount))}
              </span>
            </span>
            <ChevronDown className={`w-3.5 h-3.5 text-neutral-500 transition-transform ${showMapped ? 'rotate-180' : ''}`} />
          </button>

          {showMapped && (
            <>
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <div className="relative flex-1 min-w-[10rem]">
                  <Search className="w-3 h-3 text-neutral-500 absolute start-2 top-1/2 -translate-y-1/2" />
                  <input
                    value={knownQuery}
                    onChange={(event) => setKnownQuery(event.target.value)}
                    placeholder={t('mapping.searchKnown')}
                    className="w-full rounded-lg border border-white/10 bg-neutral-950 ps-7 pe-2 py-1 text-[11px] text-white outline-none focus:border-amber-500/50"
                    data-mapping-known-search="true"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAddingName(!addingName);
                    setPickerQuery('');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2 py-1 text-[10px] font-semibold text-neutral-200 hover:bg-white/10 cursor-pointer"
                  data-mapping-add-name="true"
                >
                  <Plus className="w-3 h-3" /> {t('mapping.addName')}
                </button>
              </div>

              {/* A name no plan uses yet can be recorded now, so the next sheet that carries
                  it resolves without waiting for a decision. */}
              {addingName && (
                <div className="rounded-lg border border-white/10 bg-black/40 p-2 space-y-1.5" data-mapping-add-form="true">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">{t('mapping.addNameTitle')}</p>
                  <input
                    value={addDraft.name}
                    onChange={(event) => setAddDraft({ ...addDraft, name: event.target.value })}
                    placeholder={t('mapping.addNamePlaceholder')}
                    className="w-full rounded border border-white/10 bg-black/50 px-2 py-1 text-[11px] text-white"
                    dir="auto"
                    data-mapping-add-name-field="true"
                  />
                  {picker((entry) => setAddDraft({ ...addDraft, catalogueId: entry.id }), addDraft.catalogueId)}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!addDraft.name.trim() || !addDraft.catalogueId || busyKey === '__add__'}
                      onClick={() => void addName()}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer disabled:opacity-40"
                      data-mapping-add-save="true"
                    >
                      {busyKey === '__add__' ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                      {t('mapping.save')}
                    </button>
                    <button
                      type="button"
                      onClick={() => { setAddingName(false); setAddDraft({ name: '', catalogueId: '' }); }}
                      className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[10px] font-semibold text-neutral-300 cursor-pointer"
                    >
                      <X className="w-3 h-3" /> {t('mapping.cancel')}
                    </button>
                    <span className="text-[10px] text-neutral-500">
                      {addDraft.catalogueId ? entryLabel(entryFor(addDraft.catalogueId)) : t('mapping.addNamePick')}
                    </span>
                  </div>
                </div>
              )}

              {filteredKnown.length === 0 && (
                <p className="px-1 py-1 text-[10px] text-neutral-500">{t('mapping.searchEmpty')}</p>
              )}

              {filteredKnown.map((row) => {
                const entry = entryFor(row.catalogueId);
                const decision = decisionFor(row.nameKey);
                const busy = busyKey === row.nameKey;
                return (
                  <div key={row.nameKey} className="rounded-lg border border-white/10 bg-black/40 p-2 space-y-1.5" data-mapping-mapped={row.nameKey}>
                    {rowHeader(row, true)}
                    <p className="text-[10px] text-neutral-400" dir="auto">
                      {entry ? entryLabel(entry) : row.catalogueId}
                      {' · '}
                      {row.via === 'decision'
                        ? t('mapping.viaDecision')
                        : row.via === 'alias'
                          ? t('mapping.viaAlias')
                          : t('mapping.viaName')}
                      {' · '}
                      {t('mapping.rowMeta')
                        .replace('{users}', number(row.users))
                        .replace('{sets}', number(row.loggedSets))
                        .replace('{plans}', number(row.planExercises))}
                    </p>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {row.via === 'decision' ? (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setRelinking(relinking === row.nameKey ? null : row.nameKey);
                              setConfirmDelete(null);
                              setPickerQuery('');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2 py-1 text-[10px] font-semibold text-neutral-200 hover:bg-white/10 cursor-pointer disabled:opacity-40"
                            data-mapping-relink={row.nameKey}
                          >
                            <Pencil className="w-3 h-3" /> {t('mapping.changeLink')}
                          </button>
                          {confirmDelete === row.nameKey ? (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void removeDecision(row)}
                                className="inline-flex items-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-500 px-2 py-1 text-[10px] font-bold text-white cursor-pointer disabled:opacity-40"
                                data-mapping-delete-confirm={row.nameKey}
                              >
                                {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                                {t('mapping.deleteYes')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDelete(null)}
                                className="rounded-lg bg-white/10 px-2 py-1 text-[10px] font-semibold text-neutral-300 cursor-pointer"
                              >
                                {t('mapping.cancel')}
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => { setConfirmDelete(row.nameKey); setRelinking(null); }}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-400/30 bg-rose-500/10 px-2 py-1 text-[10px] font-semibold text-rose-200 hover:bg-rose-500/20 cursor-pointer disabled:opacity-40"
                              data-mapping-delete={row.nameKey}
                            >
                              <Trash2 className="w-3 h-3" /> {t('mapping.deleteDecision')}
                            </button>
                          )}
                          {decision && (
                            // Who decided, in words. The stored value can be an internal
                            // account id, which is not a person's name and must not be read
                            // as one; it stays on the tooltip for whoever needs it.
                            <span className="text-[10px] text-neutral-500" title={decision.decidedBy || undefined}>
                              {t('mapping.decidedBy').replace('{when}', readableDate(decision.decidedAt, lang))}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-[10px] text-neutral-500">{t('mapping.noDecision')}</span>
                      )}
                    </div>

                    {confirmDelete === row.nameKey && (
                      <p className="text-[10px] leading-relaxed text-rose-200/90" data-mapping-delete-note="true">
                        {t('mapping.deleteNote').replace('{name}', row.name)}
                      </p>
                    )}

                    {relinking === row.nameKey && picker((picked) => void link(row, picked.id), row.catalogueId)}
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default ExerciseMappingPanel;
