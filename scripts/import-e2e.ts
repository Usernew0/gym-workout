/* End-to-end import proof against a LOCAL Firestore emulator (never a real project).
   Parses sheets, builds plans with the app's own builder, saves with the app's own
   saveWorkoutPlanDoc, reads the documents back, and cleans up after itself. */
process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8090';

import ExcelJS from 'exceljs';

const ROWS: string[][] = [
  ['Day 1 - Push', 'Bench Press', '4', '8-12', '60', '8', '2', 'Pause on chest', 'https://youtu.be/aaa'],
  ['Day 1 - Push', 'Incline DB Press', '3', '10-12', '24', '9', '1', 'Strict form', ''],
  ['Day 1 - Push', 'Cable Fly', '3', '12-15', '15', '', '', '', ''],
  ['Day 2 - Pull', 'Lat Pulldown', '4', '8-10', '50', '8', '2', 'Slow eccentric', ''],
  ['Day 2 - Pull', 'Barbell Row', '3', '8-12', '40', '', '', '', ''],
];
const HEAD = ['Day', 'Exercises', 'Sets', 'Reps', 'Weight', 'RPE', 'RIR', 'Notes', 'Video'];
const pick = (order: number[]) => [order.map(i => HEAD[i]), ...ROWS.map(r => order.map(i => r[i]))];

function sheet(rows: any[][], name = 'Workout Sheet') {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(name);
  rows.forEach(r => ws.addRow(r));
  return wb;
}
async function toFile(wb: ExcelJS.Workbook, filename: string) {
  const buf = await wb.xlsx.writeBuffer();
  return new File([new Uint8Array(buf as ArrayBuffer)], filename);
}

async function main() {
  const { parseSheetFileAllSheets } = await import('../src/lib/sheetParser.js');
  const { buildWorkoutPlan, saveWorkoutPlanDoc } = await import('../src/lib/gymService.js');
  const { db } = await import('../src/lib/firebase.js');
  const { collection, getDocs, deleteDoc, doc, setDoc } = await import('firebase/firestore');

  const cases: Array<{ id: string; title: string; wb: ExcelJS.Workbook; expectExercises: number }> = [
    { id: 'A', title: 'E2E A documented order', wb: sheet(pick([0,1,2,3,4,5,6,7,8])), expectExercises: 5 },
    { id: 'B', title: 'E2E B shuffled order', wb: sheet(pick([8,7,6,5,4,3,2,1,0])), expectExercises: 5 },
    { id: 'E', title: 'E2E E extra columns', wb: sheet([['Day','Notes from coach','Exercises','Rest','Sets','Reps','Weight'],
        ...ROWS.map(r => [r[0], r[7], r[1], '90s', r[2], r[3], r[4]])]), expectExercises: 5 },
    { id: 'I', title: 'E2E I arabic headers', wb: sheet([['اليوم','التمارين','المجموعات','التكرارات','الوزن','ملاحظات'],
        ...ROWS.map(r => [r[0], r[1], r[2], r[3], r[4], r[7]])]), expectExercises: 5 },
  ];

  const results: any[] = [];
  const writtenIds: string[] = [];

  for (const c of cases) {
    const file = await toFile(c.wb, `${c.id}.xlsx`);
    const sheets = await parseSheetFileAllSheets(file);
    const workoutSheet = sheets.find((s: any) => s.suggestedRole === 'workout');
    if (!workoutSheet) { results.push({ case: c.id, saved: false, error: 'no workout sheet detected' }); continue; }
    const plan = buildWorkoutPlan({
      ownerUsername: 'e2e_member',
      title: c.title,
      weeks: 2,
      exercises: workoutSheet.exercises,
      createdBy: 'e2e_admin',
      assignedByAdmin: true,
      sourceFileName: `${c.id}.xlsx`,
      importSheetData: true,
    });
    plan.id = `e2e_${c.id}`;
    await saveWorkoutPlanDoc(plan);
    writtenIds.push(plan.id);
    results.push({
      case: c.id,
      parsedRows: workoutSheet.exercises.length,
      savedExercises: plan.exercises.length,
      expected: c.expectExercises,
      names: plan.exercises.map((e: any) => e.name),
    });
  }

  // Update path: save case A a second time with the same id, as "update existing plan".
  const aFile = await toFile(cases[0].wb, 'A-again.xlsx');
  const aSheets = await parseSheetFileAllSheets(aFile);
  const aSheet = aSheets.find((s: any) => s.suggestedRole === 'workout');
  const aPlan = buildWorkoutPlan({
    ownerUsername: 'e2e_member', title: cases[0].title, weeks: 2,
    exercises: aSheet.exercises, createdBy: 'e2e_admin', sourceFileName: 'A-again.xlsx', importSheetData: true,
  });
  aPlan.id = 'e2e_A';
  await saveWorkoutPlanDoc(aPlan);

  // Read everything back from the emulator.
  const snap = await getDocs(collection(db, 'workoutPlans'));
  const docs = snap.docs.map(d => ({ id: d.id, exercises: (d.data() as any).exercises?.length ?? -1, title: (d.data() as any).title }));
  const aDocs = docs.filter(d => d.id === 'e2e_A');

  const out = {
    cases: results,
    savedDocCount: docs.length,
    docs,
    updateCreatedDuplicate: aDocs.length > 1,
  };

  // Cleanup: remove everything this test wrote.
  for (const id of writtenIds) await deleteDoc(doc(db, 'workoutPlans', id));
  const after = await getDocs(collection(db, 'workoutPlans'));
  console.log(JSON.stringify({ ...out, docsAfterCleanup: after.size }, null, 2));
  process.exit(0);
}
main().catch(e => { console.error('FAILED', e); process.exit(1); });
