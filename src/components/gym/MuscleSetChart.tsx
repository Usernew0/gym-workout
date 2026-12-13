/**
 * Sets per muscle over a window.
 *
 * Plain bars rather than a chart library: the app's CSS styles SVG fills for its other
 * charts, and a bar that renders in the DOM but not on screen is worse than no bar. Each
 * row is a label, a bar whose width is its share of the busiest muscle, and the count.
 *
 * It draws what the aggregation already counted: completed sets the catalogue attributed to
 * a muscle. It is not an activation measurement, and the footnote says so. Sets whose
 * exercise the catalogue has never seen are counted and reported separately instead of
 * being folded into the nearest muscle.
 */
import React from 'react';
import { BarChart3 } from 'lucide-react';
import { useLang } from '../../lib/lang';
import {
  buildMuscleChartRows,
  chartConfidence,
  chartEvidence,
  chartValueLabel,
  muscleChartIsEmpty,
  unattributedSets,
  unmappedLines,
} from '../../lib/muscleChart';
import { phraseForCount } from '../../lib/counts';
import type { MuscleFocusSummary } from '../../lib/exerciseCatalog/aggregate';

export interface MuscleSetChartProps {
  summary: MuscleFocusSummary | null | undefined;
  /** Localized label for the window, e.g. "7 days". */
  windowLabel: string;
  /** How many muscles to draw. */
  top?: number;
}

const MuscleSetChart: React.FC<MuscleSetChartProps> = ({ summary, windowLabel, top = 8 }) => {
  const { t, lang } = useLang();
  const rows = buildMuscleChartRows(summary, lang, top);
  const evidence = chartEvidence(summary);
  const unmapped = unmappedLines(summary);
  const confidence = chartConfidence(summary);
  const unattributed = unattributedSets(summary);
  const busiest = rows.reduce((max, row) => Math.max(max, row.sets), 0);

  return (
    <div className="gym-card rd-muscle-chart rounded-xl border border-white/10 bg-neutral-950/60 p-3 space-y-2" data-muscle-chart>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-neutral-400">
          {t('muscleChart.title')}
        </span>
        <span className="text-[10px] text-neutral-500">{windowLabel}</span>
      </div>

      {muscleChartIsEmpty(rows) ? (
        <div className="h-32 rounded-lg border border-dashed border-white/10 flex flex-col items-center justify-center text-center p-3">
          <BarChart3 className="w-6 h-6 text-neutral-600 mb-1" />
          <p className="text-xs font-semibold text-neutral-300">{t('muscleChart.empty')}</p>
          <p className="text-[11px] text-neutral-500 mt-1">{t('muscleChart.emptyHint')}</p>
        </div>
      ) : (
        <ul className="space-y-1.5">
          {rows.map((row) => (
            <li key={row.id} className="space-y-0.5" data-muscle-row={row.id} data-sets={row.sets}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[11px] font-semibold text-neutral-200">{row.label}</span>
                <span className="text-[11px] font-mono tabular-nums text-neutral-400">
                  <bdi>{chartValueLabel(lang, row.sets)}</bdi>
                </span>
              </div>
              <div className="h-2 rounded-full bg-white/5 overflow-hidden">
                <div
                  className="h-full rounded-full bg-amber-500"
                  style={{ width: `${busiest > 0 ? Math.max(4, Math.round((row.sets / busiest) * 100)) : 0}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}

      <p className="text-[10px] leading-relaxed text-neutral-600">{t('muscleChart.notActivation')}</p>
      {/* How much the numbers above can carry, with the reason rather than a verdict on its own. */}
      {confidence && (
        <p className="text-[10px] leading-relaxed text-neutral-400" data-muscle-confidence={confidence.level}>
          {t(`muscleChart.confidence.${confidence.level}`)}
          {confidence.reasons.length > 0 && ` ${confidence.reasons.map((reason) => t(`muscleChart.why.${reason}`)).join(', ')}.`}
        </p>
      )}
      {unattributed > 0 && (
        <div className="space-y-0.5" data-muscle-unmapped={unattributed}>
          <p className="text-[10px] leading-relaxed text-amber-200/80">
            {t('muscleChart.unmappedTotal').replace('{value}', chartValueLabel(lang, unattributed))}
          </p>
          {/* Named, because a count leaves the member asking which exercise it was. */}
          <ul className="space-y-0.5">
            {unmapped.lines.map((line) => (
              <li
                key={line.name}
                className="text-[10px] leading-relaxed text-neutral-400"
                data-muscle-unmapped-name={line.name}
              >
                {t('muscleChart.unmappedLine')
                  .replace('{name}', line.name)
                  .replace('{value}', chartValueLabel(lang, line.sets))}
                {line.reason !== 'not-in-catalogue' && (
                  <span className="text-neutral-600"> · {t(`muscleChart.unmappedReason.${line.reason}`)}</span>
                )}
              </li>
            ))}
          </ul>
          {unmapped.more > 0 && (
            <p className="text-[10px] text-neutral-600">
              {t('muscleChart.unmappedMore').replace('{n}', String(unmapped.more))}
            </p>
          )}
        </div>
      )}

      {/* What the bars were counted from, and why. These describe how the sets were dated,
          not what counts as work: the rows above are the same either way. A zero is never
          printed, so a clean window carries no lines. */}
      {evidence.facts.length > 0 && (
        <div className="border-t border-white/10 pt-2 space-y-0.5" data-muscle-evidence>
          <p className="text-[10px] font-semibold text-neutral-400">{t('muscleChart.evidenceTitle')}</p>
          {evidence.facts.map((fact) => (
            <p
              key={fact.key}
              className="text-[10px] leading-relaxed text-neutral-500"
              data-muscle-fact={fact.key}
              data-sets={fact.sets}
            >
              {t(`muscleChart.fact.${fact.key}`).replace('{value}', phraseForCount(lang, 'set', fact.sets))}
            </p>
          ))}
          {evidence.caveats.map((caveat) => (
            <p
              key={caveat}
              className="text-[10px] leading-relaxed text-neutral-600"
              data-muscle-caveat={caveat}
            >
              {t(`muscleChart.caveat.${caveat}`)}
            </p>
          ))}
        </div>
      )}
    </div>
  );
};

export default MuscleSetChart;
