/**
 * The member's body, front and back, shaded by the working sets the map attributed to
 * each muscle.
 *
 * The figure is drawn, not traced from anyone's anatomy plate: one silhouette per part
 * (head, torso, arm, leg) with a soft edge, then each muscle as its own shape sitting on
 * it, so the contours between muscles are visible. A muscle carries a shadow, a fill and
 * a sheen, which is what gives the shapes depth instead of leaving them flat stickers.
 * Every shape is clipped to the silhouette, so a muscle can never spill outside the body.
 *
 * Shapes are grouped by the same muscle ids the catalogue uses. Shading is proportional to
 * the window's largest muscle, so the picture shows where the work went relative to the
 * rest of the body, not an absolute volume. A muscle with no counted sets is drawn as a
 * faint contour, never as a zero.
 *
 * Nothing here claims activation. The only input is `MuscleFocusSummary`, which counts
 * completed sets attributed through the reviewed catalogue.
 */
import { MUSCLE_BY_ID } from '../../../lib/exerciseCatalog/taxonomy';
import type { MuscleId } from '../../../lib/exerciseCatalog/taxonomy';
import type { MuscleFocusSummary } from '../../../lib/exerciseCatalog/aggregate';
import { useLang } from '../../../lib/lang';

type Shape = { muscle: MuscleId; mirror: boolean; d: string };

/** One silhouette per part; the arm and the leg are drawn once and mirrored. */
const HEAD = 'M100 6 C88 6 79 16 79 30 C79 44 88 55 100 56 C112 55 121 44 121 30 C121 16 112 6 100 6 Z';
const TORSO = 'M100 62 C93 62 85 65 79 70 C72 75 65 84 63 94 C61 102 63 110 66 116 C69 123 70 131 71 139 C74 152 76 163 78 173 C75 185 73 199 74 211 C79 225 90 237 100 241 C110 237 121 225 126 211 C127 199 125 185 122 173 C124 163 126 152 128 139 C130 131 131 123 133 116 C136 110 138 102 136 94 C135 84 128 75 121 70 C115 65 107 62 100 62 Z';
const ARM = 'M78 76 C68 79 62 89 60 102 C59 116 58 129 59 141 C56 155 54 171 54 186 C54 196 56 203 58 207 C56 215 57 225 61 229 C67 232 71 228 71 222 C71 214 69 208 69 204 C71 190 73 174 72 158 C74 146 76 134 75 120 C76 108 79 96 81 88 C82 84 81 77 78 76 Z';
const LEG = 'M75 203 C67 221 65 245 65 267 C65 291 67 309 69 325 C67 343 67 367 69 391 C70 403 71 411 73 416 C69 422 69 429 75 431 C83 433 89 429 90 422 C89 416 87 410 86 406 C85 387 85 363 86 343 C87 327 88 311 89 295 C91 273 93 249 95 231 C97 227 95 219 91 211 C87 205 81 201 75 203 Z';

