/* End-to-end import proof against a LOCAL Firestore emulator (never a real project).
   Parses sheets, builds plans with the app's own builder, saves with the app's own
   saveWorkoutPlanDoc, reads the documents back, and cleans up after itself. */
import assert from 'node:assert/strict';

process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8090';
assert.match(process.env.FIRESTORE_EMULATOR_HOST, /^127\.0\.0\.1:\d+$/,
  'The import proof requires a loopback Firestore emulator');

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

/** The sheets this proof covers. Shared by the emulator half and the offline half. */
function cases(): Array<{ id: string; title: string; wb: ExcelJS.Workbook; expectExercises: number; expectBlocked?: boolean }> {
  return [
    { id: 'A', title: 'E2E A documented order', wb: sheet(pick([0,1,2,3,4,5,6,7,8])), expectExercises: 5 },
    { id: 'B', title: 'E2E B shuffled order', wb: sheet(pick([8,7,6,5,4,3,2,1,0])), expectExercises: 5 },
    { id: 'E', title: 'E2E E extra columns', wb: sheet([['Day','Notes from coach','Exercises','Rest','Sets','Reps','Weight'],
        ...ROWS.map(r => [r[0], r[7], r[1], '90s', r[2], r[3], r[4]])]), expectExercises: 5 },
    { id: 'I', title: 'E2E I arabic headers', wb: sheet([['اليوم','التمارين','المجموعات','التكرارات','الوزن','ملاحظات'],
        ...ROWS.map(r => [r[0], r[1], r[2], r[3], r[4], r[7]])]), expectExercises: 5 },
    { id: 'M', title: 'E2E M arbitrary day names', wb: sheet([['Day','Exercises','Sets','Reps','Weight'],
        ['Upper','Bench Press','4','8-12','60'], ['','Incline DB Press','3','10-12','24'],
        ['Lower','Squat','4','6-8','100'], ['','Romanian Deadlift','3','8-10','85']]), expectExercises: 4 },
    { id: 'N', title: 'E2E N full body days', wb: sheet([['Day','Exercises','Sets','Reps','Weight'],
        ['Full Body A','Squat','4','6-8','100'], ['','Bench Press','4','8-10','80'],
        ['Full Body B','Deadlift','3','5','120'], ['','Overhead Press','3','8-10','40']]), expectExercises: 4 },
    { id: 'O', title: 'E2E O arabic days english exercises', wb: sheet([['اليوم','التمارين','المجموعات','التكرارات','الوزن'],
        ['الجزء العلوي','Bench Press','4','8-12','60'], ['','Incline DB Press','3','10-12','24'],
        ['الجزء السفلي','Squat','4','6-8','100']]), expectExercises: 3 },
    { id: 'P', title: 'E2E P day from tab name', wb: sheet([['Exercises','Sets','Reps','Weight'],
        ['Squat','4','6-8','100'], ['Leg Press','3','10-12','120']], 'Legs Day'), expectExercises: 2 },
    { id: 'Q', title: 'E2E Q no day anywhere', wb: sheet([['Exercises','Sets','Reps','Weight'],
        ['Squat','4','6-8','100'], ['Leg Press','3','10-12','120']], 'Sheet1'), expectExercises: 2, expectBlocked: true },
    { id: 'R', title: 'E2E R repeats kept literal', wb: sheet([['Day','Exercises','Sets','Reps','Weight'],
        ['Day 1','Bench Press','4','8-12','60'], ['Day 1','Bench Press','3','6-8','70'], ['Day 1','Bench Press','2','4-6','80']]), expectExercises: 3 },
    { id: 'S', title: 'E2E S unrecognized headers', wb: sheet([['Blah','Whatever','Foo'],['a','b','c'],['d','e','f']]), expectExercises: 3, expectBlocked: true },
  ];
}

