/**
 * HTTP surface for entitlements. Shared by Express (server.ts) and the Vercel
 * function (api/entitlements.ts) so both deployments answer identically.
 *
 *   GET  /api/entitlements/me      member session -> their resolved entitlements
 *   GET  /api/admin/entitlements   admin session  -> the stored config
 *   POST /api/admin/entitlements   admin session  -> replace the config
 *
 * The member endpoint is the only way the browser learns what a package allows, so
 * the panel and the member shell read one server answer instead of re-implementing
 * the precedence rules. The admin endpoints are the only writers.
 */
import { requireAuth } from './security.js';
import {
  loadEntitlementConfig,
  readBotUsageToday,
  resolveMemberEntitlements,
  saveEntitlementConfig,
} from './entitlements.js';

export async function handleEntitlementsMe(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }
  const claims = requireAuth(req, res);
  if (!claims) return;
  try {
    const entitlements = await resolveMemberEntitlements(claims.u);
    const usedToday = entitlements.bot.dailyMessages === null ? 0 : await readBotUsageToday(claims.u);
    const remaining =
      entitlements.bot.dailyMessages === null
        ? null
        : Math.max(0, entitlements.bot.dailyMessages - usedToday);
    return res.status(200).json({
      success: true,
      username: claims.u,
      entitlements,
      usage: { usedToday, remaining, day: new Date().toISOString().slice(0, 10) },
    });
  } catch (err: any) {
    // eslint-disable-next-line no-console
    console.error('[entitlements] member read failed', err);
    return res.status(500).json({ success: false, error: 'Could not read entitlements' });
  }
}

export async function handleAdminEntitlements(req: any, res: any) {
  const claims = requireAuth(req, res, { admin: true });
  if (!claims) return;

  if (req.method === 'GET') {
    try {
      const { config, degraded } = await loadEntitlementConfig({ fresh: true });
      return res.status(200).json({ success: true, config, degraded });
    } catch (err: any) {
      // eslint-disable-next-line no-console
      console.error('[entitlements] admin read failed', err);
      return res.status(500).json({ success: false, error: 'Could not read the package config' });
    }
  }

  if (req.method === 'POST') {
    const body = req.body?.config || req.body || {};
    try {
      const result = await saveEntitlementConfig(
        {
          version: body.version,
          defaultPackageId: body.defaultPackageId,
          packages: body.packages,
          globalDisabled: body.globalDisabled,
          assignments: body.assignments,
        },
        claims.u
      );
      if (result.ok === false) {
        return res.status(400).json({ success: false, error: result.error });
      }
      return res.status(200).json({ success: true, config: result.config });
    } catch (err: any) {
      // eslint-disable-next-line no-console
      console.error('[entitlements] admin save failed', err);
      return res.status(500).json({ success: false, error: 'Could not save the package config' });
    }
  }

  return res.status(405).json({ success: false, error: 'Method not allowed' });
}
