/**
 * The shipped video seed: the seven links that were checked against the approved
 * roadmap examples on 2026-12-13.
 *
 * They are `verified`, never `approved`: an agent checked the link, the owner has not
 * said yes to them yet. The member screen keeps showing them as samples until he does.
 * The other 33 catalogue exercises have no row here on purpose - nothing is invented to
 * fill the sheet.
 */
import type { VideoRow } from './types.js';

const SEED_REVIEWER = 'agent seed-v1';
const SEED_DATE = '2026-12-13T00:00:00.000Z';
/** The second batch: found and link-checked, never watched end to end. */
const BATCH_REVIEWER = 'agent seed-v2';
const BATCH_DATE = '2026-12-13T04:34:00+02:00';

const batch = (exerciseId: string, videoId: string, title: string, channel: string): VideoRow => ({
  ...seed(exerciseId, videoId, title, channel),
  reviewedBy: BATCH_REVIEWER,
  checkedAt: BATCH_DATE,
});

const seed = (exerciseId: string, videoId: string, title: string, channel: string): VideoRow => ({
  key: `${exerciseId}|${videoId}`,
  exerciseId,
  url: `https://www.youtube.com/watch?v=${videoId}`,
  provider: 'youtube',
  videoId,
  title,
  channel,
  status: 'verified',
  reviewedBy: SEED_REVIEWER,
  checkedAt: SEED_DATE,
  origin: 'seed',
  match: 'exact',
});

const DEMO_DATE = '2026-12-13T10:45:00+02:00';

/**
 * A row whose link lands on a moment where the movement is actually being performed.
 *
 * The second was not guessed: the pass seeked to it in the browser and looked at the
 * picture before writing it down. `derivedFrom` says what fixed the number, and a row
 * whose link only opens at the start of a long narrated video is not a demo at all - it
 * gets no `startSeconds` and a note saying it still needs a video.
 */
const demo = (
  exerciseId: string,
  videoId: string,
  title: string,
  channel: string,
  startSeconds: number,
  note?: string,
): VideoRow => ({
  ...batch(exerciseId, videoId, title, channel),
  url: `https://www.youtube.com/watch?v=${videoId}&t=${startSeconds}`,
  startSeconds,
  derivedFrom: 'frames',
  frameCheck: 'passed',
  checkedAt: DEMO_DATE,
  ...(note ? { note } : {}),
});