const FRONT_SHAPES: Shape[] = [
  { muscle: 'neck', mirror: true, d: 'M92.13 56.25 C92.20 61.38 93.48 65.86 96.13 70.25 A0.90 0.90 0 0 1 97.87 69.75 C97.80 64.62 96.52 60.14 93.87 55.75 A0.90 0.90 0 0 1 92.13 56.25 Z' },
  { muscle: 'traps', mirror: true, d: 'M93.40 64.62 C83.19 62.52 75.83 65.72 70.04 73.80 A2.40 2.40 0 0 1 71.96 78.20 C81.81 79.48 89.17 76.28 94.60 67.38 A1.50 1.50 0 0 1 93.40 64.62 Z' },
  { muscle: 'shoulders', mirror: true, d: 'M64.29 72.80 C57.76 87.46 55.52 101.86 60.85 118.35 A4.20 4.20 0 0 1 69.15 119.65 C79.24 105.54 81.48 91.14 79.71 75.20 A7.80 7.80 0 0 1 64.29 72.80 Z' },
  { muscle: 'chest', mirror: true, d: 'M98 76 C88 75 78 81 74 90 C71 99 76 108 85 112 C92 115 97 111 98 105 Z' },
  { muscle: 'biceps', mirror: true, d: 'M61.51 103.72 C56.00 119.76 55.04 135.12 60.01 151.81 A3.00 3.00 0 0 1 65.99 152.19 C73.00 136.24 73.96 120.88 70.49 104.28 A4.50 4.50 0 0 1 61.51 103.72 Z' },
  { muscle: 'forearms', mirror: true, d: 'M58.22 141.53 C50.51 161.71 48.59 181.23 54.61 202.77 A2.40 2.40 0 0 1 59.39 203.23 C69.49 183.29 71.41 163.77 67.78 142.47 A4.80 4.80 0 0 1 58.22 141.53 Z' },
  { muscle: 'core', mirror: true, d: 'M86 102 C84 122 84 152 86 178 C91 181 96 181 99 178 L99 102 C95 99 90 99 86 102 Z' },
  { muscle: 'core', mirror: true, d: 'M74 110 C70 128 70 154 76 171 C81 176 85 174 85 168 C80 150 80 128 81 112 Z' },
  { muscle: 'adductors', mirror: true, d: 'M84.02 230.37 C82.93 249.85 85.17 267.77 92.21 286.22 A1.80 1.80 0 0 1 95.79 285.78 C98.07 266.15 95.83 248.23 89.98 229.63 A3.00 3.00 0 0 1 84.02 230.37 Z' },
  { muscle: 'quads', mirror: true, d: 'M81.80 225.96 C77.66 259.24 77.34 290.60 82.00 323.97 A3.00 3.00 0 0 1 88.00 324.03 C93.34 290.76 93.66 259.40 90.20 226.04 A4.20 4.20 0 0 1 81.80 225.96 Z' },
  { muscle: 'quads', mirror: true, d: 'M66.91 232.37 C66.56 260.43 68.48 286.67 75.01 314.22 A3.00 3.00 0 0 1 80.99 313.78 C83.44 285.57 81.52 259.33 77.09 231.63 A5.10 5.10 0 0 1 66.91 232.37 Z' },
  { muscle: 'quads', mirror: true, d: 'M84.71 286.18 C82.19 298.60 82.83 310.12 87.90 322.12 A2.10 2.10 0 0 1 92.10 321.88 C95.81 309.40 95.17 297.88 91.29 285.82 A3.30 3.30 0 0 1 84.71 286.18 Z' },
  { muscle: 'calves', mirror: true, d: 'M77.40 333.90 C73.82 357.61 73.18 380.01 77.20 403.95 A1.80 1.80 0 0 1 80.80 404.05 C86.18 380.39 86.82 357.99 84.60 334.10 A3.60 3.60 0 0 1 77.40 333.90 Z' },
];

const BACK_SHAPES: Shape[] = [
  { muscle: 'traps', mirror: false, d: 'M100 61 C91 63 80 71 69 81 C84 86 93 91 100 95 C107 91 116 86 131 81 C120 71 109 63 100 61 Z' },
  { muscle: 'traps', mirror: false, d: 'M100 95 C96 110 95 126 100 141 C105 126 104 110 100 95 Z' },
  { muscle: 'shoulders', mirror: true, d: 'M64.29 72.80 C57.76 87.46 55.52 101.86 60.85 118.35 A4.20 4.20 0 0 1 69.15 119.65 C79.24 105.54 81.48 91.14 79.71 75.20 A7.80 7.80 0 0 1 64.29 72.80 Z' },
  { muscle: 'back', mirror: true, d: 'M77 91 C68 106 66 134 73 158 C77 172 88 180 96 182 C99 166 98 134 94 114 C92 101 85 91 77 91 Z' },
  { muscle: 'back', mirror: true, d: 'M92.60 140.09 C91.18 157.85 91.82 174.49 94.90 192.08 A2.10 2.10 0 0 1 99.10 191.92 C100.82 174.15 100.18 157.51 97.40 139.91 A2.40 2.40 0 0 1 92.60 140.09 Z' },
  { muscle: 'triceps', mirror: true, d: 'M61.51 103.72 C56.00 119.76 55.04 135.12 60.01 151.81 A3.00 3.00 0 0 1 65.99 152.19 C73.00 136.24 73.96 120.88 70.49 104.28 A4.50 4.50 0 0 1 61.51 103.72 Z' },
  { muscle: 'forearms', mirror: true, d: 'M58.22 141.53 C50.51 161.71 48.59 181.23 54.61 202.77 A2.40 2.40 0 0 1 59.39 203.23 C69.49 183.29 71.41 163.77 67.78 142.47 A4.80 4.80 0 0 1 58.22 141.53 Z' },
  { muscle: 'glutes', mirror: true, d: 'M73 212 C68 231 68 249 76 259 C83 268 93 269 99 262 C101 246 100 228 96 218 C87 211 79 211 73 217 Z' },
  { muscle: 'hamstrings', mirror: true, d: 'M72.20 258.11 C68.68 286.77 69.32 313.65 76.00 342.07 A3.00 3.00 0 0 1 82.00 341.93 C87.32 313.23 86.68 286.35 81.80 257.89 A4.80 4.80 0 0 1 72.20 258.11 Z' },
  { muscle: 'hamstrings', mirror: true, d: 'M85.70 264.05 C83.34 288.56 83.66 311.60 87.90 336.03 A2.10 2.10 0 0 1 92.10 335.97 C95.66 311.44 95.34 288.40 92.30 263.95 A3.30 3.30 0 0 1 85.70 264.05 Z' },
  { muscle: 'calves', mirror: true, d: 'M76.80 334.00 C73.00 357.80 73.00 380.20 78.60 404.00 A2.40 2.40 0 0 1 83.40 404.00 C89.00 380.20 89.00 357.80 85.20 334.00 A4.20 4.20 0 0 1 76.80 334.00 Z' },
  { muscle: 'calves', mirror: true, d: 'M85.00 370.00 C82.50 383.60 82.50 396.40 86.20 410.00 A1.80 1.80 0 0 1 89.80 410.00 C93.50 396.40 93.50 383.60 91.00 370.00 A3.00 3.00 0 0 1 85.00 370.00 Z' },
];

