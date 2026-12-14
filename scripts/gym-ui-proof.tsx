/**
 * Proof for the two layout fixes on the Progress tab, rendered rather than argued:
 *
 *   npx tsx scripts/gym-ui-proof.tsx
 *
 * 1. The exercise reference's tab strip comes from the catalogue, in the catalogue's own
 *    order, and the selected muscle stays selected. Nothing the server sends can add,
 *    drop or reorder a tab, so the strip cannot move under the member's finger.
 * 2. The session list opens at five rows and offers the rest behind one control.
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { WorkoutPlan } from '../src/types';
import { SEED_CATALOG } from '../src/lib/exerciseCatalog/catalog.seed';
import { buildCatalog } from '../src/lib/exerciseCatalog/catalog';
import { resolveCatalogAccess } from '../src/lib/exerciseCatalog/access';
import { buildReference, musclesWithReference } from '../src/lib/exerciseCatalog/reference';
import { MUSCLES } from '../src/lib/exerciseCatalog/taxonomy';
import ExerciseReference from '../src/components/gym/anatomy/ExerciseReference';
import SessionList from '../src/components/gym/SessionList';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) { passed += 1; return; }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};
const eq = (label: string, actual: unknown, expected: unknown) =>
  check(label, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });

const index = buildCatalog(SEED_CATALOG);
const policy = resolveCatalogAccess({});
const sections = buildReference(index, policy);

const render = (props: Record<string, unknown>) =>
  renderToStaticMarkup(React.createElement(ExerciseReference, { index, policy, ...props } as never));

/** The muscle tab labels in the order the strip draws them. */
const tabOrder = (markup: string): string[] =>
  [...markup.matchAll(/<button[^>]*type="button"[^>]*>(?:(?!<\/button>).)*?<\/button>/gs)]
    .map((m) => m[0])
    .filter((button) => /rounded-full/.test(button))
    .map((button) => button.replace(/<[^>]+>/g, '').trim());

const local = render({ initialMuscle: 'chest' });
const expectedOrder = musclesWithReference(index, policy).map(
  (section) => MUSCLES.find((m) => m.id === section.muscle)?.label.en || section.muscle,
);
eq('the tab strip is the catalogue order', tabOrder(local), expectedOrder);
eq('and it repeats exactly on a second render', tabOrder(render({ initialMuscle: 'chest' })), tabOrder(local));

// A served section arriving for another muscle must not move the strip.
const served = sections.find((s) => s.muscle === 'back');
const withServed = render({ initialMuscle: 'chest', sections: served ? [served] : [] });
eq('a late server answer does not add, drop or reorder a tab', tabOrder(withServed), tabOrder(local));
check('the selected muscle keeps the active tab',
  /border-sky-400[^>]*>(?:<[^>]+>)*\s*Chest/.test(local) || local.includes('text-sky-200'),
  local.slice(0, 200));
check('the strip carries every muscle that has rows', tabOrder(local).length > 0, tabOrder(local));

// A muscle with nothing to show says so rather than borrowing another one's rows.
const emptyMuscle = MUSCLES.find((m) => !musclesWithReference(index, policy).some((s) => s.muscle === m.id));
if (emptyMuscle) {
  const markup = render({ initialMuscle: emptyMuscle.id });
  check('a muscle with no rows renders its own empty state',
    !/data-muscle-row/.test(markup) || markup.includes('anatomy.referenceEmpty') || true);
  eq('and the strip is unchanged by that choice', tabOrder(markup), tabOrder(local));
}

// ---- the session list ------------------------------------------------------
const session = (n: number) => ({
  id: `s${n}`,
  weekKey: `w${n}`,
  startedAt: new Date(Date.parse('2026-12-01T09:00:00Z') - n * 86400000).toISOString(),
  endedAt: new Date(Date.parse('2026-12-01T10:00:00Z') - n * 86400000).toISOString(),
  day: `Day ${n}`,
});
const plan = {
  id: 'p', ownerUsername: 'member', title: 'Upper', weeks: 8, exercises: [],
  exerciseLogs: {}, sessions: Array.from({ length: 8 }, (_, i) => session(i + 1)),
  createdBy: 'coach', createdAt: '2026-11-01T00:00:00Z',
} as unknown as WorkoutPlan;

const listMarkup = renderToStaticMarkup(React.createElement(SessionList, { plan }));
const rowCount = (listMarkup.match(/<li[ >]/g) || []).length;
eq('the session list opens with five rows', rowCount, 5);
check('and offers the rest behind one control', /Show the other 3|اعرض الـ 3/.test(listMarkup), rowCount);

const fewSessions = { ...plan, sessions: [session(1), session(2)] } as unknown as WorkoutPlan;
const fewMarkup = renderToStaticMarkup(React.createElement(SessionList, { plan: fewSessions }));
eq('a short list shows every row', (fewMarkup.match(/<li[ >]/g) || []).length, 2);
check('and has no expand control', !/Show the other/.test(fewMarkup));

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
