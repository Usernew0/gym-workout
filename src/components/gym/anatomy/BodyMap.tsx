/**
 * The member's body, front and back, shaded by the working sets the map attributed to
 * each muscle.
 *
 * The figure is drawn, not traced from anyone's anatomy plate. The body is one silhouette
 * path per part (head, neck, torso, arm, leg) at ordinary human proportion, about seven and
 * a half heads tall, standing in a relaxed A-pose with a closed hand at each hip and a foot
 * turned slightly out under each leg. Each muscle is its own shape sitting on that body,
 * tapering at its tendons, drawn as a grey anatomical plate: a soft per-muscle gradient, fine
 * fibre striations running along the muscle, and a thin dark contour. Worked muscles take one
 * translucent blue, laid over the grey with a multiply blend at one of three depths, so the
 * shading and the fibres stay visible underneath it. Every shape is clipped to the silhouette,
 * so a muscle can never spill outside the body.
 *
 * A muscle made of more than one shape (the chest, the abs, the quads, the lats, the
 * hamstrings, the calves, the glutes) draws a single group outline when it is picked, so the
 * selection reads as one muscle rather than several rings. That selection is this app's own
 * affordance and is drawn in white, deliberately outside the blue data encoding.
 *
 * Shapes are grouped by the same muscle ids the catalogue uses. Shading is proportional to
 * the window's largest muscle, so the picture shows where the work went relative to the rest
 * of the body, not an absolute volume. A muscle with no counted sets stays grey, never a zero.
 *
 * Nothing here claims activation. The only input is `MuscleFocusSummary`, which counts
 * completed sets attributed through the reviewed catalogue.
 */
import { MUSCLE_BY_ID } from '../../../lib/exerciseCatalog/taxonomy';
import type { MuscleId } from '../../../lib/exerciseCatalog/taxonomy';
import type { MuscleFocusSummary } from '../../../lib/exerciseCatalog/aggregate';
import { useLang } from '../../../lib/lang';

type Shape = { muscle: MuscleId; mirror: boolean; d: string; fib: string; xf: string };
type Outline = { mirror: boolean; d: string; xf: string };

/** One silhouette path per part; the arm and the leg are drawn once and mirrored. */
const HEAD = 'M100 8 C87 8 79 19 79 37 C79 55 87 65 100 65 C113 65 121 55 121 37 C121 19 113 8 100 8 Z';
const NECK = 'M92 56 C91 66 89 77 86 90 L114 90 C111 77 109 66 108 56 Z';
const TORSO = 'M100 78 C92 78 84 81 78 86 C70 90 62 98 60 110 C58 122 61 132 65 140 C70 150 72 160 74 170 C75 180 77 190 77 200 C75 210 74 224 75 238 C80 252 90 262 100 266 C110 262 120 252 125 238 C126 224 125 210 123 200 C123 190 125 180 126 170 C128 160 130 150 135 140 C139 132 142 122 140 110 C138 98 130 90 122 86 C116 81 108 78 100 78 Z';
const ARM = 'M76 82 C64 86 58 96 55 108 C52 124 51 140 49 154 C47 168 46 178 44 192 C42 204 40 216 40 228 C40 234 40 238 41 241 C36 247 35 256 40 261 C46 265 52 261 52 254 C52 248 50 244 50 240 C53 226 55 212 57 196 C59 180 61 166 63 152 C65 140 66 128 67 118 C68 108 70 98 75 90 C78 86 78 81 76 82 Z';
const LEG = 'M74 232 C66 250 64 274 65 296 C65 316 67 330 69 342 C67 360 67 386 69 404 C70 412 71 418 73 422 C68 428 70 435 77 437 C86 439 94 434 94 427 C92 421 89 417 87 413 C86 396 85 374 86 356 C87 342 88 330 89 316 C91 296 93 272 95 250 C97 244 95 236 91 230 C87 226 80 228 74 232 Z';

