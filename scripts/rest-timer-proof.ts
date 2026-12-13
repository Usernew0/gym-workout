/**
 * Proof run for the automatic rest timer's data (A2).
 *
 *   npx tsx scripts/rest-timer-proof.ts
 *
 * The timer itself is a UI behaviour; what can be proven here is the part that breaks
 * quietly: the rest cell a sheet writes, the seconds it means, and the export -> re-import
 * round trip that must not lose it. Fixtures only, no network.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { exportWorkoutPlanToExcelBuffer } from '../src/lib/workoutExcelExport';
import { parseRestSeconds, parseSheetFile } from '../src/lib/sheetParser';
import { planColumns } from '../src/lib/exportContract';
import type { WorkoutPlan } from '../src/types';

let passed = 0;
const failures: string[] = [];
function check(label: string, condition: boolean, detail?: unknown) {
  if (condition) { passed += 1; return; }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
}
const eq = (label: string, actual: unknown, expected: unknown) =>
  check(label, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });

// ---------------------------------------------------------------- what a cell means
eq('a plain number is seconds', parseRestSeconds('90'), 90);
eq('a seconds suffix is accepted', parseRestSeconds('90s'), 90);
eq('a clock cell is minutes and seconds', parseRestSeconds('1:30'), 90);
eq('a minutes cell is converted', parseRestSeconds('2 min'), 120);
eq('a decimal minute is rounded to seconds', parseRestSeconds('1.5 min'), 90);
eq('Arabic-Indic digits are read', parseRestSeconds('٩٠'), 90);
eq('an Arabic minute word is read', parseRestSeconds('دقيقتين'), null);
eq('an empty cell means no rest set', parseRestSeconds(''), null);
eq('a cell that says nothing usable returns null, never a guess', parseRestSeconds('as needed'), null);

// ---------------------------------------------------------------- the contract
const columns = planColumns({ weeks: 1, unit: 'kg', hasRpe: false, hasRir: false });
const restColumn = columns.find((column) => column.key === 'rest');
check('the export contract carries a rest column', Boolean(restColumn));
eq('the rest header the parser must recognize', restColumn?.en, 'Rest (s)');
eq('the rest header in Arabic', restColumn?.ar, 'الراحة (ث)');

// ---------------------------------------------------------------- round trip
const NOW = '2026-12-13T10:00:00+02:00';
const plan: WorkoutPlan = {
  id: 'plan-rest', ownerUsername: 'member', title: 'Rest Round Trip', weeks: 1,
  exercises: [
    { id: 'r1', name: 'Barbell Bench Press', day: 'Push', sets: '3', reps: '8', restSeconds: 120 },
    { id: 'r2', name: 'Cable Lateral Raise', day: 'Push', sets: '3', reps: '15' },
  ],
  createdBy: 'coach', createdAt: NOW,
};

const exported = await exportWorkoutPlanToExcelBuffer(plan);
const rows = await parseSheetFile(new File([exported.buffer], exported.filename)) as Array<{ name?: string; rest?: string }>;
const bench = rows.find((row) => (row.name || '').includes('Barbell Bench Press'));
const lateral = rows.find((row) => (row.name || '').includes('Cable Lateral Raise'));

eq('the rest survives export and re-import', parseRestSeconds(bench?.rest), 120);
eq('an exercise with no rest exports an empty cell, not a zero',
  (lateral?.rest || '').trim(), '');
eq('and re-imports with no rest at all', parseRestSeconds(lateral?.rest), null);

// ---------------------------------------------------------------- report
const OUT_DIR = resolve(process.cwd(), 'tmp/rest-timer-proof');
mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(resolve(OUT_DIR, 'report.json'), JSON.stringify({
  passed, failures,
  restColumn,
  roundTrip: { bench: bench?.rest ?? null, lateral: lateral?.rest ?? null },
}, null, 2));

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
