/**
 * The member's body, front and back, shaded by the working sets the map attributed to
 * each muscle.
 *
 * The figure is drawn, not traced from anyone's anatomy plate. The body is one silhouette
 * path per part (head, neck, torso, arm, leg) at ordinary human proportion, about seven and
 * a half heads tall, with a hand at the end of each arm and a foot under each leg. Each
 * muscle is then its own shape sitting on that body, tapering at its tendons, with a shadow,
 * a fill and a sheen so it reads as rounded rather than flat. Where two muscles meet there is
 * a dark seam, which is what makes the contours visible. Every shape is clipped to the
 * silhouette, so a muscle can never spill outside the body.
 *
 * A muscle made of more than one shape (the chest, the abs, the quads, the lats, the
 * hamstrings, the calves, the glutes) draws a single group outline when it is picked, so the
 * selection reads as one muscle rather than several rings.
 *
 * Shapes are grouped by the same muscle ids the catalogue uses. Shading is proportional to
 * the window's largest muscle, so the picture shows where the work went relative to the rest
 * of the body, not an absolute volume. A muscle with no counted sets is drawn as a faint
 * contour, never as a zero.
 *
 * Nothing here claims activation. The only input is `MuscleFocusSummary`, which counts
 * completed sets attributed through the reviewed catalogue.
 */
import { MUSCLE_BY_ID } from '../../../lib/exerciseCatalog/taxonomy';
import type { MuscleId } from '../../../lib/exerciseCatalog/taxonomy';
import type { MuscleFocusSummary } from '../../../lib/exerciseCatalog/aggregate';
import { useLang } from '../../../lib/lang';

type Shape = { muscle: MuscleId; mirror: boolean; d: string };
type Outline = { mirror: boolean; d: string };

/** One silhouette path per part; the arm and the leg are drawn once and mirrored. */
const HEAD = 'M100 8 C87 8 79 19 79 37 C79 55 87 65 100 65 C113 65 121 55 121 37 C121 19 113 8 100 8 Z';
const NECK = 'M92 56 C91 66 89 77 86 90 L114 90 C111 77 109 66 108 56 Z';
const TORSO = 'M100 80 C93 80 85 83 79 88 C71 93 65 100 63 110 C62 120 64 130 67 137 C70 145 71 154 72 163 C74 176 76 188 78 198 C74 210 72 224 73 238 C78 252 90 262 100 266 C110 262 122 252 127 238 C128 224 126 210 122 198 C124 188 126 176 128 163 C129 154 130 145 133 137 C136 130 138 120 136 110 C135 100 129 93 122 88 C115 83 107 80 100 80 Z';
const ARM = 'M78 86 C68 90 62 100 60 114 C59 130 58 146 59 160 C56 176 54 194 54 210 C54 218 55 224 57 228 C53 236 53 246 58 250 C64 253 69 249 69 242 C69 234 67 230 67 226 C69 210 71 192 71 174 C73 158 75 144 74 128 C75 114 78 100 81 92 C82 88 81 84 78 86 Z';
const LEG = 'M74 232 C66 250 64 274 65 296 C65 316 67 330 69 342 C67 360 67 386 69 404 C70 412 71 418 73 422 C68 428 70 435 77 436 C86 438 93 433 93 427 C89 422 87 418 86 414 C85 396 85 374 86 356 C87 342 88 330 89 316 C91 296 93 272 95 250 C97 244 95 236 91 230 C87 226 80 228 74 232 Z';