export const SEED_VIDEO_ROWS: VideoRow[] = [
  demo('ex.barbell-bench-press', 'EUjh50tLlBo', 'How to Do a Barbell Bench Press', 'LIVESTRONG', 20,
    'replaced: the Jeff Nippard link narrates over stills, with no live demo; outside the approved three'),
  seed('ex.incline-dumbbell-press', '5CECBjd7HLQ', 'Incline Dumbbell Press', 'Renaissance Periodization'),
  seed('ex.decline-bench-press', 'LfyQBUKR8SE', 'How To: Barbell Decline Bench Press', 'ScottHermanFitness'),
  seed('ex.cable-fly', '60Ai9_c60xg', 'Cable Flye', 'Renaissance Periodization'),
  seed('ex.lat-pulldown', 'CAwf7n6Luuc', 'How To: Lat Pulldown | 3 GOLDEN RULES', 'ScottHermanFitness'),
  demo('ex.lateral-raise', 'XPPfnSEATJA', 'How to do a Dumbbell Lateral Raise', 'National Academy of Sports Medicine', 5,
    'replaced with a short demo that was frame-checked at 0:05'),
  seed('ex.back-squat', 'bEv6CCg2BC8', 'How To Get A Huge Squat With Perfect Technique (Fix Mistakes)', 'Jeff Nippard'),
  // Second batch, checked 2026-12-13. Link and channel verified; the movement match is
  // from the title and the catalogue's own region/angle, not from watching each video.
  demo('ex.incline-barbell-bench-press', 'lJ2o89kcnxY', 'Incline Medium Grip Bench Press', 'Renaissance Periodization', 5,
    'replaced: the ScottHermanFitness link is narrated setup; medium-grip incline'),
  demo('ex.pec-deck', 'Qr7dstCeYtw', 'How to Do Pec Deck Butterflies', 'LIVESTRONG', 15, 'outside the approved three'),
  demo('ex.push-up', 'mm6_WcoCVTA', 'Pushup', 'Renaissance Periodization', 5),
  {
    ...demo('ex.machine-chest-press', 'n8TOta_pfr4', 'How to Use a Chest Press Machine', 'LIVESTRONG', 15,
      'replaced: the Cybex link narrates the setup; outside the approved three'),
    match: 'variant',
    matchNote: 'plate-loaded chest press, not the generic seated machine',
  },
  {
    ...batch('ex.pull-up', 'Hdc7Mw6BIEE', 'The Best Way To Do Pull Ups For A Wide Back (Optimal Training Technique)', 'Jeff Nippard'),
    frameCheck: 'failed',
    checkedAt: DEMO_DATE,
    note: 'needs a video: no live segment found; this link is a form graphic at 1:15, and three short candidates checked at 0:45, 0:30 and 0:40 showed graphics or a static hang',
  },
  demo('ex.barbell-row', 'bm0_q9bR_HA', 'How to do a Barbell Bent Over Row Pronated', 'National Academy of Sports Medicine', 5,
    'replaced: the RP link narrates over stills; pronated bent-over row, upper-back emphasis; outside the approved three'),
  demo('ex.seated-cable-row', 'UCXxvVItLoM', 'Seated Cable Row', 'Renaissance Periodization', 5),
  demo('ex.single-arm-dumbbell-row', 'DMo3HJoawrU', 'Single Arm Supported Dumbbell Row', 'Renaissance Periodization', 5,
    'replaced: the ScottHermanFitness link narrates the setup; bench-supported single-arm row'),
  demo('ex.straight-arm-pulldown', 'G9uNaXGTJ4w', 'Straight Arm Pulldown', 'Renaissance Periodization', 6),
  { ...batch('ex.back-extension', 'D_FUg2wHhk8', 'Movement Demo - Back Extensions', 'Rogue Fitness'), note: 'outside the approved three', checkedAt: '2026-12-13T10:31:00+02:00' },
  demo('ex.overhead-press', 'G2qpTG1Eh40', 'Standing Barbell Shoulder Press', 'Renaissance Periodization', 5,
    'replaced: the Jeff Nippard link is a form graphic at 1:00, with no live segment there'),
  demo('ex.dumbbell-shoulder-press', 'TsduLWuhlFM', 'How To Do A Seated Shoulder Press', 'PureGym', 5,
    'replaced: the ScottHermanFitness link narrates the setup; seated, outside the approved three'),
  demo('ex.cable-lateral-raise', 'Z5FA9aq3L6A', 'How To Do Cable Lateral Raises', 'PureGym', 5, 'outside the approved three'),
  demo('ex.rear-delt-fly', '0GSu6Z-Oj7U', 'Bowflex How-To | Rear Delt Fly for Beginners', 'BowFlex', 8,
    'replaced with a short demo that was frame-checked at 0:08; dumbbell bent-over raise, the dumbbell rear-delt fly'),
  demo('ex.face-pull', '0Po47vvj9g4', 'How To Do Cable Face Pulls', 'PureGym', 5,
    'replaced: the ScottHermanFitness link narrates the setup; outside the approved three'),
  demo('ex.barbell-curl', 'JnLFSFurrqQ', 'Barbell Curl Normal Grip', 'Renaissance Periodization', 4,
    'replaced: the ScottHermanFitness link narrates the setup; normal grip'),
  demo('ex.incline-dumbbell-curl', 'aTYlqC_JacQ', 'Incline Dumbbell Curl', 'Renaissance Periodization', 5),
  {
    ...batch('ex.hammer-curl', 'zC3nLlEvin4', 'How To: Dumbbell Hammer Curl', 'ScottHermanFitness'),
    frameCheck: 'failed',
    checkedAt: DEMO_DATE,
    note: 'needs a video: no verified live segment yet; two short candidates checked at 0:12 and 0:22 showed setup with the arms down',
  },
  demo('ex.cable-triceps-pushdown', '6Fzep104f0s', 'Cable Triceps Pushdown', 'Renaissance Periodization', 5),
  batch('ex.overhead-triceps-extension', 'fYqswDVbJDg', 'HOW TO: Overhead Triceps Extension (BEST EXERCISE FOR HUGE TRICEPS) || PERFECT FORM (POWERBOMB)', 'ScottHermanFitness'),
  batch('ex.skull-crusher', 'd_KZxkY_0cM', 'How To: Skull Crushers', 'ScottHermanFitness'),
  batch('ex.leg-press', 'B6rGDcfyPto', 'How To Leg Press For Best Quad Growth | Targeting The Muscle Series', 'Renaissance Periodization'),
  batch('ex.romanian-deadlift', 'JCXUYuzwNrM', 'How To: Romanian Deadlift (Barbell)', 'ScottHermanFitness'),
  batch('ex.leg-extension', 'ljO4jkwv8wQ', 'How To Do Leg Extensions With Perfect Technique (Grow Every Quad Head)', 'Jeff Nippard'),
  batch('ex.hip-thrust', 'xDmFkJxPzeM', 'How To Build Great Glutes with Perfect Hip Thrust Technique (Fix Mistakes!)', 'Jeff Nippard'),
  batch('ex.bulgarian-split-squat', '2C-uNgKwPLE', 'How To: Bulgarian Split Squat', 'ScottHermanFitness'),
  batch('ex.plank', 'pSHjTRCQxIw', 'How To: Plank', 'ScottHermanFitness'),
  batch('ex.barbell-shrug', 'M_MjF5Nm_h4', 'Barbell Shrug', 'Renaissance Periodization'),
  batch('ex.farmer-carry', 'Tgi5SNDbBZQ', 'How To: Farmers Walk', 'ScottHermanFitness'),
  { ...batch('ex.leg-curl', 'ELOCsoDSmrg', 'How To: Seated Leg Curl (Cybex)', 'ScottHermanFitness'), note: 'seated Cybex leg curl' },
  { ...batch('ex.standing-calf-raise', 'YMmgqO8Jo-k', 'How To: Standing Calf (BM)', 'ScottHermanFitness'), note: 'standing calf machine' },
  { ...batch('ex.cable-crunch', '6GMKPQVERzw', 'Rope Crunch', 'Renaissance Periodization'), note: 'rope attachment on the cable' },
  { ...batch('ex.hanging-leg-raise', 'X-ACS9vpRyU', 'How To: Hanging Knee / Leg Raise | BUILD A “SCIENCED BASED” 6-PACK!', 'ScottHermanFitness'), note: 'knee and leg raise both shown' },
  // Outside the approved three, at the owner's request for the two rows they left open.
  // The note says so on the row, so a reviewer sees the source is new without asking.
  { ...batch('ex.seated-calf-raise', '3ZRe_QpvRPg', 'How To Do A Seated Calf Raise', 'PureGym'), note: 'outside the approved three' },
  { ...batch('ex.cable-pullover', 'hKrPaheywB8', 'How to do a Cable Pullover for Wide Lats | Tiger Fitness', 'Tiger Fitness'), note: 'outside the approved three' },
];
