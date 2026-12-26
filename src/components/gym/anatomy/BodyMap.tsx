/**
 * The member's body, front and back, shaded by the working sets the map attributed to
 * each muscle.
 *
 * The body itself is a painted anatomical illustration, one greyscale plate per view, drawn
 * on a light panel inside the dark card. Each muscle is coloured, not covered: the plate is
 * drawn a second time through that muscle's own mask, through a filter that reads each
 * pixel's brightness and writes the accent hue back at that brightness. Every striation,
 * tendon line and shadow survives as blue, and nothing is a flat fill. Three depths set how
 * strongly the colour stands against the grey.
 *
 * The masks are segmented out of the plates themselves (scripts/segment-muscles.py): every
 * muscle is seeded and flooded across the artwork with a cost that rises on drawn boundary
 * lines, so each mask's edge is the boundary line painted in the illustration, at plate
 * resolution — not a hand-approximated blob. A mask PNG lives in the plate's exact pixel
 * coordinates and is placed in the SVG with the plate's exact x/y/width/height, and the
 * panel box keeps the viewBox's exact aspect ratio at every screen size, so the colour can
 * never drift off the muscle on mobile or desktop. The traced outline of the same
 * segmentation (muscleShapes.ts) is the hit target and the selection ring.
 *
 * A picked muscle is ringed in white. The ring is a stroke on that outline, masked to its
 * outer half, so it outlines the whole muscle and never draws a line through it. That ring
 * is this app's own affordance, deliberately outside the blue encoding.
 *
 * Shading is proportional to the window's largest muscle, so the picture shows where the work
 * went relative to the rest of the body, not an absolute volume. A muscle with no counted sets
 * stays unpainted, never a zero.
 *
 * Primary versus synergist is read straight from the summary's own counts, never guessed:
 * a muscle with direct sets is a primary target and takes the strong blue with a clean solid
 * edge; a muscle credited only as assisting other exercises is a synergist — it works
 * automatically with the angles and needs no dedicated exercise — so it takes a pale,
 * desaturated wash with a dashed edge and is never presented as a target of its own. A muscle
 * with both is shown as the primary it is, with its assisting work named in the tooltip and
 * the detail panel rather than double-painted.
 *
 * Nothing here claims activation. The only input is `MuscleFocusSummary`, which counts
 * completed sets attributed through the reviewed catalogue.
 */
import { useEffect, useId, useState } from 'react';
import frontPlate from '../../../assets/anatomy/front.png';
import backPlate from '../../../assets/anatomy/back.png';
import frontMask from '../../../assets/anatomy/front-mask.png';
import backMask from '../../../assets/anatomy/back-mask.png';
import { MUSCLE_SHAPES } from './muscleShapes';
import { MUSCLE_MASKS } from './muscleMasks';
import { MUSCLE_BY_ID } from '../../../lib/exerciseCatalog/taxonomy';
import type { MuscleId } from '../../../lib/exerciseCatalog/taxonomy';
import type { MuscleFocusSummary } from '../../../lib/exerciseCatalog/aggregate';
import { useLang } from '../../../lib/lang';

/** One mask per muscle per view, segmented from the plate (see header). */
const muscleMask = (view: 'front' | 'back', muscle: MuscleId): string | undefined =>
  MUSCLE_MASKS[view][muscle];

/** Both plates are drawn in the same box, so the two views sit at the same scale. */
const VIEWBOX = '0 0 535 1000';
const FRONT_PLATE = { src: frontPlate, mask: frontMask, x: 0, y: 2.5, w: 535, h: 995 };
const BACK_PLATE = { src: backPlate, mask: backMask, x: 7, y: 3.5, w: 521, h: 993 };

export interface BodyMapProps {
  summary: MuscleFocusSummary;
  lang: 'en' | 'ar';
  selected?: MuscleId | null;
  onSelect?: (muscle: MuscleId | null) => void;
  /** Labels for the two views, already translated. */
  labels: { front: string; back: string };
  /**
   * The map's own three-chip legend (worked / not worked / selected). The progress tab turns
   * it off because it prints one legend of its own: the colour scale, which is what the
   * member needs to read a graded tint. Defaults on for every other caller.
   */
  legend?: boolean;
  /**
   * Let the two figures fill the card they are in instead of sitting in a 440px column. The
   * art and its paths are untouched: only the box it is drawn in grows, so the drawing is
   * bigger and the empty margin on both sides is gone.
   */
  wide?: boolean;
  className?: string;
}

