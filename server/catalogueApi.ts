/**
 * The first endpoint that returns catalogue rows, so the re-derivation rule has a
 * place to live and a test that bites.
 *
 * GET /api/catalogue/reference?muscle=chest&regions=99&exercises=99&videos=99
 *
 * The member's identity comes from the session, the policy comes from the server's
 * own resolver, and the limits in the query can only narrow that policy. The answer
 * carries the limits that were actually applied, so a screen can say "your package
 * shows 3 of 12" without trusting anything it sent.
 */
import { requireAuth } from './security.js';
import { resolveMemberEntitlements } from './entitlements.js';
import { buildReferenceUnderPolicy } from './cataloguePolicy.js';
import { readCatalogueAdminRows } from './catalogueAdminStore.js';

export async function handleCatalogueReference(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }
  const claims = requireAuth(req, res);
  if (!claims) return;

  try {
    const entitlements = await resolveMemberEntitlements(claims.u);
    // Approved clips come from the catalogue's own rows, so a member never sees a
    // video the admin has only verified or has rejected.
    const rows = await readCatalogueAdminRows();
    const answer = buildReferenceUnderPolicy(
      entitlements,
      String(req.query?.muscle || ''),
      {
        regions: req.query?.regions,
        exercises: req.query?.exercises,
        videos: req.query?.videos,
      },
      rows.videos
    );

    if (!answer.allowed) {
      if (answer.reason === 'unknown_muscle') {
        return res.status(400).json({
          success: false,
          error: 'Unknown muscle.',
          code: 'unknown_muscle',
        });
      }
      return res.status(403).json({
        success: false,
        error: 'The exercise reference is not part of your package.',
        code: 'reference_closed',
      });
    }

    return res.status(200).json({
      success: true,
      muscle: answer.muscle,
      section: answer.section,
      // What the server actually applied. The request cannot change these upward.
      applied: {
        limits: answer.limits,
        source: answer.source,
        packageId: entitlements.packageId,
      },
    });
  } catch (err: any) {
    // eslint-disable-next-line no-console
    console.error('[catalogue] reference read failed', err);
    return res.status(500).json({ success: false, error: 'Could not read the reference' });
  }
}