const FRONT_SHAPES: Shape[] = [
  { muscle: 'neck', mirror: true, d: 'M92.05 58.14 C92.08 67.85 93.36 76.81 96.11 86.13 A0.90 0.90 0 0 1 97.89 85.87 C97.92 76.15 96.64 67.19 93.95 57.86 A0.96 0.96 0 0 1 92.05 58.14 Z', fib: 'M94.10 63.56 Q95.55 71.92 96.75 80.32 M93.50 63.64 Q94.45 72.08 95.65 80.48', xf: 'translate(48.05 48.96) scale(1.0) translate(-48.05 -48.96)' },
  { muscle: 'traps', mirror: true, d: 'M93.05 68.84 C81.77 70.32 74.73 76.08 70.48 86.14 A2.40 2.40 0 0 1 73.52 89.86 C84.23 87.68 91.27 81.92 94.95 71.16 A1.50 1.50 0 0 1 93.05 68.84 Z', fib: 'M90.19 74.32 Q83.70 79.85 77.48 85.72 M89.60 73.60 Q82.62 78.54 76.40 84.40 M89.01 72.88 Q81.54 77.22 75.32 83.08', xf: 'translate(46.52 47.48) scale(1.0) translate(-46.52 -47.48)' },
  { muscle: 'shoulders', mirror: true, d: 'M65.87 79.55 C58.14 84.34 55.58 90.74 60.10 100.44 A4.20 4.20 0 0 1 67.90 103.56 C77.86 99.66 80.42 93.26 78.13 84.45 A6.60 6.60 0 0 1 65.87 79.55 Z', fib: 'M73.53 87.25 Q73.96 94.38 71.28 100.27 M71.44 86.42 Q70.17 92.87 67.49 98.76 M69.36 85.58 Q66.38 91.35 63.71 97.24 M67.27 84.75 Q62.60 89.84 59.92 95.73', xf: 'translate(51.78 50.22) scale(1.0) translate(-51.78 -50.22)' },
  { muscle: 'shoulders', mirror: true, d: 'M62.56 86.57 C56.03 97.96 53.47 109.48 57.49 123.22 A3.60 3.60 0 0 1 64.51 124.78 C73.97 114.04 76.53 102.52 75.44 89.43 A6.60 6.60 0 0 1 62.56 86.57 Z', fib: 'M70.62 95.91 Q71.44 107.43 68.45 118.10 M68.47 95.44 Q67.54 106.56 64.55 117.23 M66.33 94.96 Q63.64 105.70 60.65 116.37 M64.18 94.49 Q59.74 104.83 56.75 115.50', xf: 'translate(62.39 61.61) scale(1.0) translate(-62.39 -61.61)' },
  { muscle: 'chest', mirror: true, d: 'M97 86 C88 84 79 89 75 97 C80 94 88 92 97 92 Z', fib: 'M80 94 L96 90 M78 97 L96 93', xf: 'translate(86.00 90.50) scale(1.0) translate(-86.00 -90.50)' },
  { muscle: 'chest', mirror: true, d: 'M98 92 C88 91 78 96 74 104 C71 113 77 121 86 124 C93 126 97 122 98 116 Z', fib: 'M97.0 88.0 Q86.2 92.7 79.7 99.1 M97.0 88.0 Q88.4 94.6 82.4 102.3 M97.0 88.0 Q90.6 96.5 85.1 105.4 M97.0 88.0 Q92.9 98.5 87.9 108.6 M97.0 88.0 Q95.1 100.4 90.6 111.7 M97.0 88.0 Q97.3 102.3 93.3 114.9', xf: 'translate(84.50 108.50) scale(1.0) translate(-84.50 -108.50)' },
  { muscle: 'core', mirror: true, d: 'M78.89 128.45 C79.93 135.91 82.49 142.31 86.89 148.45 A1.20 1.20 0 0 1 89.11 147.55 C88.07 140.09 85.51 133.69 81.11 127.55 A1.20 1.20 0 0 1 78.89 128.45 Z', fib: '', xf: 'translate(73.78 74.22) scale(1.0) translate(-73.78 -74.22)' },
  { muscle: 'core', mirror: true, d: 'M77.90 140.49 C78.98 147.34 81.54 153.10 85.90 158.49 A1.20 1.20 0 0 1 88.10 157.51 C87.02 150.66 84.46 144.90 80.10 139.51 A1.20 1.20 0 0 1 77.90 140.49 Z', fib: '', xf: 'translate(78.75 79.25) scale(1.0) translate(-78.75 -79.25)' },
  { muscle: 'core', mirror: true, d: 'M76.93 152.54 C78.48 158.56 81.04 163.68 84.93 168.54 A1.20 1.20 0 0 1 87.07 167.46 C85.52 161.44 82.96 156.32 79.07 151.46 A1.20 1.20 0 0 1 76.93 152.54 Z', fib: '', xf: 'translate(83.73 84.27) scale(1.0) translate(-83.73 -84.27)' },
  { muscle: 'biceps', mirror: true, d: 'M57.63 115.40 C51.02 133.26 49.10 150.54 53.72 169.64 A3.30 3.30 0 0 1 60.28 170.36 C68.98 152.74 70.90 135.46 68.37 116.60 A5.40 5.40 0 0 1 57.63 115.40 Z', fib: 'M64.45 127.09 Q64.82 143.54 63.02 159.74 M62.68 126.90 Q61.61 143.18 59.81 159.38 M60.92 126.70 Q58.39 142.82 56.59 159.02 M59.15 126.51 Q55.18 142.46 53.38 158.66', xf: 'translate(85.18 84.82) scale(1.0) translate(-85.18 -84.82)' },
  { muscle: 'biceps', mirror: true, d: 'M58.92 149.68 C55.19 158.16 53.91 166.48 55.52 175.77 A1.50 1.50 0 0 1 58.48 176.23 C62.81 167.84 64.09 159.52 63.08 150.32 A2.10 2.10 0 0 1 58.92 149.68 Z', fib: '', xf: 'translate(88.11 87.89) scale(1.0) translate(-88.11 -87.89)' },
  { muscle: 'forearms', mirror: true, d: 'M53.55 171.36 C45.38 189.63 42.82 207.55 47.62 227.66 A2.40 2.40 0 0 1 52.38 228.34 C62.62 210.37 65.18 192.45 62.45 172.64 A4.50 4.50 0 0 1 53.55 171.36 Z', fib: 'M58.79 183.54 Q57.75 200.54 55.95 217.42 M57.60 183.37 Q55.58 200.23 53.77 217.11 M56.40 183.20 Q53.41 199.92 51.60 216.80 M55.20 183.03 Q51.23 199.60 49.43 216.49 M54.01 182.86 Q49.06 199.29 47.25 216.18', xf: 'translate(114.17 113.83) scale(1.0) translate(-114.17 -113.83)' },
  { muscle: 'forearms', mirror: true, d: 'M51.63 179.64 C47.17 194.96 44.93 209.68 45.52 225.77 A1.50 1.50 0 0 1 48.48 226.23 C53.83 211.04 56.07 196.32 56.37 180.36 A2.40 2.40 0 0 1 51.63 179.64 Z', fib: '', xf: 'translate(113.11 112.89) scale(1.0) translate(-113.11 -112.89)' },
  { muscle: 'core', mirror: true, d: 'M91 111 H95.5 Q98.5 111 98.5 114 V129 Q98.5 132 95.5 132 H91 Q88 132 88 129 V114 Q88 111 91 111 Z', fib: 'M90 121 L96 121', xf: 'translate(110.00 110.00) scale(1.0) translate(-110.00 -110.00)' },
  { muscle: 'core', mirror: true, d: 'M90.5 135 H95.5 Q98.5 135 98.5 138 V152 Q98.5 155 95.5 155 H90.5 Q87.5 155 87.5 152 V138 Q87.5 135 90.5 135 Z', fib: 'M89 145 L96 145', xf: 'translate(121.25 121.25) scale(1.0) translate(-121.25 -121.25)' },
  { muscle: 'core', mirror: true, d: 'M90 158 H95 Q98 158 98 161 V175 Q98 178 95 178 H90 Q87 178 87 175 V161 Q87 158 90 158 Z', fib: 'M89 168 L95 168', xf: 'translate(132.50 132.50) scale(1.0) translate(-132.50 -132.50)' },
  { muscle: 'core', mirror: true, d: 'M76 122 C72 140 72 166 77 182 C81 186 84 185 84 180 C80 162 80 140 81 124 Z', fib: 'M78 126 L84 130 M76 142 L83 146 M76 158 L83 162 M77 172 L84 176', xf: 'translate(78.00 154.00) scale(1.0) translate(-78.00 -154.00)' },
  { muscle: 'adductors', mirror: true, d: 'M84.02 244.39 C82.93 263.20 85.17 280.48 92.21 298.23 A1.80 1.80 0 0 1 95.79 297.77 C98.07 278.80 95.83 261.52 89.98 243.61 A3.00 3.00 0 0 1 84.02 244.39 Z', fib: 'M89.73 254.63 Q92.92 270.69 95.02 286.89 M88.40 254.80 Q90.50 271.00 92.60 287.20 M87.07 254.97 Q88.08 271.31 90.18 287.51', xf: 'translate(148.88 149.12) scale(1.0) translate(-148.88 -149.12)' },
  { muscle: 'quads', mirror: true, d: 'M81.80 239.95 C77.16 270.85 76.84 299.97 81.40 330.96 A3.60 3.60 0 0 1 88.60 331.04 C93.84 300.15 94.16 271.03 90.20 240.05 A4.20 4.20 0 0 1 81.80 239.95 Z', fib: 'M87.97 258.22 Q89.45 285.54 89.15 312.84 M86.52 258.21 Q86.82 285.51 86.52 312.81 M85.08 258.19 Q84.18 285.49 83.88 312.79 M83.63 258.18 Q81.55 285.46 81.25 312.76', xf: 'translate(165.52 165.48) scale(1.0) translate(-165.52 -165.48)' },
  { muscle: 'quads', mirror: true, d: 'M66.91 246.32 C66.21 273.67 67.81 299.27 73.41 326.22 A3.60 3.60 0 0 1 80.59 325.78 C82.79 298.33 81.19 272.73 77.09 245.68 A5.10 5.10 0 0 1 66.91 246.32 Z', fib: 'M75.52 261.84 Q79.68 285.68 80.58 309.71 M73.84 261.95 Q76.63 285.87 77.53 309.90 M72.16 262.05 Q73.57 286.06 74.47 310.10 M70.48 262.16 Q70.52 286.25 71.42 310.29', xf: 'translate(162.89 163.11) scale(1.0) translate(-162.89 -163.11)' },
  { muscle: 'quads', mirror: true, d: 'M84.71 300.21 C82.19 310.96 82.83 320.88 87.60 331.15 A2.40 2.40 0 0 1 92.40 330.85 C95.81 320.04 95.17 310.12 91.29 299.79 A3.30 3.30 0 0 1 84.71 300.21 Z', fib: 'M89.33 306.14 Q90.70 315.39 91.30 324.69 M87.47 306.26 Q87.30 315.61 87.90 324.91', xf: 'translate(165.43 165.57) scale(1.0) translate(-165.43 -165.57)' },
  { muscle: 'calves', mirror: true, d: 'M77.40 333.90 C73.82 358.30 73.18 381.34 77.20 405.95 A1.80 1.80 0 0 1 80.80 406.05 C86.18 381.70 86.82 358.66 84.60 334.10 A3.60 3.60 0 0 1 77.40 333.90 Z', fib: 'M82.35 348.45 Q83.19 370.09 82.59 391.69 M81.18 348.42 Q81.06 370.03 80.46 391.63 M80.02 348.38 Q78.94 369.97 78.34 391.57 M78.85 348.35 Q76.81 369.91 76.21 391.51', xf: 'translate(203.03 202.97) scale(1.0) translate(-203.03 -202.97)' },
];