const FRONT_SHAPES: Shape[] = [
  { muscle: 'neck', mirror: true, d: 'M93.11 60.15 C93.14 68.53 94.42 76.21 97.11 84.15 A0.90 0.90 0 0 1 98.89 83.85 C98.86 75.47 97.58 67.79 94.89 59.85 A0.90 0.90 0 0 1 93.11 60.15 Z' },
  { muscle: 'traps', mirror: true, d: 'M93.05 68.84 C81.77 70.32 74.73 76.08 70.48 86.14 A2.40 2.40 0 0 1 73.52 89.86 C84.23 87.68 91.27 81.92 94.95 71.16 A1.50 1.50 0 0 1 93.05 68.84 Z' },
  { muscle: 'shoulders', mirror: true, d: 'M64.28 86.90 C58.08 100.58 56.16 114.02 61.84 129.41 A4.20 4.20 0 0 1 70.16 130.59 C79.92 117.42 81.84 103.98 79.72 89.10 A7.80 7.80 0 0 1 64.28 86.90 Z' },
  { muscle: 'chest', mirror: true, d: 'M98 86 C88 85 78 91 74 100 C71 109 76 118 85 122 C92 125 97 121 98 115 Z' },
  { muscle: 'biceps', mirror: true, d: 'M62.52 121.61 C56.67 136.86 55.39 151.58 60.01 167.74 A3.00 3.00 0 0 1 65.99 168.26 C73.33 153.14 74.61 138.42 71.48 122.39 A4.50 4.50 0 0 1 62.52 121.61 Z' },
  { muscle: 'forearms', mirror: true, d: 'M58.22 165.52 C50.51 185.36 48.59 204.56 54.61 225.76 A2.40 2.40 0 0 1 59.39 226.24 C69.49 206.64 71.41 187.44 67.78 166.48 A4.80 4.80 0 0 1 58.22 165.52 Z' },
  { muscle: 'core', mirror: true, d: 'M86 112 C84 132 84 166 86 192 C91 195 96 195 99 192 L99 112 C95 109 90 109 86 112 Z' },
  { muscle: 'core', mirror: true, d: 'M74 120 C70 138 70 166 76 184 C81 189 85 187 85 181 C80 162 80 138 81 122 Z' },
  { muscle: 'adductors', mirror: true, d: 'M84.02 244.39 C82.93 263.20 85.17 280.48 92.21 298.23 A1.80 1.80 0 0 1 95.79 297.77 C98.07 278.80 95.83 261.52 89.98 243.61 A3.00 3.00 0 0 1 84.02 244.39 Z' },
  { muscle: 'quads', mirror: true, d: 'M81.80 239.95 C77.66 267.78 77.34 294.02 82.00 321.96 A3.00 3.00 0 0 1 88.00 322.04 C93.34 294.22 93.66 267.98 90.20 240.05 A4.20 4.20 0 0 1 81.80 239.95 Z' },
  { muscle: 'quads', mirror: true, d: 'M66.92 246.44 C66.57 270.44 68.49 292.84 75.01 316.26 A3.00 3.00 0 0 1 80.99 315.74 C83.43 291.56 81.51 269.16 77.08 245.56 A5.10 5.10 0 0 1 66.92 246.44 Z' },
  { muscle: 'quads', mirror: true, d: 'M84.71 298.24 C82.20 307.98 82.84 316.94 87.91 326.15 A2.10 2.10 0 0 1 92.09 325.85 C95.80 316.02 95.16 307.06 91.29 297.76 A3.30 3.30 0 0 1 84.71 298.24 Z' },
  { muscle: 'calves', mirror: true, d: 'M77.40 333.90 C73.82 358.30 73.18 381.34 77.20 405.95 A1.80 1.80 0 0 1 80.80 406.05 C86.18 381.70 86.82 358.66 84.60 334.10 A3.60 3.60 0 0 1 77.40 333.90 Z' },
];

