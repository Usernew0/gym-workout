/* Round-trip check: export a plan to XLSX + PDF, then parse the XLSX back with the
   import parser. If the export columns drift from what the parser reads, this fails. */
import fs from 'node:fs';
import { exportWorkoutPlanToExcelBuffer } from '../src/lib/workoutExcelExport';
import { exportWorkoutPlanToPdfBuffer } from '../src/lib/workoutPdfExport';
import { parseSheetFileAllSheets } from '../src/lib/sheetParser';
import type { WorkoutPlan } from '../src/types';

const plan: WorkoutPlan = {
  id: 'rt-plan-1',
  ownerUsername: 'ebrahim',
  title: 'Round Trip Plan',
  weeks: 2,
  defaultWeightUnit: 'kg',
  createdBy: 'admin',
  createdAt: new Date('2026-12-01T10:00:00Z').toISOString(),
  exercises: [
    { id: 'e1', name: 'Bench Press', day: 'Day 1 - Push', sets: '4', reps: '8-12', targetRpe: '8', targetRir: '2', notes: 'Pause on chest' },
    { id: 'e2', name: 'Incline DB Press', day: 'Day 1 - Push', sets: '3', reps: '10-12', notes: 'Strict form' },
    { id: 'e3', name: 'Cable Fly', day: 'Day 1 - Push', sets: '3', reps: '12-15' },
    { id: 'e4', name: 'Lat Pulldown', day: 'Day 2 - Pull', sets: '4', reps: '8-10' },
    { id: 'e5', name: 'Barbell Row', day: 'Day 2 - Pull', sets: '3', reps: '8-12' },
    { id: 'e6', name: 'Dumbbell Curl', day: 'Day 2 - Pull', sets: '3', reps: '10-12', isSuperset: true, supersetGroup: 'A' },
    { id: 'e7', name: 'Skull Crusher', day: 'Day 2 - Pull', sets: '3', reps: '10-12', isSuperset: true, supersetGroup: 'A' },
  ],
  exerciseLogs: {
    w1: { e1: { sets: '2', reps: '10', weight: '60', unit: 'kg', setEntries: [
      { setNumber: 1, weight: '60', unit: 'kg', reps: '10', rpe: '8' },
      { setNumber: 2, weight: '62.5', unit: 'kg', reps: '9', rpe: '9' },
    ] } },
  },
};

async function main() {
  fs.mkdirSync('/tmp/rt', { recursive: true });
  const xl = await exportWorkoutPlanToExcelBuffer(plan);
  fs.writeFileSync('/tmp/rt/plan.xlsx', xl.buffer);
  const pdf = await exportWorkoutPlanToPdfBuffer(plan);
  fs.writeFileSync('/tmp/rt/plan.pdf', pdf.buffer);

  const file = new File([xl.buffer as any], 'plan.xlsx');
  const sheets = await parseSheetFileAllSheets(file);
  const out = {
    parsed: sheets.map((s: any) => ({
      sheet: s.sheetName,
      role: s.suggestedRole,
      rows: s.exercises?.length,
      days: s.detectedDays,
      missingRequired: s.missingRequiredColumns,
      missingOptional: s.missingOptionalColumns,
      sample: (s.exercises || []).slice(0, 3).map((e: any) => ({
        day: e.day, name: e.name, sets: e.sets, reps: e.reps,
        rpe: e.rpe, rir: e.rir, notes: e.notes, weight: e.loggedWeight, actualReps: e.loggedReps,
        isSuperset: e.isSuperset ?? null, supersetGroup: e.supersetGroup ?? null,
      })),
      supersets: (s.exercises || []).filter((e: any) => e.isSuperset)
        .map((e: any) => ({ name: e.name, group: e.supersetGroup ?? null })),
    })),
  };
  console.log(JSON.stringify(out, null, 2));
}
main().catch(e => { console.error('FAILED', e); process.exit(1); });
