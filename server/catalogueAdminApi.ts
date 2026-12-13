/**
 * HTTP surface for the catalogue admin: the endpoints docs/catalogue-admin-api.md
 * describes. Shared by Express (server.ts) and the Vercel function (api/catalogue.ts)
 * so both deployments answer identically.
 *
 *   GET  /api/catalogue/admin/exercises       list, with the effective video per row
 *   POST /api/catalogue/admin/exercises       one catalogue-field decision
 *   GET  /api/catalogue/admin/videos          one exercise's decision history
 *   POST /api/catalogue/admin/videos          one video decision
 *   POST /api/catalogue/admin/videos/bulk     many decisions, one row per item
 *
 * Auth is a session token plus the admin role. The token comes from the Authorization
 * header, or from the session cookie when a browser sends one. Anything else is 401;
 * a signed-in non-admin is 403 `admin_only`.
 *
 * Every write goes through server/catalogueAdminPolicy.ts, which owns the append-only
 * rule, the staleness check, and the fact that the server decides `reviewedBy` and
 * `checkedAt`. This module never reads those two fields out of a request body.
 */
import { AuthClaims, getBearerToken, isAuthConfigured, verifyToken } from './security.js';
import { isSessionLive } from './sessionGuard.js';
import { readCatalogueAdminRows, catalogueAdminStore } from './catalogueAdminStore.js';
import {
  listAdminExercises,
  planExerciseDecision,
  planVideoDecision,
  videoHistoryRows,
} from './catalogueAdminPolicy.js';
import { catalogueIndex } from './catalogueAdminPolicy.js';

const ADMIN_ONLY = { success: false, error: 'Admin access required', code: 'admin_only' };
const UNAUTHORIZED = { success: false, error: 'Unauthorized' };

/** The session token: the Authorization header first, then a cookie a browser sends. */
export function sessionToken(req: any): string | null {
  const bearer = getBearerToken(req);
  if (bearer) return bearer;
  const header = req?.headers?.cookie ?? req?.headers?.Cookie;
  if (typeof header !== 'string' || !header) return null;
  for (const part of header.split(';')) {
    const [rawName, ...rest] = part.split('=');
    const name = rawName.trim().toLowerCase();
    if (name !== 'session' && name !== 'token' && name !== 'auth') continue;
    const value = rest.join('=').trim().replace(/^"|"$/g, '');
    if (value) return value;
  }
  return null;
}

/**
 * Admin-only guard for the catalogue endpoints. Writes the response itself and
 * returns null when the caller must stop, exactly like `requireAuth`.
 */
export async function requireCatalogueAdmin(req: any, res: any): Promise<AuthClaims | null> {
  if (!isAuthConfigured()) {
    res.status(503).json({ success: false, error: 'Server auth is not configured.' });
    return null;
  }
  const claims = verifyToken(sessionToken(req), 'session');
  if (!claims) {
    res.status(401).json(UNAUTHORIZED);
    return null;
  }
  if (!(await isSessionLive(claims))) {
    res.status(401).json({ success: false, error: 'Your session has ended. Sign in again.' });
    return null;
  }
  if (claims.role !== 'admin') {
    res.status(403).json(ADMIN_ONLY);
    return null;
  }
  return claims;
}

/** Express parses JSON; the Vercel runtime usually does too. A string body is parsed here. */
function readBody(req: any): any {
  const body = req?.body;
  if (body === undefined || body === null) return {};
  if (typeof body === 'string') {
    try {
      return JSON.parse(body);
    } catch {
      return null;
    }
  }
  if (Buffer.isBuffer(body)) {
    try {
      return JSON.parse(body.toString('utf8'));
    } catch {
      return null;
    }
  }
  return body;
}

const serverNow = () => new Date().toISOString();