const BACK_SHAPES: Shape[] = [
  { muscle: 'traps', mirror: false, d: 'M100 78 C91 80 80 88 69 98 C84 103 93 108 100 112 C107 108 116 103 131 98 C120 88 109 80 100 78 Z', fib: 'M100.0 112.0 Q88.3 101.4 79.8 92.0 M100.0 112.0 Q91.7 101.6 85.6 92.0 M100.0 112.0 Q95.0 101.7 91.3 92.0 M100.0 112.0 Q98.3 101.9 97.1 92.0 M100.0 112.0 Q101.7 102.1 102.9 92.0 M100.0 112.0 Q105.0 102.3 108.7 92.0 M100.0 112.0 Q108.3 102.4 114.4 92.0 M100.0 112.0 Q111.7 102.6 120.2 92.0', xf: 'translate(100.00 95.00) scale(1.0) translate(-100.00 -95.00)' },
  { muscle: 'traps', mirror: false, d: 'M100 112 C96 127 95 143 100 158 C105 143 104 127 100 112 Z', fib: 'M100 114 L100 156', xf: 'translate(100.00 135.00) scale(1.0) translate(-100.00 -135.00)' },
  { muscle: 'shoulders', mirror: true, d: 'M65.87 79.55 C58.14 84.34 55.58 90.74 60.10 100.44 A4.20 4.20 0 0 1 67.90 103.56 C77.86 99.66 80.42 93.26 78.13 84.45 A6.60 6.60 0 0 1 65.87 79.55 Z', fib: 'M73.53 87.25 Q73.96 94.38 71.28 100.27 M71.44 86.42 Q70.17 92.87 67.49 98.76 M69.36 85.58 Q66.38 91.35 63.71 97.24 M67.27 84.75 Q62.60 89.84 59.92 95.73', xf: 'translate(51.78 50.22) scale(1.0) translate(-51.78 -50.22)' },
  { muscle: 'shoulders', mirror: true, d: 'M62.56 86.57 C56.03 97.96 53.47 109.48 57.49 123.22 A3.60 3.60 0 0 1 64.51 124.78 C73.97 114.04 76.53 102.52 75.44 89.43 A6.60 6.60 0 0 1 62.56 86.57 Z', fib: 'M70.62 95.91 Q71.44 107.43 68.45 118.10 M68.47 95.44 Q67.54 106.56 64.55 117.23 M66.33 94.96 Q63.64 105.70 60.65 116.37 M64.18 94.49 Q59.74 104.83 56.75 115.50', xf: 'translate(62.39 61.61) scale(1.0) translate(-62.39 -61.61)' },
  { muscle: 'back', mirror: true, d: 'M90.52 102.52 C84.74 104.90 80.90 108.74 78.73 114.73 A1.80 1.80 0 0 1 81.27 117.27 C87.26 115.10 91.10 111.26 93.48 105.48 A2.10 2.10 0 0 1 90.52 102.52 Z', fib: '', xf: 'translate(58.63 57.37) scale(1.0) translate(-58.63 -57.37)' },
  { muscle: 'back', mirror: true, d: 'M76 96 C66 112 63 142 71 166 C75 181 87 189 96 191 C99 174 98 140 94 119 C92 106 84 96 76 96 Z', fib: 'M95.0 108.0 Q87.9 120.0 75.0 129.7 M95.0 108.0 Q88.2 123.4 78.0 137.4 M95.0 108.0 Q88.6 126.8 81.0 145.1 M95.0 108.0 Q88.9 130.2 84.0 152.9 M95.0 108.0 Q89.3 133.6 87.0 160.6 M95.0 108.0 Q89.6 137.0 90.0 168.3', xf: 'translate(81.00 143.50) scale(1.0) translate(-81.00 -143.50)' },
  { muscle: 'back', mirror: true, d: 'M92.90 146.06 C91.34 157.68 91.66 168.56 93.90 180.06 A2.10 2.10 0 0 1 98.10 179.94 C99.66 168.32 99.34 157.44 97.10 145.94 A2.10 2.10 0 0 1 92.90 146.06 Z', fib: 'M96.08 152.77 Q97.09 162.95 97.39 173.15 M95.20 152.80 Q95.50 163.00 95.80 173.20 M94.32 152.83 Q93.91 163.05 94.21 173.25', xf: 'translate(89.97 90.03) scale(1.0) translate(-89.97 -90.03)' },
  { muscle: 'triceps', mirror: true, d: 'M57.63 115.40 C51.02 133.26 49.10 150.54 53.72 169.64 A3.30 3.30 0 0 1 60.28 170.36 C68.98 152.74 70.90 135.46 68.37 116.60 A5.40 5.40 0 0 1 57.63 115.40 Z', fib: 'M64.45 127.09 Q64.82 143.54 63.02 159.74 M62.68 126.90 Q61.61 143.18 59.81 159.38 M60.92 126.70 Q58.39 142.82 56.59 159.02 M59.15 126.51 Q55.18 142.46 53.38 158.66', xf: 'translate(85.18 84.82) scale(1.0) translate(-85.18 -84.82)' },
  { muscle: 'triceps', mirror: true, d: 'M56.92 149.68 C53.19 158.16 51.91 166.48 53.52 175.77 A1.50 1.50 0 0 1 56.48 176.23 C60.81 167.84 62.09 159.52 61.08 150.32 A2.10 2.10 0 0 1 56.92 149.68 Z', fib: '', xf: 'translate(88.11 87.89) scale(1.0) translate(-88.11 -87.89)' },
  { muscle: 'forearms', mirror: true, d: 'M53.55 171.36 C45.38 189.63 42.82 207.55 47.62 227.66 A2.40 2.40 0 0 1 52.38 228.34 C62.62 210.37 65.18 192.45 62.45 172.64 A4.50 4.50 0 0 1 53.55 171.36 Z', fib: 'M58.79 183.54 Q57.75 200.54 55.95 217.42 M57.60 183.37 Q55.58 200.23 53.77 217.11 M56.40 183.20 Q53.41 199.92 51.60 216.80 M55.20 183.03 Q51.23 199.60 49.43 216.49 M54.01 182.86 Q49.06 199.29 47.25 216.18', xf: 'translate(114.17 113.83) scale(1.0) translate(-114.17 -113.83)' },
  { muscle: 'glutes', mirror: true, d: 'M73 230 C68 244 68 262 76 272 C83 281 93 282 99 275 C101 259 100 241 96 231 C87 224 79 224 73 230 Z', fib: 'M98.0 232.0 Q89.3 239.8 76.7 246.0 M98.0 232.0 Q89.7 242.4 79.3 252.0 M98.0 232.0 Q90.0 245.0 82.0 258.0 M98.0 232.0 Q90.3 247.6 84.7 264.0 M98.0 232.0 Q90.7 250.2 87.3 270.0', xf: 'translate(84.50 253.00) scale(1.0) translate(-84.50 -253.00)' },
  { muscle: 'hamstrings', mirror: true, d: 'M72.20 268.15 C68.68 290.71 69.32 311.83 75.70 334.10 A3.30 3.30 0 0 1 82.30 333.90 C87.32 311.29 86.68 290.17 81.80 267.85 A4.80 4.80 0 0 1 72.20 268.15 Z', fib: 'M79.78 281.13 Q82.33 300.87 82.93 320.67 M78.19 281.18 Q79.44 300.96 80.04 320.76 M76.61 281.22 Q76.56 301.04 77.16 320.84 M75.02 281.27 Q73.67 301.13 74.27 320.93', xf: 'translate(166.95 167.05) scale(1.0) translate(-166.95 -167.05)' },
  { muscle: 'hamstrings', mirror: true, d: 'M85.70 274.06 C83.34 293.15 83.66 311.07 87.60 330.04 A2.40 2.40 0 0 1 92.40 329.96 C95.66 310.85 95.34 292.93 92.30 273.94 A3.30 3.30 0 0 1 85.70 274.06 Z', fib: 'M90.54 285.18 Q91.94 301.96 92.24 318.76 M89.20 285.20 Q89.50 302.00 89.80 318.80 M87.86 285.22 Q87.06 302.04 87.36 318.84', xf: 'translate(164.98 165.02) scale(1.0) translate(-164.98 -165.02)' },
  { muscle: 'calves', mirror: true, d: 'M76.80 336.00 C73.00 359.80 73.00 382.20 78.60 406.00 A2.40 2.40 0 0 1 83.40 406.00 C89.00 382.20 89.00 359.80 85.20 336.00 A4.20 4.20 0 0 1 76.80 336.00 Z', fib: 'M83.34 350.00 Q85.25 371.00 85.25 392.00 M82.17 350.00 Q83.12 371.00 83.12 392.00 M81.00 350.00 Q81.00 371.00 81.00 392.00 M79.83 350.00 Q78.88 371.00 78.88 392.00 M78.66 350.00 Q76.75 371.00 76.75 392.00', xf: 'translate(203.00 203.00) scale(1.0) translate(-203.00 -203.00)' },
  { muscle: 'calves', mirror: true, d: 'M85.00 376.00 C82.50 388.24 82.50 399.76 86.20 412.00 A1.80 1.80 0 0 1 89.80 412.00 C93.50 399.76 93.50 388.24 91.00 376.00 A3.00 3.00 0 0 1 85.00 376.00 Z', fib: 'M88.82 383.20 Q89.49 394.00 89.49 404.80 M87.18 383.20 Q86.51 394.00 86.51 404.80', xf: 'translate(206.00 206.00) scale(1.0) translate(-206.00 -206.00)' },
];

