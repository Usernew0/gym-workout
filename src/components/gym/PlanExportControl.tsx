import { useState } from 'react';
import { Download, FileSpreadsheet, FileText, X } from 'lucide-react';
import type { WorkoutPlan } from '../../types';
import {
  dayTableColumns,
  dayTableLegend,
  planFixedColumns,
  planWeekColumns,
  type ExportShape,
} from '../../lib/exportContract';
import { exportWorkoutPlanToPdf } from '../../lib/workoutPdfExport';
import { exportWorkoutPlanToExcel } from '../../lib/workoutExcelExport';

interface PlanExportControlProps {
  plan: WorkoutPlan;
  ownerName?: string;
  t: (key: string) => string;
  lang?: 'en' | 'ar';
}

/**
 * One export control for both formats, with a preview built from the same column contract the
 * writers use, so what the preview shows is what the files contain.
 */
export function PlanExportControl({ plan, ownerName, t, lang = 'en' }: PlanExportControlProps) {
  const [open, setOpen] = useState(false);
  /* What the export did, said where the button is. The dialog used to close on the press, so a
     download that took a second looked exactly like a click that did nothing. */
  const [status, setStatus] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState<'excel' | 'pdf' | null>(null);

  const weeks = Math.max(1, Number(plan.weeks) || 1);
  const exercises = plan.exercises || [];
  const shape: ExportShape = {
    weeks,
    unit: plan.defaultWeightUnit || 'kg',
    hasRpe: Boolean(plan.hasRpeColumn) || exercises.some((ex) => Boolean(ex.targetRpe?.trim())),
    hasRir: Boolean(plan.hasRirColumn) || exercises.some((ex) => Boolean(ex.targetRir?.trim())),
  };

  const dayCols = dayTableColumns(shape);
  const planCols = planFixedColumns(shape);
  const weekCols = planWeekColumns(1, shape);

  // Same order the writers use: the sheet's own day order, then the sheet's exercise order.
  const days: string[] = [];
  exercises.forEach((ex) => {
    const day = (ex.day || '').trim() || '-';
    if (!days.includes(day)) days.push(day);
  });
  const previewRows = exercises.slice(0, 6);

  const loggedWeeksFor = (exerciseId: string) =>
    Array.from({ length: weeks }, (_, i) => i + 1).filter((w) => {
      const entry = plan.exerciseLogs?.[`w${w}`]?.[exerciseId];
      const done = (plan.progress?.[`w${w}`] || []).includes(exerciseId);
      const hasSets = Boolean(
        entry && (entry.sets?.length || entry.weight || entry.reps || entry.setEntries?.length || entry.notes)
      );
      return done || hasSets;
    });

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold bg-neutral-500/15 hover:bg-neutral-500/25 text-neutral-300 border border-neutral-500/30 transition-all cursor-pointer"
        title={t('plan.export')}
      >
        <Download className="w-3.5 h-3.5" />
        {t('plan.export')}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="gym-card w-full max-w-3xl max-h-[85vh] overflow-y-auto rounded-2xl border border-neutral-700 bg-neutral-950 p-5 space-y-4"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-white">{t('plan.exportPreviewTitle')}</h3>
                <p className="text-[11px] text-neutral-400 mt-1">
                  {plan.title} · {ownerName || plan.ownerUsername} · {t('plan.exportDaysLabel')}: {days.length} ·{' '}
                  {t('plan.exportExercisesLabel')}: {exercises.length} · {t('plan.exportWeeksLabel')}: {weeks}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 cursor-pointer"
                title={t('plan.exportClose')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl border border-neutral-800 overflow-x-auto">
              <table className="w-full text-[11px] text-neutral-200">
                <thead>
                  <tr className="bg-neutral-800/70 text-neutral-300">
                    {dayCols.map((col) => (
                      <th key={col.key} className="text-start font-bold px-2 py-1.5 whitespace-nowrap">
                        {lang === 'ar' ? col.ar : col.en}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {previewRows.map((ex, rowIdx) => {
                    const logged = loggedWeeksFor(ex.id);
                    return (
                      <tr key={ex.id || rowIdx} className={rowIdx % 2 === 0 ? 'bg-neutral-900/40' : ''}>
                        <td className="px-2 py-1.5 text-neutral-500">{rowIdx + 1}</td>
                        <td className="px-2 py-1.5 font-semibold whitespace-nowrap">{ex.name || '-'}</td>
                        <td className="px-2 py-1.5 text-center">{ex.sets || '-'}</td>
                        <td className="px-2 py-1.5 text-center">{ex.reps || '-'}</td>
                        {shape.hasRpe && <td className="px-2 py-1.5 text-center">{ex.targetRpe || '-'}</td>}
                        {shape.hasRir && <td className="px-2 py-1.5 text-center">{ex.targetRir || '-'}</td>}
                        <td className="px-2 py-1.5 max-w-[220px] truncate">{ex.notes || '-'}</td>
                        <td className="px-2 py-1.5 text-neutral-400">
                          {logged.length > 0
                            ? logged.map((w) => `W${w}`).join(', ')
                            : t('plan.exportNoLogs')}
                        </td>
                      </tr>
                    );
                  })}
                  {exercises.length > previewRows.length && (
                    <tr>
                      <td colSpan={dayCols.length} className="px-2 py-1.5 text-neutral-500">
                        + {exercises.length - previewRows.length} {t('plan.exportMoreRows')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="text-[10.5px] text-neutral-500 italic">{dayTableLegend(shape, lang)}</p>

            <div className="text-[11px] text-neutral-400 space-y-1">
              <p>
                <span className="font-semibold text-neutral-300">{t('plan.exportSheet')}:</span>{' '}
                {planCols.map((c) => (lang === 'ar' ? c.ar : c.en)).join(' · ')}
              </p>
              <p>
                <span className="font-semibold text-neutral-300">{t('plan.exportPerWeek')}:</span>{' '}
                {weekCols.map((c) => (lang === 'ar' ? c.ar : c.en)).join(' · ')} × {weeks}
              </p>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={busy !== null}
                onClick={async () => {
                  setBusy('excel');
                  setStatus(null);
                  try {
                    const filename = await exportWorkoutPlanToExcel(plan, { ownerName });
                    setStatus({ tone: 'ok', text: t('plan.exportDone').replace('{f}', filename) });
                  } catch (error) {
                    setStatus({ tone: 'error', text: `${t('plan.exportFailed')} ${(error as Error)?.message || ''}`.trim() });
                  } finally {
                    setBusy(null);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-bold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/40 cursor-pointer disabled:opacity-50"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                {busy === 'excel' ? t('plan.exportWorking') : t('plan.exportExcel')}
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  setBusy('pdf');
                  setStatus(null);
                  try {
                    const filename = exportWorkoutPlanToPdf(plan, { ownerName });
                    setStatus({ tone: 'ok', text: t('plan.exportDone').replace('{f}', filename) });
                  } catch (error) {
                    setStatus({ tone: 'error', text: `${t('plan.exportFailed')} ${(error as Error)?.message || ''}`.trim() });
                  } finally {
                    setBusy(null);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-bold bg-red-500/20 hover:bg-red-500/30 text-red-200 border border-red-500/40 cursor-pointer disabled:opacity-50"
              >
                <FileText className="w-3.5 h-3.5" />
                {busy === 'pdf' ? t('plan.exportWorking') : t('plan.exportPdf')}
              </button>
            </div>
            {status && (
              <p
                data-testid="plan-export-status"
                role="status"
                className={`text-[11px] font-semibold ${status.tone === 'ok' ? 'text-emerald-300' : 'text-rose-300'}`}
              >
                {status.text}
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