const BACK_SHAPES: Shape[] = [
  { muscle: 'traps', mirror: false, d: 'M100 78 C91 80 80 88 69 98 C84 103 93 108 100 112 C107 108 116 103 131 98 C120 88 109 80 100 78 Z' },
  { muscle: 'traps', mirror: false, d: 'M100 112 C96 127 95 143 100 158 C105 143 104 127 100 112 Z' },
  { muscle: 'shoulders', mirror: true, d: 'M64.28 86.90 C58.08 100.58 56.16 114.02 61.84 129.41 A4.20 4.20 0 0 1 70.16 130.59 C79.92 117.42 81.84 103.98 79.72 89.10 A7.80 7.80 0 0 1 64.28 86.90 Z' },
  { muscle: 'back', mirror: true, d: 'M77 98 C68 113 66 141 73 165 C77 179 88 187 96 189 C99 173 98 141 94 121 C92 108 85 98 77 98 Z' },
  { muscle: 'back', mirror: true, d: 'M92.60 148.09 C91.18 165.85 91.82 182.49 94.90 200.08 A2.10 2.10 0 0 1 99.10 199.92 C100.82 182.15 100.18 165.51 97.40 147.91 A2.40 2.40 0 0 1 92.60 148.09 Z' },
  { muscle: 'triceps', mirror: true, d: 'M62.52 121.61 C56.67 136.86 55.39 151.58 60.01 167.74 A3.00 3.00 0 0 1 65.99 168.26 C73.33 153.14 74.61 138.42 71.48 122.39 A4.50 4.50 0 0 1 62.52 121.61 Z' },
  { muscle: 'forearms', mirror: true, d: 'M58.22 165.52 C50.51 185.36 48.59 204.56 54.61 225.76 A2.40 2.40 0 0 1 59.39 226.24 C69.49 206.64 71.41 187.44 67.78 166.48 A4.80 4.80 0 0 1 58.22 165.52 Z' },
  { muscle: 'glutes', mirror: true, d: 'M73 230 C68 244 68 262 76 272 C83 281 93 282 99 275 C101 259 100 241 96 231 C87 224 79 224 73 230 Z' },
  { muscle: 'hamstrings', mirror: true, d: 'M72.20 268.15 C68.68 289.37 69.32 309.21 76.00 330.10 A3.00 3.00 0 0 1 82.00 329.90 C87.32 308.63 86.68 288.79 81.80 267.85 A4.80 4.80 0 0 1 72.20 268.15 Z' },
  { muscle: 'hamstrings', mirror: true, d: 'M85.70 274.06 C83.34 291.80 83.66 308.44 87.90 326.04 A2.10 2.10 0 0 1 92.10 325.96 C95.66 308.20 95.34 291.56 92.30 273.94 A3.30 3.30 0 0 1 85.70 274.06 Z' },
  { muscle: 'calves', mirror: true, d: 'M76.80 336.00 C73.00 359.80 73.00 382.20 78.60 406.00 A2.40 2.40 0 0 1 83.40 406.00 C89.00 382.20 89.00 359.80 85.20 336.00 A4.20 4.20 0 0 1 76.80 336.00 Z' },
  { muscle: 'calves', mirror: true, d: 'M85.00 376.00 C82.50 388.24 82.50 399.76 86.20 412.00 A1.80 1.80 0 0 1 89.80 412.00 C93.50 399.76 93.50 388.24 91.00 376.00 A3.00 3.00 0 0 1 85.00 376.00 Z' },
];

/** Seams drawn in the body's own dark tone, where one muscle meets the next. */
const FRONT_SEAMS: string[] = [
  'M100 84 V194',
  'M86 132 H99',
  'M86 152 H99',
  'M86 172 H99',
  'M79 92 C85 89 91 88 97 88',
  'M85 240 V322',
];

const BACK_SEAMS: string[] = [
  'M100 112 V206',
  'M84 270 C88 277 94 279 99 275',
];

/** One outline per muscle group, drawn instead of per-shape rings when that muscle is picked. */
const FRONT_OUTLINES: Partial<Record<MuscleId, Outline>> = {
  chest: { mirror: false, d: 'M73 96 C71 110 78 122 90 125 L110 125 C122 122 129 110 127 96 C124 86 113 82 100 82 C87 82 76 86 73 96 Z' },
  core: { mirror: false, d: 'M74 122 C71 140 71 168 77 186 C84 192 92 192 99 188 L101 188 C108 192 116 192 123 186 C129 168 129 140 126 122 C124 113 118 109 110 109 L90 109 C82 109 76 113 74 122 Z' },
  quads: { mirror: true, d: 'M72 240 C68 258 68 288 72 310 C74 320 80 328 86 330 C91 331 94 327 95 320 C96 296 96 264 93 246 C91 236 84 232 78 233 C75 234 73 236 72 240 Z' },
  shoulders: { mirror: true, d: 'M72 86 C64 92 60 104 60 118 C60 130 64 138 71 141 C75 132 77 116 76 104 C76 94 75 89 72 86 Z' },
  calves: { mirror: true, d: 'M77 334 C72 350 71 380 76 404 C79 414 87 415 90 406 C92 390 91 358 87 340 C85 333 80 331 77 334 Z' },
  adductors: { mirror: true, d: 'M86 240 C83 252 83 282 87 296 C90 302 94 301 95 295 C96 276 96 254 93 243 C92 239 88 238 86 240 Z' },
};