/** Seams drawn in the body's own dark tone, where one muscle meets the next. */
const FRONT_SEAMS: string[] = [
  'M100 92 V186',
  'M79 96 C85 92 91 90 97 90',
  'M85 240 V328',
  'M45 242 C47 246 47 250 46 253',
  'M45 250 C48 252 52 252 55 250',
  'M71 430 C77 433 86 433 91 429',
];

const BACK_SEAMS: string[] = [
  'M100 96 V196',
  'M45 242 C47 246 47 250 46 253',
  'M45 250 C48 252 52 252 55 250',
  'M71 430 C77 433 86 433 91 429',
];

/** One outline per muscle group, drawn instead of per-shape rings when that muscle is picked. */
const FRONT_OUTLINES: Partial<Record<MuscleId, Outline>> = {
  chest: { mirror: false, d: 'M97 87 C88 85 79 90 75 98 C71 109 78 121 87 124 C94 126 98 121 99 115 L101 115 C102 121 106 126 113 124 C122 121 129 109 125 98 C121 90 112 85 103 87 L100 91 Z', xf: 'translate(100.00 105.50) scale(1.0) translate(-100.00 -105.50)' },
  core: { mirror: false, d: 'M74 122 C71 140 71 168 77 186 C84 192 92 192 99 188 L101 188 C108 192 116 192 123 186 C129 168 129 140 126 122 C124 113 118 109 110 109 L90 109 C82 109 76 113 74 122 Z', xf: 'translate(100.00 150.50) scale(1.0) translate(-100.00 -150.50)' },
  quads: { mirror: true, d: 'M72 240 C68 258 68 288 72 310 C74 320 80 328 86 330 C91 331 94 327 95 320 C96 296 96 264 93 246 C91 236 84 232 78 233 C75 234 73 236 72 240 Z', xf: 'translate(82.00 281.50) scale(1.0) translate(-82.00 -281.50)' },
  shoulders: { mirror: true, d: 'M76 84 C66 90 60 104 59 120 C59 134 64 142 71 145 C75 134 77 116 76 102 C76 92 77 87 76 84 Z', xf: 'translate(68.00 114.50) scale(1.0) translate(-68.00 -114.50)' },
  calves: { mirror: true, d: 'M77 334 C72 350 71 380 76 404 C79 414 87 415 90 406 C92 390 91 358 87 340 C85 333 80 331 77 334 Z', xf: 'translate(81.50 373.00) scale(1.0) translate(-81.50 -373.00)' },
  adductors: { mirror: true, d: 'M86 240 C83 252 83 282 87 296 C90 302 94 301 95 295 C96 276 96 254 93 243 C92 239 88 238 86 240 Z', xf: 'translate(89.50 270.00) scale(1.0) translate(-89.50 -270.00)' },
  forearms: { mirror: true, d: 'M64 166 C58 184 53 208 50 228 C49 234 53 238 57 234 C61 216 65 192 68 172 C69 167 67 164 64 166 Z', xf: 'translate(59.00 201.00) scale(1.0) translate(-59.00 -201.00)' },
};