async function emulatorIsUp(): Promise<boolean> {
  const net = await import('node:net');
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8090').split(':');
  return new Promise((resolve) => {
    const socket = net.connect({ host, port: Number(port) });
    const done = (up: boolean) => { socket.destroy(); resolve(up); };
    socket.setTimeout(800);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

/**
 * The half that needs no emulator: parse every sheet with the app's own parser, build the
 * plan with the app's own builder, and check the counts and the columns the app writes.
 * This is the part a fold can break silently, so it runs everywhere.
 */
async function mainWithoutEmulator() {
  const { parseSheetFileAllSheets } = await import('../src/lib/sheetParser.js');
  const { buildWorkoutPlan } = await import('../src/lib/gymService.js');
  const results: any[] = [];
  let passed = 0;
  const failures: string[] = [];
  const check = (label: string, condition: boolean, detail?: unknown) => {
    if (condition) { passed += 1; return; }
    failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
  };

  for (const c of cases()) {
    const file = await toFile(c.wb, `${c.id}.xlsx`);
    const sheets = await parseSheetFileAllSheets(file);
    const workoutSheet: any = sheets.find((s: any) => s.suggestedRole === 'workout');
    if (!workoutSheet) {
      check(`${c.id}: a workout sheet is detected`, false);
      results.push({ case: c.id, error: 'no workout sheet detected' });
      continue;
    }
    const missing = (workoutSheet.missingRequiredColumns || []) as string[];
    if (missing.length > 0) {
      check(`${c.id}: blocked at review as expected`, Boolean(c.expectBlocked), { missing });
      results.push({ case: c.id, blockedByReview: true, missingRequired: missing });
      continue;
    }
    const plan = buildWorkoutPlan({
      ownerUsername: 'e2e_member', title: c.title, weeks: 2,
      exercises: workoutSheet.exercises, createdBy: 'e2e_admin',
      assignedByAdmin: true, sourceFileName: `${c.id}.xlsx`, importSheetData: true,
    });
    check(`${c.id}: the built plan keeps every parsed exercise`,
      plan.exercises.length === c.expectExercises, { got: plan.exercises.length, expected: c.expectExercises });
    check(`${c.id}: every exercise keeps its name`, plan.exercises.every((e: any) => Boolean(e.name)), plan.exercises.map((e: any) => e.name));
    results.push({ case: c.id, parsedRows: workoutSheet.exercises.length, builtExercises: plan.exercises.length });
  }

  console.log(`checks passed: ${passed}`);
  console.log('Firestore half skipped: no emulator listening at ' + (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8090')
    + '. Start one with `firebase emulators:start --only firestore` to run the save/read-back half.');
  if (failures.length > 0) {
    console.log('FAILURES:');
    for (const failure of failures) console.log(` - ${failure}`);
    process.exitCode = 1;
  }
  if (process.env.IMPORT_E2E_VERBOSE === '1') console.log(JSON.stringify(results, null, 1));
}

async function main() {
  if (!(await emulatorIsUp())) {
    assert.notEqual(process.env.IMPORT_E2E_REQUIRE_EMULATOR, '1', 'Required Firestore emulator is unavailable');
    return mainWithoutEmulator();
  }
  const { parseSheetFileAllSheets } = await import('../src/lib/sheetParser.js');
  const { buildWorkoutPlan, saveWorkoutPlanDoc } = await import('../src/lib/gymService.js');
  const { db } = await import('../src/lib/firebase.js');
  const { collection, getDocs, deleteDoc, doc } = await import('firebase/firestore');

  const caseList = cases();

  const results: any[] = [];
  const writtenIds: string[] = [];

  for (const c of caseList) {
    const file = await toFile(c.wb, `${c.id}.xlsx`);
    const sheets = await parseSheetFileAllSheets(file);
    const workoutSheet = sheets.find((s: any) => s.suggestedRole === 'workout');
    if (!workoutSheet) { results.push({ case: c.id, saved: false, error: 'no workout sheet detected' }); continue; }
    const missing = (workoutSheet.missingRequiredColumns || []) as string[];
    if (missing.length > 0) {
      // The review step is what stops a save: nothing is written until the user maps the column.
      results.push({ case: c.id, saved: false, blockedByReview: true, missingRequired: missing, expectedBlocked: Boolean(c.expectBlocked) });
      continue;
    }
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
  const aFile = await toFile(caseList[0].wb, 'A-again.xlsx');
  const aSheets = await parseSheetFileAllSheets(aFile);
  const aSheet = aSheets.find((s: any) => s.suggestedRole === 'workout');
  const aPlan = buildWorkoutPlan({
    ownerUsername: 'e2e_member', title: caseList[0].title, weeks: 2,
    exercises: aSheet.exercises, createdBy: 'e2e_admin', sourceFileName: 'A-again.xlsx', importSheetData: true,
  });
  aPlan.id = 'e2e_A';
  await saveWorkoutPlanDoc(aPlan);

  // Read everything back from the emulator.
  const snap = await getDocs(collection(db, 'workoutPlans'));
  const docs = snap.docs.map(d => ({ id: d.id, exercises: (d.data() as any).exercises?.length ?? -1, title: (d.data() as any).title, sourceFileName: (d.data() as any).sourceFileName }));
  const aDocs = docs.filter(d => d.id === 'e2e_A');
  const checks: Array<[string, boolean]> = [];
  for (const c of caseList) {
    const row = results.find(row => row.case === c.id);
    const saved = docs.find(row => row.id === `e2e_${c.id}`);
    if (c.expectBlocked) {
      checks.push([`${c.id} blocked before any write`, row?.blockedByReview === true && !saved]);
    } else {
      checks.push([`${c.id} expected exercise count`, row?.savedExercises === c.expectExercises]);
      checks.push([`${c.id} Firestore read-back`, saved?.exercises === c.expectExercises && saved.title === c.title]);
    }
  }
  checks.push(['re-import updates the same plan ID', aDocs.length === 1 && aDocs[0].sourceFileName === 'A-again.xlsx']);
  checks.push(['only expected plans were saved', docs.length === caseList.filter(c => !c.expectBlocked).length]);

  const out = {
    cases: results,
    savedDocCount: docs.length,
    docs,
    updateCreatedDuplicate: aDocs.length > 1,
  };

  // Cleanup: remove everything this test wrote.
  for (const id of writtenIds) await deleteDoc(doc(db, 'workoutPlans', id));
  const after = await getDocs(collection(db, 'workoutPlans'));
  checks.push(['all fixtures removed', after.empty]);
  const failures = checks.filter(([, ok]) => !ok);
  if (failures.length || process.env.IMPORT_E2E_VERBOSE === '1') {
    console.log(JSON.stringify({ ...out, docsAfterCleanup: after.size }, null, 2));
  }
  for (const [label] of failures) console.error(`FAIL: ${label}`);
  console.log(`checks passed: ${checks.length - failures.length}`);
  process.exit(failures.length ? 2 : 0);
}
main().catch(e => { console.error('FAILED', e); process.exit(1); });
