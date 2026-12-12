import { handleCatalogueReference } from '../server/catalogueApi.js';

/**
 * Vercel entry for /api/catalogue/*. vercel.json rewrites the reference path here;
 * Express mounts the same handler in server.ts.
 */
export default async function handler(req: any, res: any) {
  const action = String(req.query?.action || '').toLowerCase();
  if (action === 'reference') return handleCatalogueReference(req, res);
  return res.status(404).json({ success: false, error: 'Unknown catalogue action' });
}