const BACK_OUTLINES: Partial<Record<MuscleId, Outline>> = {
  back: { mirror: true, d: 'M77 96 C68 112 66 140 73 166 C77 180 88 188 96 190 C99 174 98 140 94 120 C92 106 85 96 77 96 Z', xf: 'translate(82.50 143.00) scale(1.0) translate(-82.50 -143.00)' },
  shoulders: { mirror: true, d: 'M76 84 C66 90 60 104 59 120 C59 134 64 142 71 145 C75 134 77 116 76 102 C76 92 77 87 76 84 Z', xf: 'translate(68.00 114.50) scale(1.0) translate(-68.00 -114.50)' },
  glutes: { mirror: true, d: 'M72 228 C67 243 67 262 76 273 C83 282 93 283 99 276 C102 258 101 239 96 229 C87 221 78 221 72 228 Z', xf: 'translate(84.50 252.00) scale(1.0) translate(-84.50 -252.00)' },
  hamstrings: { mirror: true, d: 'M74 264 C70 282 70 314 75 332 C78 340 86 342 90 336 C93 322 94 290 91 272 C88 262 79 259 74 264 Z', xf: 'translate(82.00 300.50) scale(1.0) translate(-82.00 -300.50)' },
  calves: { mirror: true, d: 'M77 336 C72 352 71 382 76 406 C79 416 87 417 90 408 C92 392 91 360 87 342 C85 335 80 333 77 336 Z', xf: 'translate(81.50 375.00) scale(1.0) translate(-81.50 -375.00)' },
  traps: { mirror: false, d: 'M100 78 C91 80 80 88 69 98 C84 103 93 108 100 112 C107 108 116 103 131 98 C120 88 109 80 100 78 Z', xf: 'translate(100.00 95.00) scale(1.0) translate(-100.00 -95.00)' },
};

