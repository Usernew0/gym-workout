import {
  handleAdminEntitlements,
  handleAdminEntitlementsReview,
  handleAdminEntitlementsSubscription,
  handleEntitlementsMe,
} from '../server/entitlementApi.js';

/**
 * One Vercel function for both entitlement surfaces. vercel.json rewrites
 * /api/entitlements/me and /api/admin/entitlements here; Express mounts the same
 * handlers directly in server.ts, so the two deployments answer identically.
 */
export default async function handler(req: any, res: any) {
  const action = String(req.query?.action || '').toLowerCase();
  if (action === 'me') return handleEntitlementsMe(req, res);
  if (action === 'admin-review') return handleAdminEntitlementsReview(req, res);
  if (action === 'admin-subscription') return handleAdminEntitlementsSubscription(req, res);
  return handleAdminEntitlements(req, res);
}
