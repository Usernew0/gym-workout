/**
 * Sample technique videos for the reference screen.
 *
 * These are the example videos from the approved roadmap, re-checked against YouTube's
 * oembed endpoint on 2026-12-13 (all nine answered 200 with the titles below). They are
 * samples, not a curated library: seven of the roadmap's nine map onto an exercise the
 * starter catalogue actually has, and the other two (incline cable fly, dip) are left out
 * rather than inventing catalogue entries for them.
 *
 * Availability is not guaranteed. A removed or region-blocked video must degrade to a
 * plain link, never to a broken embed, which is why the reference links out instead of
 * embedding: embedding needs `frame-src https://www.youtube-nocookie.com` in the CSP plus
 * a fallback link, and that CSP change belongs to the integration step. A monthly check
 * that drops dead links (as the roadmap describes) is not built here.
 *
 * The reference workstream replaces this file with reviewed video data.
 */
import type { CatalogVideo } from './types.js';

const checkedAt = '2026-12-13';

const clip = (title: string, channel: string, id: string): CatalogVideo => ({
  title,
  channel,
  url: `https://www.youtube.com/watch?v=${id}`,
  checkedAt,
  sample: true,
});

export const SAMPLE_VIDEOS: Record<string, CatalogVideo[]> = {
  'ex.barbell-bench-press': [
    clip('How To Get A Huge Bench Press with Perfect Technique', 'Jeff Nippard', 'vcBig73ojpE'),
  ],
  'ex.incline-dumbbell-press': [
    clip('Incline Dumbbell Press', 'Renaissance Periodization', '5CECBjd7HLQ'),
  ],
  'ex.decline-bench-press': [
    clip('How To: Barbell Decline Bench Press', 'ScottHermanFitness', 'LfyQBUKR8SE'),
  ],
  'ex.cable-fly': [
    clip('Cable Flye', 'Renaissance Periodization', '60Ai9_c60xg'),
  ],
  'ex.lat-pulldown': [
    clip('How To: Lat Pulldown | 3 GOLDEN RULES', 'ScottHermanFitness', 'CAwf7n6Luuc'),
  ],
  'ex.lateral-raise': [
    clip('Stop Messing Up Lateral Raises (Easy Fix)', 'Jeff Nippard', 'f_OGBg2KxgY'),
  ],
  'ex.back-squat': [
    clip('How To Get A Huge Squat With Perfect Technique (Fix Mistakes)', 'Jeff Nippard', 'bEv6CCg2BC8'),
  ],
};