export async function handleCatalogueAdminExercises(req: any, res: any) {
  const claims = await requireCatalogueAdmin(req, res);
  if (!claims) return;

  if (req.method === 'GET') {
    try {
      const rows = await readCatalogueAdminRows();
      const answer = listAdminExercises(rows, req.query || {});
      return res.status(200).json({
        success: true,
        total: answer.total,
        exercises: answer.exercises,
        cursor: answer.cursor,
        applied: answer.applied,
      });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[catalogue] admin exercise read failed', err);
      return res.status(500).json({ success: false, error: 'Could not read the catalogue' });
    }
  }

  if (req.method === 'POST') {
    const body = readBody(req);
    if (!body || typeof body !== 'object') {
      return res.status(400).json({ success: false, error: 'A JSON body is required', code: 'invalid_body' });
    }
    try {
      const rows = await readCatalogueAdminRows();
      const planned = planExerciseDecision(rows, body, claims.u, serverNow());
      if (!planned.ok) {
        return res.status(planned.status || 400).json({ success: false, error: planned.error, code: planned.code });
      }
      const stored = await catalogueAdminStore().appendExercise(planned.row!);
      return res.status(201).json({ success: true, row: stored });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[catalogue] admin exercise write failed', err);
      return res.status(500).json({ success: false, error: 'Could not store the decision' });
    }
  }

  return res.status(405).json({ success: false, error: 'Method not allowed' });
}

export async function handleCatalogueAdminVideos(req: any, res: any) {
  const claims = await requireCatalogueAdmin(req, res);
  if (!claims) return;

  if (req.method === 'GET') {
    const exerciseId = String(req.query?.exerciseId || '').trim();
    if (!exerciseId) {
      return res.status(400).json({
        success: false,
        error: 'exerciseId is required',
        code: 'missing_exercise_id',
      });
    }
    if (!catalogueIndex().byId.has(exerciseId)) {
      return res.status(400).json({ success: false, error: 'Unknown exercise', code: 'unknown_exercise' });
    }
    try {
      const rows = await readCatalogueAdminRows();
      return res.status(200).json({ success: true, rows: videoHistoryRows(rows.videos, exerciseId) });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[catalogue] admin video history failed', err);
      return res.status(500).json({ success: false, error: 'Could not read the video history' });
    }
  }

  if (req.method === 'POST') {
    const body = readBody(req);
    if (!body || typeof body !== 'object') {
      return res.status(400).json({ success: false, error: 'A JSON body is required', code: 'invalid_body' });
    }
    try {
      const rows = await readCatalogueAdminRows();
      const planned = planVideoDecision(rows.videos, body, claims.u, serverNow());
      if (!planned.ok) {
        return res.status(planned.status || 400).json({ success: false, error: planned.error, code: planned.code });
      }
      const stored = await catalogueAdminStore().appendVideo(planned.row!);
      return res.status(201).json({ success: true, row: stored });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[catalogue] admin video write failed', err);
      return res.status(500).json({ success: false, error: 'Could not store the decision' });
    }
  }

  return res.status(405).json({ success: false, error: 'Method not allowed' });
}

/**
 * The bulk approve. One row per item, one reviewer, one timestamp for the batch.
 *
 * Deliberately not all-or-nothing: a stale item must not block the other nine, and the
 * answer names which ones landed. `written` counts the rows actually stored.
 */
export async function handleCatalogueAdminVideoBulk(req: any, res: any) {
  const claims = await requireCatalogueAdmin(req, res);
  if (!claims) return;

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const body = readBody(req);
  const decisions = body?.decisions;
  if (!body || !Array.isArray(decisions) || decisions.length === 0) {
    return res.status(400).json({
      success: false,
      error: 'decisions must be a non-empty array',
      code: 'invalid_body',
    });
  }

  try {
    const rows = await readCatalogueAdminRows();
    const checkedAt = serverNow();
    // Rows written earlier in this batch count for the staleness check of later items,
    // so the same video cannot be decided twice in one request.
    const pending = [...rows.videos];
    const results: any[] = [];
    let written = 0;

    for (const decision of decisions) {
      if (!decision || typeof decision !== 'object') {
        results.push({ key: null, status: 'refused', code: 'invalid_body' });
        continue;
      }
      const planned = planVideoDecision(pending, decision, claims.u, checkedAt);
      if (!planned.ok) {
        results.push({
          key: planned.key ?? null,
          status: planned.code === 'stale_decision' ? 'stale_decision' : 'refused',
          code: planned.code,
        });
        continue;
      }
      const stored = await catalogueAdminStore().appendVideo(planned.row!);
      pending.push(stored);
      written += 1;
      results.push({ key: stored.key, status: 'written' });
    }

    return res.status(207).json({ success: true, written, results });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[catalogue] admin bulk write failed', err);
    return res.status(500).json({ success: false, error: 'Could not store the decisions' });
  }
}
