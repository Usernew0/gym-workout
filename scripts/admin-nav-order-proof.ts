/**
 * The admin panel's section order, held to the three promises it makes.
 *
 * The order is the admin's own and lives in his browser (see src/components/admin/navOrder.ts
 * for why it is not in the shared settings document). These checks cover what the module has
 * to get right on its own: a second admin never reads his order, a section that no longer
 * exists cannot sit in the list, a section added later cannot vanish from it, and moving one
 * section never changes how many there are.
 */
import { strings } from '../src/lib/i18n';
import {
  ADMIN_NAV_ORDER_PREFIX,
  adminNavOrderKey,
  readStoredNavOrder,
  storeNavOrder,
  clearStoredNavOrder,
  orderSections,
  moveSection,
  isDefaultOrder,
} from '../src/components/admin/navOrder';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};

// The panel has no localStorage in a proof run, so stand one up with the same contract.
const store = new Map<string, string>();
const stub = {
  getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
  setItem: (key: string, value: string) => void store.set(key, String(value)),
  removeItem: (key: string) => void store.delete(key),
};
(globalThis as any).localStorage = stub;

// The fourteen sections, in the order the panel ships them.
const DEFAULT = [
  'workout_plans_section',
  'users_section',
  'activity_logs_section',
  'security_threats_section',
  'security_favicon_section',
  'exercise_mapping_section',
  'catalogue_section',
  'packages_section',
  'telegram_alerts_section',
  'credentials_section',
  'db_diagnostics_section',
  'test_report_section',
  'seo_section',
  'db_copy_section',
];

// ---------- one key per admin ----------
check('the key carries the admin, not the panel', adminNavOrderKey('ebrahim').endsWith('ebrahim'));
check('the key is the same for the same admin in any case', adminNavOrderKey('Ebrahim') === adminNavOrderKey('ebrahim'));
check('two admins never share a key', adminNavOrderKey('ebrahim') !== adminNavOrderKey('sara'));
check('a missing username still gets a stable key', adminNavOrderKey('') === `${ADMIN_NAV_ORDER_PREFIX}admin`);
check('the key is namespaced for this panel', adminNavOrderKey('x').startsWith(ADMIN_NAV_ORDER_PREFIX));

// ---------- never dragged: the original order ----------
check('an admin who never dragged reads no order', readStoredNavOrder('ebrahim', DEFAULT) === null);

// ---------- a saved order comes back ----------
const swapped = ['users_section', 'workout_plans_section', ...DEFAULT.slice(2)];
storeNavOrder('ebrahim', swapped);
const readBack = readStoredNavOrder('ebrahim', DEFAULT);
check('his order comes back', JSON.stringify(readBack) === JSON.stringify(swapped), readBack);
check('a second admin on the same browser still reads none', readStoredNavOrder('sara', DEFAULT) === null);
check('the order is stored under his own key only', store.has(adminNavOrderKey('ebrahim')) && !store.has(adminNavOrderKey('sara')));

// ---------- a stored list is a hint, not a contract ----------
stub.setItem(
  adminNavOrderKey('ebrahim'),
  JSON.stringify(['users_section', 'users_section', 'gone_section', 42, 'workout_plans_section']),
);
const repaired = readStoredNavOrder('ebrahim', DEFAULT);
check('a repeat is dropped once', repaired?.filter((id) => id === 'users_section').length === 1, repaired);
check('a section that no longer exists is dropped', !repaired?.includes('gone_section'));
check('a value that is not an id is dropped', repaired?.every((id) => typeof id === 'string'));
check('every section that exists is still listed', repaired?.length === DEFAULT.length, repaired?.length);
check('a section the stored order never named is appended', repaired?.[2] === 'activity_logs_section', repaired?.[2]);

stub.setItem(adminNavOrderKey('ebrahim'), 'not json at all');
check('a corrupt entry is the same as none', readStoredNavOrder('ebrahim', DEFAULT) === null);
stub.setItem(adminNavOrderKey('ebrahim'), JSON.stringify({ order: DEFAULT }));
check('an object is not an order', readStoredNavOrder('ebrahim', DEFAULT) === null);
stub.setItem(adminNavOrderKey('ebrahim'), JSON.stringify(['gone_section']));
check('an order of nothing but unknown ids is none', readStoredNavOrder('ebrahim', DEFAULT) === null);

// ---------- moving one section ----------
const movedDown = moveSection(DEFAULT, 'workout_plans_section', 1);
check('a section moves one place down', movedDown[0] === 'users_section' && movedDown[1] === 'workout_plans_section');
check('a move never changes how many sections there are', movedDown.length === DEFAULT.length);
check('a move never drops a section', DEFAULT.every((id) => movedDown.includes(id)));
check('a move never repeats a section', new Set(movedDown).size === movedDown.length);
check('moving to its own place changes nothing', moveSection(DEFAULT, 'users_section', 1) === DEFAULT);
check('moving past the top changes nothing', moveSection(DEFAULT, 'users_section', -1) === DEFAULT);
check('moving past the bottom changes nothing', moveSection(DEFAULT, 'users_section', DEFAULT.length) === DEFAULT);
check('an id that is not in the list changes nothing', moveSection(DEFAULT, 'gone_section', 3) === DEFAULT);
check('the last section can move to the top', moveSection(DEFAULT, 'db_copy_section', 0)[0] === 'db_copy_section');
check('the move does not mutate the list it was given', DEFAULT[0] === 'workout_plans_section');

// ---------- rendering the order ----------
const sections = DEFAULT.map((id) => ({ id, label: id }));
const rendered = orderSections(sections, swapped);
check('the sections render in the saved order', rendered.map((s) => s.id).join() === swapped.join());
check('every section still renders', rendered.length === sections.length);
check('a section the order never named still renders', orderSections(sections, ['users_section']).length === sections.length);
check(
  'the section a list did not name keeps its own place at the end',
  orderSections(sections, ['users_section']).at(-1)?.id === 'db_copy_section',
);
check('the order is not applied by mutating the input', sections[0].id === 'workout_plans_section');

// ---------- restoring ----------
storeNavOrder('ebrahim', swapped);
clearStoredNavOrder('ebrahim');
check('restoring forgets his order', readStoredNavOrder('ebrahim', DEFAULT) === null);
check('restoring leaves the other admin alone', (storeNavOrder('sara', swapped), clearStoredNavOrder('ebrahim'), readStoredNavOrder('sara', DEFAULT) !== null));

check('the shipped order is the default order', isDefaultOrder(DEFAULT, DEFAULT));
check('a dragged order is not the default order', !isDefaultOrder(swapped, DEFAULT));
check('a short order is not the default order', !isDefaultOrder(DEFAULT.slice(0, 5), DEFAULT));

// ---------- the panel's own labels ----------
for (const key of [
  'admin.nav.order',
  'admin.nav.restoreOrder',
  'admin.nav.restoreTip',
  'admin.nav.reorder',
  'admin.nav.reorderTip',
  'admin.nav.movedTo',
  'admin.nav.restored',
]) {
  check(`${key} is written in both languages`, Boolean(strings[key]?.en) && Boolean(strings[key]?.ar));
}

if (failures.length) {
  console.error(`admin-nav-order-proof: ${passed} passed, ${failures.length} failed`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log(`admin-nav-order-proof: ${passed} checks passed`);