/** Three depths of the one accent hue, by how the muscle ranks against the busiest one. */
const depth = (value: number, max: number): 0 | 1 | 2 | 3 => {
  if (value <= 0 || max <= 0) return 0;
  const share = value / max;
  if (share >= 0.85) return 3;
  if (share >= 0.55) return 2;
  return 1;
};

const DEPTH_OPACITY = [0, 0.55, 0.78, 1];
/** Synergists stay a wash at every depth: visible, never competing with a primary. */
const ASSIST_OPACITY = [0, 0.45, 0.6, 0.75];

function View({
  view, plate, summary, selected, onSelect, label, wide,
}: {
  view: 'front' | 'back';
  plate: { src: string; mask: string; x: number; y: number; w: number; h: number };
  summary: MuscleFocusSummary;
  selected?: MuscleId | null;
  onSelect?: (muscle: MuscleId | null) => void;
  label: string;
  wide?: boolean;
}) {
  const { t, lang } = useLang();
  const byMuscle = new Map(summary.muscles.map((row) => [row.muscle, row]));
  const maxDirect = Math.max(...summary.muscles.map((row) => row.direct), 0);
  const maxAssisted = Math.max(...summary.muscles.map((row) => row.assisted), 0);
  // Unique per instance: several maps can share a page, and duplicate SVG
  // mask/filter ids would make every later map reuse the first map's tint.
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const bodyId = `body-${uid}-${view}`;
  const tintId = `tint-${uid}-${view}`;
  const assistTintId = `assist-tint-${uid}-${view}`;
  const colouriseId = `colourise-${uid}-${view}`;
  const assistColouriseId = `assist-colourise-${uid}-${view}`;
  const ringId = `ring-${uid}-${view}`;
  const shapes = MUSCLE_SHAPES[view];
  const muscles = (Object.keys(shapes) as MuscleId[]).map((muscle) => {
    const row = byMuscle.get(muscle);
    const direct = row?.direct ?? 0;
    const assisted = row?.assisted ?? 0;
    const role = direct > 0 ? 'primary' : assisted > 0 ? 'synergist' : 'idle';
    return {
      muscle,
      value: row?.estimated ?? 0,
      direct,
      assisted,
      role,
      level: role === 'primary' ? depth(direct, maxDirect) : depth(assisted, maxAssisted),
    };
  });
  const selectedEntry = selected ? muscles.find((entry) => entry.muscle === selected) : undefined;
  const maxHeight = wide ? 600 : 380;

  return (
    <div
      className="relative overflow-hidden rounded-xl mx-auto"
      style={{
        background: 'linear-gradient(180deg,#ffffff,#f2f3f5)',
        // The panel keeps the viewBox's exact aspect ratio and the height cap
        // shrinks the width with it, so neither the plate nor its muscle masks
        // are ever letterboxed or stretched against each other.
        aspectRatio: '535 / 1000',
        width: `min(100%, ${(maxHeight * 535) / 1000}px)`,
      }}
    >
      {/* Base plate as a plain <img> at the plate's exact viewBox geometry:
          the body stays visible even if the SVG mask/filter tint layer fails
          to paint in a given browser, and it aligns pixel-for-pixel with the
          tint layer above it. */}
      <img
        src={plate.src}
        alt=""
        aria-hidden="true"
        draggable={false}
        className="pointer-events-none absolute select-none"
        style={{
          left: `${(plate.x / 535) * 100}%`,
          top: `${(plate.y / 1000) * 100}%`,
          width: `${(plate.w / 535) * 100}%`,
          height: `${(plate.h / 1000) * 100}%`,
        }}
        onError={(e) => {
          const img = e.currentTarget;
          if (!img.dataset.retried) {
            img.dataset.retried = '1';
            img.src = `${plate.src}${plate.src.includes('?') ? '&' : '?'}retry=1`;
          }
        }}
      />
      <svg
        viewBox={VIEWBOX}
        preserveAspectRatio="none"
        role="img"
        aria-label={label}
        className="absolute inset-0 block h-full w-full"
      >
        <defs>
          {/* Brightness in, the accent hue out: the muscle keeps its painted light and shade. */}
          <filter id={colouriseId} colorInterpolationFilters="sRGB">
            <feColorMatrix type="saturate" values="0" />
            <feComponentTransfer>
              <feFuncR type="linear" slope="0.38" intercept="0.16" />
              <feFuncG type="linear" slope="0.33" intercept="0.41" />
              <feFuncB type="linear" slope="0.24" intercept="0.65" />
            </feComponentTransfer>
          </filter>
          {/* The synergist wash: same brightness trick, pale and desaturated, so an
              assisting muscle reads as background work, never as a target. */}
          <filter id={assistColouriseId} colorInterpolationFilters="sRGB">
            <feColorMatrix type="saturate" values="0" />
            <feComponentTransfer>
              <feFuncR type="linear" slope="0.30" intercept="0.52" />
              <feFuncG type="linear" slope="0.30" intercept="0.60" />
              <feFuncB type="linear" slope="0.28" intercept="0.72" />
            </feComponentTransfer>
          </filter>
          {/* Colour may only land on the body itself, never on the white plate. */}
          <mask id={bodyId} maskUnits="userSpaceOnUse" x="0" y="0" width="535" height="1000">
            <image href={plate.mask} x={plate.x} y={plate.y} width={plate.w} height={plate.h} preserveAspectRatio="none" />
          </mask>
          {/* Which muscles take colour, and how strongly. Each muscle's mask is
              the segmented artwork itself, placed at the plate's exact geometry. */}
          <mask id={tintId} maskUnits="userSpaceOnUse" x="0" y="0" width="535" height="1000">
            <g mask={`url(#${bodyId})`}>
              {muscles
                .filter((entry) => entry.role === 'primary' && entry.level > 0 && muscleMask(view, entry.muscle))
                .map((entry) => (
                  <image
                    key={entry.muscle}
                    href={muscleMask(view, entry.muscle)}
                    x={plate.x}
                    y={plate.y}
                    width={plate.w}
                    height={plate.h}
                    preserveAspectRatio="none"
                    opacity={DEPTH_OPACITY[entry.level]}
                  />
                ))}
            </g>
          </mask>
          <mask id={assistTintId} maskUnits="userSpaceOnUse" x="0" y="0" width="535" height="1000">
            <g mask={`url(#${bodyId})`}>
              {muscles
                .filter((entry) => entry.role === 'synergist' && entry.level > 0 && muscleMask(view, entry.muscle))
                .map((entry) => (
                  <image
                    key={entry.muscle}
                    href={muscleMask(view, entry.muscle)}
                    x={plate.x}
                    y={plate.y}
                    width={plate.w}
                    height={plate.h}
                    preserveAspectRatio="none"
                    opacity={ASSIST_OPACITY[entry.level]}
                  />
                ))}
            </g>
          </mask>
          {selectedEntry && shapes[selectedEntry.muscle] && (
            <mask id={ringId} maskUnits="userSpaceOnUse" x="0" y="0" width="535" height="1000">
              <rect x="0" y="0" width="535" height="1000" fill="#ffffff" />
              <path d={shapes[selectedEntry.muscle]} fill="#000000" fillRule="evenodd" />
            </mask>
          )}
        </defs>

        {/* One ring around the whole muscle. */}
        {selectedEntry && shapes[selectedEntry.muscle] && (
          <g mask={`url(#${bodyId})`} pointerEvents="none">
            <path
              d={shapes[selectedEntry.muscle]}
              fill="none"
              stroke="#ffffff"
              strokeWidth="4.4"
              strokeLinejoin="round"
              strokeLinecap="round"
              mask={`url(#${ringId})`}
              opacity="0.92"
            />
          </g>
        )}
        <g mask={`url(#${assistTintId})`}>
          <image
            href={plate.src}
            x={plate.x}
            y={plate.y}
            width={plate.w}
            height={plate.h}
            filter={`url(#${assistColouriseId})`}
            preserveAspectRatio="none"
          />
        </g>
        <g mask={`url(#${tintId})`}>
          <image
            href={plate.src}
            x={plate.x}
            y={plate.y}
            width={plate.w}
            height={plate.h}
            filter={`url(#${colouriseId})`}
            preserveAspectRatio="none"
          />
        </g>
        {/* Clean delineation on the muscle's own boundary: solid for a primary target,
            dashed for a synergist, so the two roles read at a glance. */}
        <g mask={`url(#${bodyId})`} pointerEvents="none">
          {muscles.filter((entry) => entry.role !== 'idle').map((entry) => (
            <path
              key={entry.muscle}
              d={shapes[entry.muscle]}
              fill="none"
              stroke={entry.role === 'primary' ? 'rgba(31,84,140,0.55)' : 'rgba(90,130,165,0.5)'}
              strokeWidth="1.6"
              strokeLinejoin="round"
              strokeDasharray={entry.role === 'synergist' ? '5 4' : undefined}
            />
          ))}
        </g>

        <g mask={`url(#${bodyId})`}>
          {muscles.map((entry) => {
            const isSelected = selected === entry.muscle;
            const name = MUSCLE_BY_ID[entry.muscle].label;
            const onClick = onSelect ? () => onSelect(isSelected ? null : entry.muscle) : undefined;
            return (
              <path
                key={entry.muscle}
                d={shapes[entry.muscle]}
                fill="transparent"
                pointerEvents="all"
                onClick={onClick}
                style={{ cursor: onSelect ? 'pointer' : 'default' }}
              >
                <title>{`${name[lang]} · ${t(entry.role === 'synergist' ? 'anatomy.role.synergist' : 'anatomy.role.primary')} · ${entry.direct} ${t('anatomy.direct')}${entry.assisted > 0 ? ` · ${t('anatomy.assistsAt')} ${entry.assisted}` : ''} · ${summary.windowDays === 7 ? t('gym.days7') : t('gym.days30')}`}</title>
              </path>
            );
          })}
        </g>
      </svg>
    </div>
  );
}