/** A few marks that keep the head from reading as a blank oval. */
const FACE: string[] = [
  'M92 38 C96 36 99 37 100 40',
  'M108 38 C104 36 101 37 100 40',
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

/** Three depths of the one accent hue, by how the muscle ranks against the busiest one. */
const depth = (value: number, max: number): 0 | 1 | 2 | 3 => {
  if (value <= 0 || max <= 0) return 0;
  const share = value / max;
  if (share >= 0.85) return 3;
  if (share >= 0.55) return 2;
  return 1;
};

const DEPTH_OPACITY = [0, 0.5, 0.7, 0.88];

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
  const plateId = `plate-${view}`;
  const panelId = `panel-${view}`;
  const plateShadeId = `plate-shade-${view}`;
  const blueId = `blue-${view}`;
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
        <linearGradient id={bodyId} x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor="#f7f8f9" />
          <stop offset="0.5" stopColor="#eaedef" />
          <stop offset="1" stopColor="#d8dbdf" />
        </linearGradient>
        <linearGradient id={plateId} x1="0.2" y1="0" x2="0.7" y2="1">
          <stop offset="0" stopColor="#fdfdfe" />
          <stop offset="0.45" stopColor="#f1f2f4" />
          <stop offset="1" stopColor="#dbdee2" />
        </linearGradient>
        <radialGradient id={plateShadeId} cx="0.5" cy="0.42" r="0.72">
          <stop offset="0" stopColor="rgba(84,92,102,0)" />
          <stop offset="0.62" stopColor="rgba(84,92,102,0.10)" />
          <stop offset="1" stopColor="rgba(64,72,82,0.42)" />
        </radialGradient>
        <linearGradient id={blueId} x1="0.25" y1="0.05" x2="0.7" y2="0.95">
          <stop offset="0" stopColor="#8fbde4" />
          <stop offset="0.5" stopColor="#4d8fc9" />
          <stop offset="1" stopColor="#2f6aa8" />
        </linearGradient>
        <linearGradient id={panelId} x1="0" y1="0" x2="0.35" y2="1">
          <stop offset="0" stopColor="#fbfbfc" />
          <stop offset="0.55" stopColor="#f4f5f7" />
          <stop offset="1" stopColor="#e9ebee" />
        </linearGradient>
        <filter id={shadowId} x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="1.2" stdDeviation="2" floodColor="#3a4250" floodOpacity="0.18" />
        </filter>
        <clipPath id={clipId}>{silhouette}</clipPath>
      </defs>

      <rect x="0.5" y="0.5" width="199" height="439" rx="12" fill={`url(#${panelId})`} />
      <g fill={`url(#${bodyId})`} filter={`url(#${shadowId})`}>{silhouette}</g>
      <g fill="none" stroke="#6f757d" strokeWidth="0.55" strokeLinejoin="round" strokeOpacity="0.9">
        <path d={HEAD} />
        <path d={NECK} />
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
          const level = depth(value, max);
          const isSelected = selected === shape.muscle;
          const name = MUSCLE_BY_ID[shape.muscle].label;
          const onClick = onSelect ? () => onSelect(isSelected ? null : shape.muscle) : undefined;
          const parts = (
            <>
              <path d={shape.d} fill="rgba(92,100,112,0.20)" transform="translate(0 2.1)" />
              <path d={shape.d} fill="rgba(92,100,112,0.28)" transform="translate(0 1.1)" />
              <path d={shape.d} fill={`url(#${plateId})`} />
              <path d={shape.d} fill={`url(#${plateShadeId})`} />
              {shape.fib && (
                <path
                  d={shape.fib}
                  fill="none"
                  stroke="#6d747c"
                  strokeWidth="0.32"
                  strokeOpacity="0.5"
                  strokeLinecap="round"
                />
              )}
              {level > 0 && (
                <path
                  d={shape.d}
                  fill={`url(#${blueId})`}
                  opacity={DEPTH_OPACITY[level]}
                  style={{ mixBlendMode: 'multiply' }}
                />
              )}
              <path
                d={shape.d}
                fill="none"
                stroke={isSelected && !selectedOutline ? '#ffffff' : '#4d545c'}
                strokeWidth={isSelected && !selectedOutline ? 1.5 : 0.5}
                strokeLinejoin="round"
                strokeOpacity={isSelected && !selectedOutline ? 1 : 0.85}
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
                  <g transform={shape.xf}>{parts}</g>
                  <g transform={`translate(200 0) scale(-1 1) ${shape.xf}`}>{parts}</g>
                </>
              ) : (
                <g transform={shape.xf}>{parts}</g>
              )}
            </g>
          );
        })}
        {FACE.map((d, i) => (
          <path
            key={`face-${i}`}
            d={d}
            fill="none"
            stroke="#5c636b"
            strokeWidth="0.6"
            strokeOpacity="0.75"
            strokeLinecap="round"
          />
        ))}
        {seams.map((d, i) => (
          <g key={`seam-${i}`}>
            <path d={d} fill="none" stroke="#4d545c" strokeWidth="0.55" strokeOpacity="0.9" strokeLinecap="round" />
            <path d={d} fill="none" stroke="#4d545c" strokeWidth="0.55" strokeOpacity="0.9" strokeLinecap="round" transform="translate(200 0) scale(-1 1)" />
          </g>
        ))}
        {selectedOutline && (
          <>
            <g transform={selectedOutline.xf}>
              <path
                d={selectedOutline.d}
                fill="none"
                stroke="#ffffff"
                strokeWidth="2.8"
                strokeOpacity="0.2"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <path
                d={selectedOutline.d}
                fill="none"
                stroke="#ffffff"
                strokeWidth="1.3"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </g>
            {selectedOutline.mirror && (
              <>
                <g transform={`translate(200 0) scale(-1 1) ${selectedOutline.xf}`}>
                  <path
                    d={selectedOutline.d}
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth="2.8"
                    strokeOpacity="0.2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  <path
                    d={selectedOutline.d}
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth="1.3"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                </g>
              </>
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
          <span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: 'linear-gradient(160deg,#63a3dd,#245e9c)' }} />
          {t('anatomy.legend.worked')}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-[3px] border border-neutral-500" style={{ background: 'linear-gradient(160deg,#eceded,#c2c6cb)' }} />
          {t('anatomy.legend.idle')}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-[3px] border border-white" style={{ background: 'rgba(255,255,255,0.18)' }} />
          {t('anatomy.legend.selected')}
        </li>
      </ul>
    </div>
  );
}
