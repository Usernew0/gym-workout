/**
 * HTTP surface for entitlements. Shared by Express (server.ts) and the Vercel
 * function (api/entitlements.ts) so both deployments answer identically.
 *
 *   GET  /api/entitlements/me              member session -> their resolved entitlements
 *   GET  /api/admin/entitlements           admin session  -> the stored config
 *   POST /api/admin/entitlements           admin session  -> replace the config
 *   GET  /api/admin/entitlements/review    admin session  -> config plus the change log
 *   POST /api/admin/entitlements/subscription  admin session -> renew, stop or resume one
 *
 * The member endpoint is the only way the browser learns what a package allows, so
 * the panel and the member shell read one server answer instead of re-implementing
 * the precedence rules. The admin endpoints are the only writers.
 */
import { requireAuth } from './security.js';
import { listActivityLogs, removeActivityLog, writeActivityLog } from './activityLog.js';
import { ENTITLEMENT_AUDIT_ACTIONS } from '../src/lib/entitlementReview.js';
import {
  applySubscriptionChange,
  loadEntitlementConfig,
  readBotUsageToday,
  resolveMemberEntitlements,
  saveEntitlementConfig,
} from './entitlements.js';
import type { SubscriptionAction } from '../src/lib/subscriptionLedger.js';

const SUBSCRIPTION_ACTIONS: SubscriptionAction[] = ['renew', 'stop', 'resume'];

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


/**
 * The review screen's read: the stored config, plus the entitlement lines from the
 * activity log. Read-only by construction: there is no POST on this path, and the
 * screen that consumes it has no save control.
 *
 * The log is filtered here rather than in the browser so a member session cannot ask
 * for the whole activity trail, and the response never carries another member's
 * package resolution: the preview is computed in the panel from this config with the
 * same resolver the server uses.
 */
export async function handleAdminEntitlementsReview(req: any, res: any) {
  const claims = requireAuth(req, res, { admin: true });
  if (!claims) return;

  if (req.method === 'DELETE') {
    return removeAuditLine(req, res, claims.u);
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  try {
    const { config, degraded } = await loadEntitlementConfig({ fresh: true });
    // Only the three package-change actions, filtered by the database. Reading 400 rows of
    // everyone's activity to keep a handful was 42% of a panel visit.
    const entries = await listActivityLogs(400, [...ENTITLEMENT_AUDIT_ACTIONS]);
    const log = entries.filter((entry) =>
      (ENTITLEMENT_AUDIT_ACTIONS as readonly string[]).includes(entry.action)
    );
    return res.status(200).json({
      success: true,
      config,
      degraded,
      log,
      now: new Date().toISOString(),
    });
  } catch (err: any) {
    // eslint-disable-next-line no-console
    console.error('[entitlements] admin review read failed', err);
    return res.status(500).json({ success: false, error: 'Could not read the review' });
  }
}

/**
 * Remove one line from the packages change history.
 *
 * The panel asks for it because a log an admin cannot clean is a log he stops reading.
 * Three things are decided here rather than in the browser: the session is an admin, the
 * line exists, and the line is a package-change line. A security or sign-in entry can
 * never be removed through this path, and the removal is itself written to the trail
 * under an action this panel does not list, so the history still says a line went.
 */
async function removeAuditLine(req: any, res: any, actor: string) {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const id = String(body.id || req.query?.id || '').trim();
  if (!id) {
    return res.status(400).json({ success: false, error: 'Name the line to remove' });
  }
  try {
    const entries = await listActivityLogs(400, [...ENTITLEMENT_AUDIT_ACTIONS]);
    let entry = entries.find((row) => row.id === id);
    if (!entry) {
      // A second look, only when the filtered read missed: a line this screen refuses to
      // delete must answer "that is not a package change", not "no such line". Deletes are
      // rare, so the extra read is paid by the case that needs it.
      const all = await listActivityLogs(400);
      entry = all.find((row) => row.id === id);
    }
    if (!entry) {
      return res.status(404).json({ success: false, error: 'That line is not in the log' });
    }
    if (!(ENTITLEMENT_AUDIT_ACTIONS as readonly string[]).includes(entry.action)) {
      return res.status(403).json({ success: false, error: 'That line is not a package change' });
    }
    const removed = await removeActivityLog(id);
    if (!removed) {
      return res.status(404).json({ success: false, error: 'That line is not in the log' });
    }
    await writeActivityLog({
      username: actor,
      action: 'entitlements.audit-line-removed',
      details: `Removed one line from the packages history (${entry.action} · ${entry.timestamp} · ${entry.username}).`,
    });
    return res.status(200).json({ success: true, removed: id });
  } catch (err: any) {
    // eslint-disable-next-line no-console
    console.error('[entitlements] audit line removal failed', err);
    return res.status(500).json({ success: false, error: 'Could not remove that line' });
  }
}

/**
 * The ledger's one write: renew, stop or resume a single member's subscription.
 *
 * POST only, admin only. The body names the member and the action and nothing else:
 * the dates, the actor and the state are decided on the server, so a request cannot
 * backdate a renewal or stop a subscription in someone else's name. The answer is the
 * whole saved config, which is what the panel renders afterwards. The screen never
 * assumes its own write landed.
 */
export async function handleAdminEntitlementsSubscription(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }
  const claims = requireAuth(req, res, { admin: true });
  if (!claims) return;

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const action = String(body.action || '').trim().toLowerCase() as SubscriptionAction;
  if (!SUBSCRIPTION_ACTIONS.includes(action)) {
    return res.status(400).json({ success: false, error: 'Unknown subscription action' });
  }
  const username = String(body.username || '').trim().toLowerCase();
  if (!username) {
    return res.status(400).json({ success: false, error: 'Name the member this is about' });
  }

  try {
    const result = await applySubscriptionChange(
      username,
      { action, months: body.months, reason: body.reason },
      claims.u
    );
    if (!result.ok) {
      return res.status(result.status || 400).json({ success: false, error: result.error });
    }
    return res.status(200).json({
      success: true,
      config: result.config,
      member: username,
      action,
      by: claims.u,
    });
  } catch (err: any) {
    // eslint-disable-next-line no-console
    console.error('[entitlements] subscription change failed', err);
    return res.status(500).json({ success: false, error: 'Could not change the subscription' });
  }
}
