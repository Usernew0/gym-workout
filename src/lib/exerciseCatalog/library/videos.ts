/**
 * The shipped video seed: the seven links that were checked against the approved
 * roadmap examples on 2026-12-13.
 *
 * They are `verified`, never `approved`: an agent checked the link, the owner has not
 * said yes to them yet. The member screen keeps showing them as samples until he does.
 * The other 33 catalogue exercises have no row here on purpose - nothing is invented to
 * fill the sheet.
 */
import type { VideoRow } from './types';

const SEED_REVIEWER = 'agent seed-v1';
const SEED_DATE = '2026-12-13T00:00:00.000Z';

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
});

export const SEED_VIDEO_ROWS: VideoRow[] = [
  seed('ex.barbell-bench-press', 'vcBig73ojpE', 'How To Get A Huge Bench Press with Perfect Technique', 'Jeff Nippard'),
  seed('ex.incline-dumbbell-press', '5CECBjd7HLQ', 'Incline Dumbbell Press', 'Renaissance Periodization'),
  seed('ex.decline-bench-press', 'LfyQBUKR8SE', 'How To: Barbell Decline Bench Press', 'ScottHermanFitness'),
  seed('ex.cable-fly', '60Ai9_c60xg', 'Cable Flye', 'Renaissance Periodization'),
  seed('ex.lat-pulldown', 'CAwf7n6Luuc', 'How To: Lat Pulldown | 3 GOLDEN RULES', 'ScottHermanFitness'),
  seed('ex.lateral-raise', 'f_OGBg2KxgY', 'Stop Messing Up Lateral Raises (Easy Fix)', 'Jeff Nippard'),
  seed('ex.back-squat', 'bEv6CCg2BC8', 'How To Get A Huge Squat With Perfect Technique (Fix Mistakes)', 'Jeff Nippard'),
];
