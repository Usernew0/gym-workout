/**
 * The member's body, front and back, shaded by the working sets the map attributed to
 * each muscle.
 *
 * This is a diagram, not an anatomical illustration: shapes are grouped by the same
 * muscle ids the catalogue uses, and a muscle with no counted sets is drawn as an
 * outline, never as a zero. Shading is proportional to the window's largest muscle, so
 * the picture shows where the work went relative to the rest of the body, not an
 * absolute volume.
 *
 * Nothing here claims activation. The only input is `MuscleFocusSummary`, which counts
 * completed sets attributed through the reviewed catalogue.
 */
import { MUSCLE_BY_ID } from '../../../lib/exerciseCatalog/taxonomy';
import type { MuscleId } from '../../../lib/exerciseCatalog/taxonomy';
import type { MuscleFocusSummary } from '../../../lib/exerciseCatalog/aggregate';

type Ellipse = { muscle: MuscleId; cx: number; cy: number; rx: number; ry: number; rotate?: number };
type Outline = { d: string };

const FRONT_MUSCLES: Ellipse[] = [
  { muscle: 'neck', cx: 100, cy: 74, rx: 10, ry: 9 },
  { muscle: 'chest', cx: 85, cy: 114, rx: 17, ry: 15 },
  { muscle: 'chest', cx: 115, cy: 114, rx: 17, ry: 15 },
  { muscle: 'shoulders', cx: 60, cy: 98, rx: 12, ry: 14 },
  { muscle: 'shoulders', cx: 140, cy: 98, rx: 12, ry: 14 },
  { muscle: 'biceps', cx: 52, cy: 144, rx: 10, ry: 23, rotate: -6 },
  { muscle: 'biceps', cx: 148, cy: 144, rx: 10, ry: 23, rotate: 6 },
  { muscle: 'forearms', cx: 45, cy: 192, rx: 8, ry: 24 },
  { muscle: 'forearms', cx: 155, cy: 192, rx: 8, ry: 24 },
  { muscle: 'core', cx: 100, cy: 172, rx: 13, ry: 27 },
  { muscle: 'core', cx: 78, cy: 178, rx: 8, ry: 22 },
  { muscle: 'core', cx: 122, cy: 178, rx: 8, ry: 22 },
  { muscle: 'adductors', cx: 91, cy: 240, rx: 7, ry: 17 },
  { muscle: 'adductors', cx: 109, cy: 240, rx: 7, ry: 17 },
  { muscle: 'quads', cx: 80, cy: 288, rx: 15, ry: 44 },
  { muscle: 'quads', cx: 120, cy: 288, rx: 15, ry: 44 },
];

const BACK_MUSCLES: Ellipse[] = [
  { muscle: 'traps', cx: 100, cy: 92, rx: 22, ry: 12 },
  { muscle: 'traps', cx: 100, cy: 122, rx: 15, ry: 18 },
  { muscle: 'shoulders', cx: 60, cy: 98, rx: 12, ry: 14 },
  { muscle: 'shoulders', cx: 140, cy: 98, rx: 12, ry: 14 },
  { muscle: 'back', cx: 78, cy: 148, rx: 15, ry: 30 },
  { muscle: 'back', cx: 122, cy: 148, rx: 15, ry: 30 },
  { muscle: 'back', cx: 100, cy: 196, rx: 12, ry: 16 },
  { muscle: 'triceps', cx: 52, cy: 144, rx: 10, ry: 23, rotate: -6 },
  { muscle: 'triceps', cx: 148, cy: 144, rx: 10, ry: 23, rotate: 6 },
  { muscle: 'forearms', cx: 45, cy: 192, rx: 8, ry: 24 },
  { muscle: 'forearms', cx: 155, cy: 192, rx: 8, ry: 24 },
  { muscle: 'glutes', cx: 84, cy: 232, rx: 17, ry: 19 },
  { muscle: 'glutes', cx: 116, cy: 232, rx: 17, ry: 19 },
  { muscle: 'hamstrings', cx: 80, cy: 292, rx: 14, ry: 40 },
  { muscle: 'hamstrings', cx: 120, cy: 292, rx: 14, ry: 40 },
  { muscle: 'calves', cx: 82, cy: 368, rx: 10, ry: 25 },
  { muscle: 'calves', cx: 118, cy: 368, rx: 10, ry: 25 },
];

