/**
 * One Vercel function for the API families that each had a file of their own.
 *
 * Why this file exists. Vercel's Hobby plan allows twelve bundled Serverless Functions per
 * deployment, and it counts every file at the top level of api/ as one. Three entry files took this
 * project to fourteen, and the thirteenth did not fail the build: the build stayed green and the
 * deployment failed, with the reason only in the deployment record. Four deployments settled it -
 * eleven files build, twelve build, thirteen and fourteen fail - so the count was the cause and the
 * code in those three files never was.
 *
 * So there is one entry here, and it holds no handlers. It imports the same server handlers the
 * entry files imported and dispatches on the `action` the rewrites carry, with a path fallback so a
 * direct call still routes instead of 404ing. A new endpoint is a new row in the table below, which
 * costs no function; a new file under api/ costs one of twelve, and the thirteenth is silent.
 */
import { handleCatalogueReference } from '../server/catalogueApi.js';
import {
  handleCatalogueAdminExercises,
  handleCatalogueAdminVideoBulk,
  handleCatalogueAdminVideos,
} from '../server/catalogueAdminApi.js';
import {
  handleAdminEntitlements,
  handleAdminEntitlementsReview,
  handleAdminEntitlementsSubscription,
  handleEntitlementsMe,
} from '../server/entitlementApi.js';
import { handleMonthlyNotification } from '../server/monthlyNotificationRoute.js';
import { handleDbHealth } from '../server/dbHealth.js';

type Handler = (req: any, res: any) => unknown;

/**
 * action -> handler. Namespaced by family, because both families used plain words: the catalogue had
 * `reference` and the entitlements had `me`, and neither prefix can now be read as the other's.
 */
const ACTIONS: Record<string, Handler> = {
  'catalogue.reference': handleCatalogueReference,
  'catalogue.admin-exercises': handleCatalogueAdminExercises,
  'catalogue.admin-videos': handleCatalogueAdminVideos,
  'catalogue.admin-videos-bulk': handleCatalogueAdminVideoBulk,
  'entitlements.me': handleEntitlementsMe,
  'entitlements.admin': handleAdminEntitlements,
  'entitlements.admin-review': handleAdminEntitlementsReview,
  'entitlements.admin-subscription': handleAdminEntitlementsSubscription,
  'db.health': handleDbHealth,
  monthly: handleMonthlyNotification,
};

/** The same routes for a call that carries no action, most specific path first. */
const PATHS: [string, string][] = [
  ['/api/catalogue/admin/videos/bulk', 'catalogue.admin-videos-bulk'],
  ['/api/catalogue/admin/videos', 'catalogue.admin-videos'],
  ['/api/catalogue/admin/exercises', 'catalogue.admin-exercises'],
  ['/api/catalogue/reference', 'catalogue.reference'],
  ['/api/admin/entitlements/review', 'entitlements.admin-review'],
  ['/api/admin/entitlements/subscription', 'entitlements.admin-subscription'],
  ['/api/admin/entitlements', 'entitlements.admin'],
  ['/api/entitlements/me', 'entitlements.me'],
  ['/api/db/health', 'db.health'],
  ['/api/monthly-notification', 'monthly'],
];

/** The action a request names, or the one its path implies. Empty when neither does. */
function actionFor(req: any): string {
  const named = String(req.query?.action || '').trim().toLowerCase();
  if (named) return named;
  const path = String(req.url || '').split('?')[0].replace(/\/+$/, '');
  for (const [suffix, action] of PATHS) {
    if (path.endsWith(suffix)) return action;
  }
  return '';
}

export default async function handler(req: any, res: any) {
  const route = ACTIONS[actionFor(req)];
  if (!route) {
    return res.status(404).json({ success: false, error: 'Unknown API action' });
  }
  return route(req, res);
}
