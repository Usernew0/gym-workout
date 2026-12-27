/**
 * Preview stub for the entitlements client.
 *
 * The screenshot harness renders the real member shell with stubbed data services.
 * This stub answers the same call the shell makes, from `window.__PREVIEW_SCENARIO`
 * (`entitlementsConfig` + `username`) instead of the server, so a proof run can show
 * a member on a limited package without a backend.
 */
import {
  emptyEntitlementConfig,
  normalizeEntitlementConfig,
  resolveEntitlements,
} from '../../../src/lib/entitlements';

const scenario = (globalThis as any).__PREVIEW_SCENARIO || {};

export const LEGACY_RESOLVED = resolveEntitlements(emptyEntitlementConfig(), null);

function resolved() {
  if (!scenario.entitlementsConfig) return LEGACY_RESOLVED;
  const config = normalizeEntitlementConfig(scenario.entitlementsConfig);
  return resolveEntitlements(config, scenario.username || 'instinct');
}

export function readCachedEntitlements() {
  return null;
}

export async function fetchMyEntitlements() {
  return { entitlements: resolved(), usage: null, source: 'server' as const };
}

export function useMemberEntitlements() {
  return {
    entitlements: resolved(),
    loading: false,
    source: 'server' as const,
    usage: null,
    refresh: () => {},
  };
}

export async function loadAdminEntitlementConfig() {
  return {
    success: true,
    config: normalizeEntitlementConfig(scenario.entitlementsConfig || emptyEntitlementConfig()),
    degraded: false,
  };
}

export async function saveAdminEntitlementConfig(config: any) {
  return { success: true, config: normalizeEntitlementConfig(config) };
}

export async function loadAdminEntitlementReview() {
  return {
    success: true,
    config: normalizeEntitlementConfig(scenario.entitlementsConfig || emptyEntitlementConfig()),
    log: [],
  };
}

export async function postAdminSubscriptionAction() {
  return { success: true };
}

export async function deleteAdminAuditEntry() {
  return { success: true };
}