/** Seams drawn in the body's own dark tone, where one muscle meets the next. */
const FRONT_SEAMS: string[] = [
  'M100 72 V180',
  'M87 125 H99',
  'M87 143 H99',
  'M87 160 H99',
  'M77 84 C81 91 83 99 83 107',
  'M79 82 C85 79 91 78 97 78',
  'M85 232 V316',
];

const BACK_SEAMS: string[] = [
  'M100 95 V196',
  'M84 258 C88 265 94 267 99 262',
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

/** How strongly a muscle is shaded: nothing for no sets, then proportional to the busiest one. */
const shade = (value: number, max: number): number => {
  if (value <= 0 || max <= 0) return 0;
  return 0.24 + 0.7 * Math.min(1, value / max);
};

function View({
  view, shapes, seams, summary, selected, onSelect, label,
}: {
  view: 'front' | 'back';
  shapes: Shape[];
  seams: string[];
  summary: MuscleFocusSummary;
  selected?: MuscleId | null;
  onSelect?: (muscle: MuscleId | null) => void;
  label: string;
}) {
  const byMuscle = new Map(summary.muscles.map((row) => [row.muscle, row]));
  const max = Math.max(...summary.muscles.map((row) => row.estimated), 0);
  const fillId = `muscle-fill-${view}`;
  const idleId = `muscle-idle-${view}`;
  const sheenId = `muscle-sheen-${view}`;
  const bodyId = `body-fill-${view}`;
  const clipId = `body-clip-${view}`;
  const shadowId = `body-shadow-${view}`;

  return (
    <svg viewBox="0 0 200 440" role="img" aria-label={label} className="w-full h-auto max-h-[380px]">
      <defs>
        <linearGradient id={bodyId} x1="0.15" y1="0" x2="0.75" y2="1">
          <stop offset="0" stopColor="#3f4756" />
          <stop offset="0.45" stopColor="#2c3341" />
          <stop offset="1" stopColor="#191d25" />
        </linearGradient>
        <linearGradient id={fillId} x1="0.25" y1="0" x2="0.65" y2="1">
          <stop offset="0" stopColor="#9df7d4" />
          <stop offset="0.3" stopColor="#4ade9f" />
          <stop offset="0.72" stopColor="#1a9d7e" />
          <stop offset="1" stopColor="#0b5d4e" />
        </linearGradient>
        <linearGradient id={idleId} x1="0.25" y1="0" x2="0.65" y2="1">
          <stop offset="0" stopColor="rgba(255,255,255,0.10)" />
          <stop offset="1" stopColor="rgba(255,255,255,0.02)" />
        </linearGradient>
        <linearGradient id={sheenId} x1="0.3" y1="0" x2="0.5" y2="0.85">
          <stop offset="0" stopColor="rgba(255,255,255,0.55)" />
          <stop offset="0.45" stopColor="rgba(255,255,255,0.10)" />
          <stop offset="1" stopColor="rgba(255,255,255,0)" />
        </linearGradient>
        <filter id={shadowId} x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="0.7" stdDeviation="1.2" floodColor="#000" floodOpacity="0.5" />
        </filter>
        <clipPath id={clipId}>
          <path d={HEAD} />
          <path d={TORSO} />
          <path d={ARM} />
          <path d={LEG} />
          <path d={ARM} transform="translate(200 0) scale(-1 1)" />
          <path d={LEG} transform="translate(200 0) scale(-1 1)" />
        </clipPath>
      </defs>

      <g fill={`url(#${bodyId})`} filter={`url(#${shadowId})`}>
        <path d={HEAD} />
        <path d={TORSO} />
        <path d={ARM} />
        <path d={LEG} />
        <path d={ARM} transform="translate(200 0) scale(-1 1)" />
        <path d={LEG} transform="translate(200 0) scale(-1 1)" />
      </g>
      <g fill="none" stroke="rgba(255,255,255,0.10)" strokeWidth="0.9" strokeLinejoin="round">
        <path d={HEAD} />
        <path d={TORSO} />
        <path d={ARM} />
        <path d={LEG} />
        <path d={ARM} transform="translate(200 0) scale(-1 1)" />
        <path d={LEG} transform="translate(200 0) scale(-1 1)" />
      </g>

      <g clipPath={`url(#${clipId})`}>
        {shapes.map((shape, i) => {
          const row = byMuscle.get(shape.muscle);
          const value = row?.estimated ?? 0;
          const strength = shade(value, max);
          const isSelected = selected === shape.muscle;
          const name = MUSCLE_BY_ID[shape.muscle].label;
          const onClick = onSelect ? () => onSelect(isSelected ? null : shape.muscle) : undefined;
          const parts = (
            <>
              {strength > 0 ? (
                <>
                  <path d={shape.d} fill="#04150f" opacity="0.55" transform="translate(0 1.1)" />
                  <path d={shape.d} fill={`url(#${fillId})`} opacity={strength} />
                  <path d={shape.d} fill={`url(#${sheenId})`} opacity={strength * 0.4} />
                </>
              ) : (
                <path d={shape.d} fill={`url(#${idleId})`} />
              )}
              <path
                d={shape.d}
                fill="none"
                stroke={isSelected ? '#ffffff' : strength > 0 ? 'rgba(4,32,27,0.95)' : 'rgba(255,255,255,0.26)'}
                strokeWidth={isSelected ? 1.8 : strength > 0 ? 1.3 : 1}
                strokeLinejoin="round"
              />
            </>
          );
          return (
            <g
              key={`${shape.muscle}-${i}`}
              onClick={onClick}
              style={{ cursor: onSelect ? 'pointer' : 'default' }}
            >
              <title>{`${name.en} · ${value} ${summary.windowDays === 7 ? '7d' : '30d'}`}</title>
              {shape.mirror ? (
                <>
                  {parts}
                  <g transform="translate(200 0) scale(-1 1)">{parts}</g>
                </>
              ) : parts}
            </g>
          );
        })}
        {seams.map((d, i) => (
          <g key={`seam-${i}`}>
            <path d={d} fill="none" stroke="rgba(5,8,12,0.6)" strokeWidth="1.2" strokeLinecap="round" />
            <path d={d} fill="none" stroke="rgba(5,8,12,0.6)" strokeWidth="1.2" strokeLinecap="round" transform="translate(200 0) scale(-1 1)" />
          </g>
        ))}
      </g>
    </svg>
  );
}

export default function BodyMap({ summary, lang, selected, onSelect, labels, className }: BodyMapProps) {
  const { t } = useLang();
  return (
    <div className={className || ''}>
      <div className="grid grid-cols-2 gap-2 max-w-[440px] mx-auto" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
        <div>
          <View view="front" shapes={FRONT_SHAPES} seams={FRONT_SEAMS} summary={summary} selected={selected} onSelect={onSelect} label={labels.front} />
          <p className="text-[10px] uppercase tracking-wider text-neutral-500 text-center mt-1">{labels.front}</p>
        </div>
        <div>
          <View view="back" shapes={BACK_SHAPES} seams={BACK_SEAMS} summary={summary} selected={selected} onSelect={onSelect} label={labels.back} />
          <p className="text-[10px] uppercase tracking-wider text-neutral-500 text-center mt-1">{labels.back}</p>
        </div>
      </div>
      <ul className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 mt-2 text-[10px] text-neutral-400">
        <li className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: 'linear-gradient(160deg,#4ade9f,#0b5d4e)' }} />
          {t('anatomy.legend.worked')}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-[3px] border border-white/25" style={{ background: 'rgba(255,255,255,0.06)' }} />
          {t('anatomy.legend.idle')}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-[3px] border border-white" style={{ background: 'rgba(74,222,159,0.5)' }} />
          {t('anatomy.legend.selected')}
        </li>
      </ul>
    </div>
  );
}
