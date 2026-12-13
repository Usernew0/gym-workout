/**
 * The plates on the bar and the ramp up to it, inside the exercise card.
 *
 * Every number here comes from lib/plateMath, which reports what can actually be loaded.
 * When the request cannot be loaded the panel says the closest weight and the gap instead
 * of showing a target the member cannot put on the bar.
 */
import React from 'react';
import { useLang } from '../../lib/lang';
import {
  DEFAULT_PLATE_SET, formatPlateWeight, loadPlates, warmupRamp,
  type PlateSet, type PlateWeightSource,
} from '../../lib/plateMath';

export interface PlateCalculatorProps {
  /** The weight the member is working with, in the plate set's own unit. */
  targetKg: number;
  plateSet?: PlateSet;
  /**
   * Where that weight came from: the set being filled in, this week's heaviest, or last
   * week's best. The panel says which, so the number on screen is never unexplained.
   */
  source?: PlateWeightSource;
}

const fmt = (value: number): string => {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
};

/** The phrase the proof and the visual harness both look for, in one place. */
export const formatWeightAttr = (kg: number, unit: string): string => `${Math.round(kg * 100) / 100} ${unit}`;

const fill = (template: string, values: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));

const PlateCalculator: React.FC<PlateCalculatorProps> = ({ targetKg, plateSet, source }) => {
  const { t } = useLang();
  const set = plateSet || DEFAULT_PLATE_SET;
  const load = loadPlates(targetKg, set);
  const ramp = warmupRamp(targetKg, set);

  return (
    <div className="rd-plates rounded-xl border border-white/10 bg-black/40 px-2.5 py-2 space-y-1.5">
      <div className="flex flex-wrap items-center gap-x-2">
        <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">{t('plates.title')}</span>
        <span className="text-[10px] text-neutral-500">
          {t('plates.bar')} <bdi>{fmt(set.barKg)}</bdi> {set.unit}
        </span>
      </div>

      <p className="text-[11px] text-neutral-200">
        <span className="text-neutral-500">{t('plates.perSide')} </span>
        <bdi className="font-semibold text-white">
          {load.perSide.length > 0 ? load.perSide.map((plate) => fmt(plate)).join(' + ') : t('plates.none')}
        </bdi>
      </p>

      {source && (
        <p className="text-[10px] text-neutral-500" data-plate-source={source}>
          {t(`plates.from.${source}`)}
        </p>
      )}

      <p className={`text-[10px] leading-relaxed ${load.exact ? 'text-emerald-200' : 'text-amber-200'}`}>
        {load.exact
          ? t('plates.exact')
          : load.loadedKg <= set.barKg && targetKg < set.barKg
          ? t('plates.belowBar')
          : fill(t('plates.gap'), { kg: fmt(load.loadedKg), unit: set.unit, gap: fmt(load.gapKg) })}
      </p>

      <div className="space-y-0.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">{t('plates.ramp')}</span>
        {ramp.length === 0 ? (
          <p className="text-[10px] text-neutral-500">{t('plates.rampNone')}</p>
        ) : (
          <ul className="space-y-0.5">
            {ramp.map((step) => (
              <li key={step.percent} className="flex flex-wrap items-center gap-x-2 text-[11px] text-neutral-300">
                <bdi className="font-semibold text-white">{fmt(step.kg)} {set.unit}</bdi>
                <span className="text-neutral-500">{step.percent}%</span>
                <bdi className="text-neutral-400">{step.plates.map((plate) => fmt(plate)).join(' + ')}</bdi>
                {step.roundedKg > 0 && (
                  <span className="text-neutral-600">
                    {t('plates.rampRoundedPrefix')}{' '}
                    {/* The weight is its own left-to-right island: inside an Arabic
                        sentence the digits and the unit would otherwise be laid out right
                        to left and read as "kg 50.5". */}
                    <bdi dir="ltr" data-rounded-from={formatWeightAttr(step.idealKg, set.unit)}>
                      {formatPlateWeight(step.idealKg, set.unit)}
                    </bdi>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

    </div>
  );
};

export default PlateCalculator;
