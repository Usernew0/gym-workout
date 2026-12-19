/**
 * Browser side of entitlements.
 *
 * The browser never decides what a package allows: it asks the server
 * (`GET /api/entitlements/me`), which resolves the same pure rules the bot uses.
 * This module only fetches that answer, keeps the last one for the next load, and
 * offers it to screens as a hook.
 *
 * What the browser does with the answer is presentation: hiding a chart it cannot
 * show, offering only the themes the package opens. Enforcement stays on the
 * server. If the answer cannot be fetched, the screen falls back to the last known
 * answer and then to the legacy full package, which is exactly today's behaviour.
 */
import { useEffect, useState } from 'react';
import {
  EntitlementConfig,
  ResolvedEntitlements,
  emptyEntitlementConfig,
  normalizeEntitlementConfig,
  resolveEntitlements,
} from './entitlements.js';
import { authFetch } from './authClient.js';
import type { AuditEntry } from './entitlementReview.js';
import type { SubscriptionAction } from './subscriptionLedger.js';

const CACHE_PREFIX = 'gym_entitlements_v1:';

export interface MemberEntitlementsState {
  entitlements: ResolvedEntitlements;
  /** True while the first server answer for this session is in flight. */
  loading: boolean;
  /** Where the current answer came from. `cache` and `fallback` are display-only. */
  source: 'server' | 'cache' | 'fallback';
  usage: { usedToday: number; remaining: number | null; day: string } | null;
  refresh: () => void;
}

export const LEGACY_RESOLVED: ResolvedEntitlements = resolveEntitlements(
  emptyEntitlementConfig(),
  null
);

export function readCachedEntitlements(username: string): ResolvedEntitlements | null {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${(username || '').trim().toLowerCase()}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.bot || !parsed.themes) return null;
    return parsed as ResolvedEntitlements;
  } catch {
    return null;
  }
}

function cacheEntitlements(username: string, value: ResolvedEntitlements) {
  try {
    localStorage.setItem(`${CACHE_PREFIX}${(username || '').trim().toLowerCase()}`, JSON.stringify(value));
  } catch {
    // A private-mode browser can refuse storage; the answer still applies this session.
  }
}

export interface FetchEntitlementsResult {
  entitlements: ResolvedEntitlements;
  usage: MemberEntitlementsState['usage'];
  source: 'server' | 'cache' | 'fallback';
}

/** One server call, with the cache and the legacy package behind it. */
export async function fetchMyEntitlements(username: string): Promise<FetchEntitlementsResult> {
  try {
    const res = await authFetch('/api/entitlements/me', { method: 'GET' });
    if (res.ok) {
      const json: any = await res.json();
      if (json?.success && json.entitlements?.bot && json.entitlements?.themes) {
        cacheEntitlements(username, json.entitlements);
        return { entitlements: json.entitlements, usage: json.usage || null, source: 'server' };
      }
    }
  } catch {
    // fall through to the cache
  }
  const cached = readCachedEntitlements(username);
  if (cached) return { entitlements: cached, usage: null, source: 'cache' };
  return { entitlements: LEGACY_RESOLVED, usage: null, source: 'fallback' };
}

/**
 * Re-ask when the member comes back to the tab, so a package that narrowed while the tab
 * was open lands on the next look instead of waiting for a reload. Focus and visibility
 * only: no polling, and a burst of events is collapsed by a short floor so a quick
 * alt-tab does not fire three requests.
 *
 * Exported and dependency-free so it can be tested without a browser.
 */
export const ENTITLEMENT_REFRESH_FLOOR_MS = 5000;

export interface EntitlementRefreshTarget {
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

export function installEntitlementRefresh(
  onRefresh: () => void,
  env: {
    win?: EntitlementRefreshTarget;
    doc?: (EntitlementRefreshTarget & { visibilityState?: string }) | null;
    now?: () => number;
  } = {}
): () => void {
  const win = env.win || (typeof window !== 'undefined' ? (window as any) : null);
  const doc = env.doc !== undefined ? env.doc : typeof document !== 'undefined' ? (document as any) : null;
  const now = env.now || (() => Date.now());
  if (!win && !doc) return () => {};
  let last = 0;

  const fire = () => {
    // A hidden tab is not "the member looking": visibilitychange fires for both edges.
    if (doc && doc.visibilityState === 'hidden') return;
    const at = now();
    if (at - last < ENTITLEMENT_REFRESH_FLOOR_MS) return;
    last = at;
    onRefresh();
  };

  win?.addEventListener('focus', fire);
  doc?.addEventListener('visibilitychange', fire);
  return () => {
    win?.removeEventListener('focus', fire);
    doc?.removeEventListener('visibilitychange', fire);
  };
}

/** Member shell hook. Re-asks whenever the account changes, and when the tab is looked at again. */
export function useMemberEntitlements(username: string | null | undefined): MemberEntitlementsState {
  const key = (username || '').trim().toLowerCase();
  const cached = key ? readCachedEntitlements(key) : null;
  const [entitlements, setEntitlements] = useState<ResolvedEntitlements>(cached || LEGACY_RESOLVED);
  const [source, setSource] = useState<MemberEntitlementsState['source']>(cached ? 'cache' : 'fallback');
  const [usage, setUsage] = useState<MemberEntitlementsState['usage']>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(key));
  const [nonce, setNonce] = useState(0);
  // A refresh should not flash the "loading" state over an answer already on screen.
  const hasLoaded = useState({ current: false })[0] as { current: boolean };

