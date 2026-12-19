/**
 * The body measurements card: a day, a unit, the sites the member measured, and the numbers
 * they have recorded before.
 *
 * The card owns nothing. Entries, the display unit and today's date arrive as props, and the
 * card reports what the member wants saved. That is what lets it be rendered on its own in the
 * harness, and it keeps the rule about what may be saved in one place: lib/measurements.
 *
 * Nothing is written anywhere from here. The account document only accepts the keys the server
 * lists as member-writable, and body measurements is not one of them yet, so a save from this
 * card would be acknowledged and dropped. It is built and proven, and stays unmounted until
 * that server key lands.
 */
import React, { useMemo, useState } from 'react';
import { Check, Ruler, Trash2 } from 'lucide-react';
import { useLang } from '../../lib/lang';
import {
  MEASUREMENT_SITES, checkMeasurement, entryHasValues, newEntryId, saveEntry,
  siteSummaries, type LengthUnit, type MeasurementEntry, type MeasurementProblem,
  type MeasurementSite,
} from '../../lib/measurements';

export interface MeasurementsSectionProps {
  entries: MeasurementEntry[];
  /** The unit the summary is shown in, and the unit a new entry starts in. */
  unit: LengthUnit;
  /** Today, as the member's own timezone sees it: YYYY-MM-DD. */
  todayISO: string;
  onChangeUnit: (unit: LengthUnit) => void;
  /**
   * Saves the list and says whether it landed. A promise that resolves with ok:false, or that
   * rejects, leaves the form filled: the card never reports a save it did not see succeed.
   */
  onSave: (entries: MeasurementEntry[]) => void | Promise<{ ok: boolean } | void>;
  onDelete: (id: string) => void;
}

const fill = (template: string, values: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));

const fmt = (value: number): string => String(Math.round(value * 10) / 10);