export default function BodyMap({ summary, lang, selected, onSelect, labels, legend = true, wide, className }: BodyMapProps) {
  const { t } = useLang();
  /**
   * The tint is painted through masks that reference the plate PNGs. If the first render
   * happens before those images decode, the mask is empty and the body comes out grey, and
   * it stays grey until something re-renders the map: the member would see an uncoloured
   * body on a cold load and only get the colour after touching the period switch.
   *
   * So the images are decoded once, up front, and the tint waits for them. The state change
   * is what makes the first painted frame the tinted one.
   */
  const [platesReady, setPlatesReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const sources = [
      FRONT_PLATE.src, FRONT_PLATE.mask, BACK_PLATE.src, BACK_PLATE.mask,
      ...Object.values(MUSCLE_MASKS),
    ];
    Promise.all(sources.map((source) => new Promise<void>((resolve) => {
      const image = new Image();
      image.onload = () => resolve();
      image.onerror = () => resolve();
      image.src = source;
    }))).then(() => {
      if (!cancelled) setPlatesReady(true);
    });
    return () => { cancelled = true; };
  }, []);
  return (
    <div className={className || ''}>
      <div
        className={`grid grid-cols-2 gap-2 ${wide ? 'max-w-none' : 'max-w-[440px]'} mx-auto`}
        dir={lang === 'ar' ? 'rtl' : 'ltr'}
      >
        <div>
          <View view="front" plate={FRONT_PLATE} summary={summary} selected={selected} onSelect={onSelect} label={labels.front} wide={wide} key={`front-${platesReady ? 'ready' : 'loading'}`} />
          <p className="text-[10px] uppercase tracking-wider text-neutral-500 text-center mt-1">{labels.front}</p>
        </div>
        <div>
          <View view="back" plate={BACK_PLATE} summary={summary} selected={selected} onSelect={onSelect} label={labels.back} wide={wide} key={`back-${platesReady ? 'ready' : 'loading'}`} />
          <p className="text-[10px] uppercase tracking-wider text-neutral-500 text-center mt-1">{labels.back}</p>
        </div>
      </div>
      {legend && (
      <ul className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 mt-2 text-[10px] text-neutral-400">
        <li className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-[3px] border border-[#1f548c]/60" style={{ background: 'linear-gradient(160deg,#8fbde4,#2f6aa8)' }} />
          {t('anatomy.legend.primary')}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-[3px] border border-dashed border-[#5a82a5]/70" style={{ background: 'linear-gradient(160deg,#d7e5f2,#a9c4de)' }} />
          {t('anatomy.legend.synergist')}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-[3px] border border-neutral-500" style={{ background: '#f7f8f9' }} />
          {t('anatomy.legend.idle')}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-[3px] border border-white" style={{ background: 'rgba(255,255,255,0.18)' }} />
          {t('anatomy.legend.selected')}
        </li>
      </ul>
      )}
    </div>
  );
}