const BACK_OUTLINES: Partial<Record<MuscleId, Outline>> = {
  back: { mirror: true, d: 'M77 96 C68 112 66 140 73 166 C77 180 88 188 96 190 C99 174 98 140 94 120 C92 106 85 96 77 96 Z' },
  shoulders: { mirror: true, d: 'M72 86 C64 92 60 104 60 118 C60 130 64 138 71 141 C75 132 77 116 76 104 C76 94 75 89 72 86 Z' },
  glutes: { mirror: true, d: 'M72 228 C67 243 67 262 76 273 C83 282 93 283 99 276 C102 258 101 239 96 229 C87 221 78 221 72 228 Z' },
  hamstrings: { mirror: true, d: 'M74 264 C70 282 70 314 75 332 C78 340 86 342 90 336 C93 322 94 290 91 272 C88 262 79 259 74 264 Z' },
  calves: { mirror: true, d: 'M77 336 C72 352 71 382 76 406 C79 416 87 417 90 408 C92 392 91 360 87 342 C85 335 80 333 77 336 Z' },
};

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
  view, shapes, seams, outlines, summary, selected, onSelect, label,
}: {
  view: 'front' | 'back';
  shapes: Shape[];
  seams: string[];
  outlines: Partial<Record<MuscleId, Outline>>;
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
  // A picked muscle draws its group outline once, below, instead of a ring on every shape.
  const selectedOutline = selected ? outlines[selected] : undefined;
  const silhouette = (
    <>
      <path d={NECK} />
      <path d={HEAD} />
      <path d={TORSO} />
      <path d={ARM} />
      <path d={LEG} />
      <path d={ARM} transform="translate(200 0) scale(-1 1)" />
      <path d={LEG} transform="translate(200 0) scale(-1 1)" />
    </>
  );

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
        <clipPath id={clipId}>{silhouette}</clipPath>
      </defs>

      <g fill={`url(#${bodyId})`} filter={`url(#${shadowId})`}>{silhouette}</g>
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
                  <path d={shape.d} fill="#04150f" opacity="0.55" transform="translate(0 0.7)" />
                  <path d={shape.d} fill={`url(#${fillId})`} opacity={strength} />
                  <path d={shape.d} fill={`url(#${sheenId})`} opacity={strength * 0.4} />
                  <path d={shape.d} fill="none" stroke="rgba(10,26,22,0.85)" strokeWidth="1.3" strokeLinejoin="round" />
                </>
              ) : (
                <>
                  <path d={shape.d} fill={`url(#${idleId})`} />
                  <path
                    d={shape.d}
                    fill="none"
                    stroke={isSelected && !selectedOutline ? '#ffffff' : 'rgba(255,255,255,0.26)'}
                    strokeWidth={isSelected && !selectedOutline ? 1.6 : 1}
                    strokeLinejoin="round"
                  />
                </>
              )}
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
        {selectedOutline && (
          <>
            <path
              d={selectedOutline.d}
              fill="none"
              stroke="#ffffff"
              strokeWidth="1.8"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {selectedOutline.mirror && (
              <path
                d={selectedOutline.d}
                fill="none"
                stroke="#ffffff"
                strokeWidth="1.8"
                strokeLinejoin="round"
                strokeLinecap="round"
                transform="translate(200 0) scale(-1 1)"
              />
            )}
          </>
        )}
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
          <View view="front" shapes={FRONT_SHAPES} seams={FRONT_SEAMS} outlines={FRONT_OUTLINES} summary={summary} selected={selected} onSelect={onSelect} label={labels.front} />
          <p className="text-[10px] uppercase tracking-wider text-neutral-500 text-center mt-1">{labels.front}</p>
        </div>
        <div>
          <View view="back" shapes={BACK_SHAPES} seams={BACK_SEAMS} outlines={BACK_OUTLINES} summary={summary} selected={selected} onSelect={onSelect} label={labels.back} />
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