const MeasurementsSection: React.FC<MeasurementsSectionProps> = ({
  entries, unit, todayISO, onChangeUnit, onSave, onDelete,
}) => {
  const { t } = useLang();
  const [date, setDate] = useState(todayISO);
  const [draft, setDraft] = useState<Partial<Record<MeasurementSite, string>>>({});
  const [note, setNote] = useState('');
  const [problems, setProblems] = useState<Partial<Record<MeasurementSite, MeasurementProblem>>>({});
  const [nothingTyped, setNothingTyped] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  const ordered = useMemo(
    () => [...entries].sort((a, b) => b.date.localeCompare(a.date)),
    [entries],
  );
  const summaries = useMemo(() => siteSummaries(ordered, unit), [ordered, unit]);
  const summaryBySite = useMemo(
    () => new Map(summaries.map((row) => [row.site, row])),
    [summaries],
  );

  const typedSites = MEASUREMENT_SITES.filter((site) => (draft[site] || '').trim().length > 0);

  const save = async () => {
    const nextProblems: Partial<Record<MeasurementSite, MeasurementProblem>> = {};
    const values: Partial<Record<MeasurementSite, number>> = {};
    for (const site of typedSites) {
      const check = checkMeasurement(site, draft[site] || '', unit, date, todayISO);
      if (!check.ok && check.problem) {
        nextProblems[site] = check.problem;
        continue;
      }
      values[site] = parseFloat((draft[site] || '').trim().replace(',', '.'));
    }
    setProblems(nextProblems);
    setNothingTyped(typedSites.length === 0);
    setSaved(false);
    setSaveFailed(false);
    if (typedSites.length === 0 || Object.keys(nextProblems).length > 0) return;
    const entry: MeasurementEntry = {
      id: newEntryId(date, Date.now()),
      date,
      unit,
      values,
      ...(note.trim() ? { note: note.trim() } : {}),
      updatedAt: new Date().toISOString(),
    };
    if (!entryHasValues(entry)) return;
    const next = saveEntry(ordered, entry);
    setSaving(true);
    let landed = true;
    try {
      const result = await onSave(next);
      landed = !(result && typeof result === 'object' && 'ok' in result && result.ok === false);
    } catch {
      landed = false;
    }
    setSaving(false);
    if (!landed) {
      // The form keeps what was typed: a failed write must never look like a saved one.
      setSaveFailed(true);
      return;
    }
    setSaved(true);
    setDraft({});
    setNote('');
  };

  return (
    <div className="rd-measure rounded-xl border border-white/10 bg-neutral-900/70 p-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-neutral-300">
          <Ruler className="w-3 h-3" /> {t('measure.title')}
        </span>
        <div className="inline-flex overflow-hidden rounded-lg border border-white/10">
          {(['cm', 'in'] as LengthUnit[]).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => onChangeUnit(option)}
              data-measure-unit={option}
              aria-pressed={unit === option}
              className={`px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                unit === option ? 'bg-white text-black' : 'bg-transparent text-neutral-400'
              }`}
            >
              {option}
            </button>
          ))}
        </div>
      </div>

      <p className="text-[10px] leading-relaxed text-neutral-500">{t('measure.hint')}</p>

      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="text-[10px] uppercase tracking-wider text-neutral-500">{t('measure.date')}</span>
          <input
            type="date"
            value={date}
            max={todayISO}
            onChange={(event) => setDate(event.target.value)}
            className="mt-0.5 w-full rounded-lg border border-white/10 bg-black/50 px-2 py-1 text-[12px] text-white"
          />
        </label>
        <label className="block">
          <span className="text-[10px] uppercase tracking-wider text-neutral-500">{t('measure.note')}</span>
          <input
            type="text"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            className="mt-0.5 w-full rounded-lg border border-white/10 bg-black/50 px-2 py-1 text-[12px] text-white"
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-x-2 gap-y-1.5">
        {MEASUREMENT_SITES.map((site) => {
          const summary = summaryBySite.get(site);
          const problem = problems[site];
          return (
            <div key={site} className="space-y-0.5">
              <div className="flex items-baseline justify-between gap-1">
                <span className="text-[11px] text-neutral-300">{t(`measure.site.${site}`)}</span>
                {summary && (
                  <span className="text-[10px] text-neutral-500" data-measure-latest={site}>
                    {fmt(summary.value)} {summary.unit}
                  </span>
                )}
              </div>
              <div className="relative flex items-center">
                <input
                  type="text"
                  inputMode="decimal"
                  value={draft[site] || ''}
                  onChange={(event) => {
                    setDraft({ ...draft, [site]: event.target.value });
                    if (problems[site]) setProblems({ ...problems, [site]: undefined });
                  }}
                  aria-label={t(`measure.site.${site}`)}
                  data-measure-input={site}
                  className={`w-full rounded-lg border bg-black/50 px-2 py-1 text-[12px] text-white ${
                    problem ? 'border-rose-400/70' : 'border-white/10'
                  }`}
                />
                <span className="pointer-events-none absolute right-2 text-[10px] text-neutral-500">{unit}</span>
              </div>
              {problem && (
                <p className="text-[10px] text-rose-300" data-measure-problem={site}>
                  {t(`measure.problem.${problem}`)}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {nothingTyped && (
        <p className="text-[10px] text-amber-300" data-measure-nothing-typed="true">
          {t('measure.nothingTyped')}
        </p>
      )}

      <button
        type="button"
        onClick={save}
        disabled={saving}
        className="w-full rounded-lg bg-emerald-500 px-3 py-1.5 text-[12px] font-bold text-black inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
      >
        <Check className="w-3.5 h-3.5" /> {saving ? t('measure.saving') : t('measure.save')}
      </button>

      {saved && !saveFailed && (
        <p className="text-[10px] text-emerald-300" data-measure-saved="true">{t('measure.saved')}</p>
      )}
      {saveFailed && (
        <p className="text-[10px] text-rose-300" data-measure-save-failed="true">{t('measure.saveFailed')}</p>
      )}

      <div className="space-y-1.5">
        {ordered.length === 0 && (
          <div className="space-y-1">
            <p className="text-[11px] text-neutral-300">{t('measure.empty')}</p>
            <p className="text-[10px] text-neutral-500">{t('measure.emptyHint')}</p>
          </div>
        )}
        {ordered.map((entry) => (
          <div
            key={entry.id}
            className="rounded-lg border border-white/10 bg-black/40 px-2 py-1.5"
            data-measure-entry={entry.date}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-white">
                <bdi>{entry.date}</bdi>
              </span>
              <button
                type="button"
                onClick={() => onDelete(entry.id)}
                aria-label={fill(t('measure.deleteAria'), { date: entry.date })}
                className="text-neutral-500 hover:text-rose-300 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
            <p className="mt-0.5 text-[10px] leading-relaxed text-neutral-400">
              {MEASUREMENT_SITES.filter((site) => Number.isFinite(entry.values[site])).map((site) => (
                <span key={site} className="inline-block mr-2">
                  {t(`measure.site.${site}`)} <bdi>{fmt(entry.values[site] as number)}</bdi> {entry.unit}
                </span>
              ))}
            </p>
            {entry.note && <p className="text-[10px] text-neutral-500">{entry.note}</p>}
          </div>
        ))}
      </div>

      {summaries.length > 0 && (
        <div className="space-y-0.5 border-t border-white/10 pt-1.5">
          <span className="text-[10px] uppercase tracking-wider text-neutral-500">{t('measure.latest')}</span>
          {summaries.map((row) => (
            <p key={row.site} className="text-[10px] text-neutral-400" data-measure-summary={row.site}>
              <span className="text-neutral-300">{t(`measure.site.${row.site}`)}</span>{' '}
              <bdi className="text-white">{fmt(row.value)}</bdi> {row.unit}
              {row.change === null || row.previousDate === null ? (
                <span className="text-neutral-500"> · {t('measure.first')}</span>
              ) : (
                <span className="text-neutral-500">
                  {' · '}
                  {/* One bidi island for the whole phrase: an Arabic line otherwise moves the
                      separator to the end and glues the date onto the unit before it. */}
                  {/* The day is not repeated in this phrase: a date inside an Arabic sentence
                      reorders its own digits, and the day is already printed on the entry above. */}
                  <bdi dir="auto">{fill(t('measure.change'), {
                    value: `${row.change > 0 ? '+' : ''}${fmt(row.change)} ${row.unit}`,
                  })}</bdi>
                </span>
              )}
            </p>
          ))}
        </div>
      )}
    </div>
  );
};

export default MeasurementsSection;
