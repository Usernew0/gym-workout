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
} from './entitlements';
import { authFetch } from './authClient';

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

/** Member shell hook. Re-asks whenever the account changes. */
export function useMemberEntitlements(username: string | null | undefined): MemberEntitlementsState {
  const key = (username || '').trim().toLowerCase();
  const cached = key ? readCachedEntitlements(key) : null;
  const [entitlements, setEntitlements] = useState<ResolvedEntitlements>(cached || LEGACY_RESOLVED);
  const [source, setSource] = useState<MemberEntitlementsState['source']>(cached ? 'cache' : 'fallback');
  const [usage, setUsage] = useState<MemberEntitlementsState['usage']>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(key));
  const [nonce, setNonce] = useState(0);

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
    setLoading(true);
    fetchMyEntitlements(key)
      .then((result) => {
        if (!alive) return;
        setEntitlements(result.entitlements);
        setUsage(result.usage);
        setSource(result.source);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [key, nonce]);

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