/** The neutral body the muscle shapes sit on. */
const BODY: Outline[] = [
  { d: 'M100 12a26 26 0 1 0 0.1 0Z' },
  { d: 'M88 62h24v18H88Z' },
  { d: 'M64 84q36-12 72 0l6 118q-42 14-84 0Z' },
  { d: 'M64 198q36 12 72 0l-4 34q-32 10-64 0Z' },
  { d: 'M36 104q10-8 20 0l6 60-8 54-14-2 4-56Z' },
  { d: 'M164 104q-10-8-20 0l-6 60 8 54 14-2-4-56Z' },
  { d: 'M66 226q14-6 30-2l-2 190-18 2-8-96Z' },
  { d: 'M134 226q-14-6-30-2l2 190 18 2 8-96Z' },
];

export interface BodyMapProps {
  summary: MuscleFocusSummary;
  lang: 'en' | 'ar';
  selected?: MuscleId | null;
  onSelect?: (muscle: MuscleId | null) => void;
  /** Labels for the two views, already translated. */
  labels: { front: string; back: string };
  className?: string;
}

const shade = (value: number, max: number): number => {
  if (value <= 0 || max <= 0) return 0;
  return 0.22 + 0.7 * Math.min(1, value / max);
};

function View({
  muscles, summary, selected, onSelect, label, viewBox,
}: {
  muscles: Ellipse[];
  summary: MuscleFocusSummary;
  selected?: MuscleId | null;
  onSelect?: (muscle: MuscleId | null) => void;
  label: string;
  viewBox: string;
}) {
  const byMuscle = new Map(summary.muscles.map((row) => [row.muscle, row]));
  const max = Math.max(...summary.muscles.map((row) => row.estimated), 0);

  return (
    <svg viewBox={viewBox} role="img" aria-label={label} className="w-full h-auto max-h-[380px]">
      <g fill="rgba(255,255,255,0.075)" stroke="rgba(255,255,255,0.16)" strokeWidth="1">
        {BODY.map((shape, i) => <path key={i} d={shape.d} />)}
      </g>
      <g>
        {muscles.map((shape, i) => {
          const row = byMuscle.get(shape.muscle);
          const value = row?.estimated ?? 0;
          const opacity = shade(value, max);
          const isSelected = selected === shape.muscle;
          const name = MUSCLE_BY_ID[shape.muscle].label;
          return (
            <g key={`${shape.muscle}-${i}`}>
              <ellipse
                cx={shape.cx}
                cy={shape.cy}
                rx={shape.rx}
                ry={shape.ry}
                transform={shape.rotate ? `rotate(${shape.rotate} ${shape.cx} ${shape.cy})` : undefined}
                fill={opacity > 0 ? `rgba(52,211,153,${opacity.toFixed(3)})` : 'rgba(255,255,255,0.07)'}
                stroke={isSelected ? '#ffffff' : 'rgba(255,255,255,0.18)'}
                strokeWidth={isSelected ? 2 : 1}
                onClick={() => onSelect?.(isSelected ? null : shape.muscle)}
                style={{ cursor: onSelect ? 'pointer' : 'default' }}
              >
                <title>{`${name.en} · ${value} ${summary.windowDays === 7 ? '7d' : '30d'}`}</title>
              </ellipse>
            </g>
          );
        })}
      </g>
    </svg>
  );
}

export default function BodyMap({ summary, lang, selected, onSelect, labels, className }: BodyMapProps) {
  return (
    <div className={`grid grid-cols-2 gap-2 max-w-[440px] mx-auto ${className || ''}`} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <div>
        <View muscles={FRONT_MUSCLES} summary={summary} selected={selected} onSelect={onSelect} label={labels.front} viewBox="34 0 132 440" />
        <p className="text-[10px] uppercase tracking-wider text-neutral-500 text-center mt-1">{labels.front}</p>
      </div>
      <div>
        <View muscles={BACK_MUSCLES} summary={summary} selected={selected} onSelect={onSelect} label={labels.back} viewBox="34 0 132 440" />
        <p className="text-[10px] uppercase tracking-wider text-neutral-500 text-center mt-1">{labels.back}</p>
      </div>
    </div>
  );
}
