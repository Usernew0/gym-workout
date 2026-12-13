import { handleCatalogueReference } from '../server/catalogueApi.js';
import {
  handleCatalogueAdminExercises,
  handleCatalogueAdminVideoBulk,
  handleCatalogueAdminVideos,
} from '../server/catalogueAdminApi.js';

/**
 * Vercel entry for /api/catalogue/*. vercel.json rewrites each path here with an
 * `action`; Express mounts the same handlers in server.ts, so the two deployments
 * answer identically.
 */
export default async function handler(req: any, res: any) {
  const action = String(req.query?.action || '').toLowerCase();
  // A rewrite always sets `action`; the path is read as a fallback so a direct call
  // to the function still routes instead of 404ing.
  const path = String(req.url || '').split('?')[0].replace(/\/+$/, '');
  const resolved =
    action ||
    (path.endsWith('/admin/videos/bulk')
      ? 'admin-videos-bulk'
      : path.endsWith('/admin/videos')
        ? 'admin-videos'
        : path.endsWith('/admin/exercises')
          ? 'admin-exercises'
          : path.endsWith('/reference')
            ? 'reference'
            : '');

  if (resolved === 'reference') return handleCatalogueReference(req, res);
  if (resolved === 'admin-exercises') return handleCatalogueAdminExercises(req, res);
  if (resolved === 'admin-videos') return handleCatalogueAdminVideos(req, res);
  if (resolved === 'admin-videos-bulk') return handleCatalogueAdminVideoBulk(req, res);
  return res.status(404).json({ success: false, error: 'Unknown catalogue action' });
}