  useEffect(() => {
    let alive = true;
    if (!key) {
      setEntitlements(LEGACY_RESOLVED);
      setSource('fallback');
      setLoading(false);
      return () => {
        alive = false;
      };
    }
    if (!hasLoaded.current) setLoading(true);
    fetchMyEntitlements(key)
      .then((result) => {
        if (!alive) return;
        setEntitlements(result.entitlements);
        setUsage(result.usage);
        setSource(result.source);
      })
      .finally(() => {
        if (!alive) return;
        hasLoaded.current = true;
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [key, nonce]);

  // Focus and visibility only, no polling. Uninstalled when the account changes.
  useEffect(() => {
    if (!key) return;
    return installEntitlementRefresh(() => setNonce((n) => n + 1));
  }, [key]);

  return {
    entitlements,
    loading,
    source,
    usage,
    refresh: () => setNonce((n) => n + 1),
  };
}

// ---------- admin panel ----------

export interface AdminConfigResult {
  success: boolean;
  config?: EntitlementConfig;
  degraded?: boolean;
  error?: string;
}

export async function loadAdminEntitlementConfig(): Promise<AdminConfigResult> {
  try {
    const res = await authFetch('/api/admin/entitlements', { method: 'GET' });
    const json: any = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      return { success: false, error: json?.error || `Server error (${res.status})` };
    }
    return {
      success: true,
      config: normalizeEntitlementConfig(json.config),
      degraded: Boolean(json.degraded),
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Could not reach the server' };
  }
}

export interface AdminReviewResult {
  success: boolean;
  config?: EntitlementConfig;
  log?: AuditEntry[];
  now?: string;
  degraded?: boolean;
  error?: string;
}

/**
 * The review screen's read: the stored config plus the entitlement lines from the
 * activity log. Read-only: there is no save on this path.
 */
export async function loadAdminEntitlementReview(): Promise<AdminReviewResult> {
  try {
    const res = await authFetch('/api/admin/entitlements/review', { method: 'GET' });
    const json: any = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      return { success: false, error: json?.error || `Server error (${res.status})` };
    }
    return {
      success: true,
      config: normalizeEntitlementConfig(json.config),
      log: Array.isArray(json.log) ? (json.log as AuditEntry[]) : [],
      now: typeof json.now === 'string' ? json.now : undefined,
      degraded: Boolean(json.degraded),
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Could not reach the server' };
  }
}

/**
 * Remove one line from the packages change history.
 *
 * The server checks the session is an admin and that the line is one of the entitlement
 * audit lines, so this cannot reach a security or sign-in entry. The panel re-reads the
 * list afterwards instead of dropping the row locally.
 */
export async function deleteAdminAuditEntry(id: string): Promise<{ success: boolean; error?: string }> {
  try {
    const res = await authFetch('/api/admin/entitlements/review', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    const json: any = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      return { success: false, error: json?.error || `Server error (${res.status})` };
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Could not reach the server' };
  }
}

export async function saveAdminEntitlementConfig(
  config: EntitlementConfig
): Promise<AdminConfigResult> {
  try {
    const res = await authFetch('/api/admin/entitlements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ config }),
    });
    const json: any = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      return { success: false, error: json?.error || `Server error (${res.status})` };
    }
    return { success: true, config: normalizeEntitlementConfig(json.config) };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Could not reach the server' };
  }
}

export interface AdminSubscriptionResult {
  success: boolean;
  config?: EntitlementConfig;
  error?: string;
}

/**
 * The ledger's one write. The body names the member and the action only: the dates,
 * the actor and the resulting state are decided on the server, and the answer is the
 * whole saved config, so the panel renders what the server stored rather than what it
 * hoped it stored.
 */
export async function postAdminSubscriptionAction(
  username: string,
  action: SubscriptionAction,
  options: { months?: number; reason?: string } = {}
): Promise<AdminSubscriptionResult> {
  try {
    const res = await authFetch('/api/admin/entitlements/subscription', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, action, months: options.months, reason: options.reason }),
    });
    const json: any = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      return { success: false, error: json?.error || `Server error (${res.status})` };
    }
    return { success: true, config: normalizeEntitlementConfig(json.config) };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Could not reach the server' };
  }
}
