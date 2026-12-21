/**
 * The order of the admin panel's section nav, kept for one admin in this browser.
 *
 * Why here and not in the database: the panel has more than one admin, and the only thing
 * it shares between them is the single `adminSettings` document that holds the admin list
 * itself. An order written there would be one order for everybody, so one admin's drag
 * would rearrange another admin's screen. There is no per-admin preference store to write
 * to, so the order lives in this browser, keyed by the admin's own username: his drags
 * never leave his browser, and a second admin signing in on the same machine reads their
 * own key and keeps the original order until they drag something themselves.
 *
 * Nothing here changes which sections exist or what they do; it only says what order the
 * same fourteen sections are listed in.
 */

export const ADMIN_NAV_ORDER_PREFIX = 'gymworkout_admin_nav_order_';

/** The storage key for one admin. A missing username still gets a stable key of its own. */
export function adminNavOrderKey(admin: string): string {
  return `${ADMIN_NAV_ORDER_PREFIX}${(admin || 'admin').trim().toLowerCase()}`;
}

/**
 * The order this admin saved, as a full list of the sections that exist today.
 *
 * A stored list is a hint, never a contract: ids that no longer exist are dropped, repeats
 * are dropped, and a section added since the drag is appended at the end rather than
 * disappearing. Returns null when this admin has never dragged anything, which is the
 * original order.
 */
export function readStoredNavOrder(admin: string, defaultOrder: string[]): string[] | null {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(adminNavOrderKey(admin));
  } catch {
    return null; // a private-mode browser can refuse storage; the default order still shows
  }
  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null; // a corrupt entry is the same as no entry
  }
  if (!Array.isArray(parsed)) return null;

  const known = new Set(defaultOrder);
  const kept: string[] = [];
  for (const id of parsed) {
    if (typeof id !== 'string' || !known.has(id) || kept.includes(id)) continue;
    kept.push(id);
  }
  if (kept.length === 0) return null;
  for (const id of defaultOrder) {
    if (!kept.includes(id)) kept.push(id);
  }
  return kept;
}

/** Save this admin's order. A storage failure leaves the order in place for this session. */
export function storeNavOrder(admin: string, order: string[]): void {
  try {
    localStorage.setItem(adminNavOrderKey(admin), JSON.stringify(order));
  } catch {
    // Nothing to do: the order the admin just set is still the one on screen.
  }
}

/** Forget this admin's order, so the next read is the original one. */
export function clearStoredNavOrder(admin: string): void {
  try {
    localStorage.removeItem(adminNavOrderKey(admin));
  } catch {
    // Same as above: the panel has already been put back to the original order.
  }
}

/** The sections in the given order, then any section the order did not name. */
export function orderSections<T extends { id: string }>(sections: T[], order: string[]): T[] {
  const byId = new Map(sections.map((section) => [section.id, section]));
  const ordered: T[] = [];
  for (const id of order) {
    const section = byId.get(id);
    if (section) {
      ordered.push(section);
      byId.delete(id);
    }
  }
  for (const section of sections) {
    if (byId.has(section.id)) ordered.push(section);
  }
  return ordered;
}

/** The order with one section moved to a new index. Out-of-range moves change nothing. */
export function moveSection(order: string[], id: string, toIndex: number): string[] {
  const from = order.indexOf(id);
  if (from < 0 || toIndex < 0 || toIndex >= order.length || from === toIndex) return order;
  const next = order.slice();
  next.splice(from, 1);
  next.splice(toIndex, 0, id);
  return next;
}

/** Whether this order is still the original one. */
export function isDefaultOrder(order: string[], defaultOrder: string[]): boolean {
  return order.length === defaultOrder.length && order.every((id, index) => id === defaultOrder[index]);
}
