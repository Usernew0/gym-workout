import * as XLSX from 'xlsx';
import { parseSheetFileAllSheets } from '../src/lib/sheetParser';
import { exportWorkoutPlanToExcelBuffer } from '../src/lib/workoutExcelExport';
import type { WorkoutPlan } from '../src/types';

type Case = { name: string; build: () => { filename: string; wb: XLSX.WorkBook } };

const HEAD = ['Day','Exercises','Sets','Reps','RPE','RIR','Weight','Actual Reps','Notes','Video URL'];
const ROWS = [
  ['Day 1 - Push','Bench Press','4','8-12','8','2','60','10','Pause on chest','https://youtu.be/aaa'],
  ['','Incline DB Press','3','10-12','9','1','22.5','12','Strict form',''],
  ['','Cable Fly','3','12-15','','','15','','','https://youtu.be/bbb'],
  ['Day 2 - Pull','Lat Pulldown','4','10','8','2','55','10','',''],
  ['','Barbell Row','4','8','9','1','50','8','Hinge at hips','https://youtu.be/ccc'],
];

function sheetFrom(rows: string[][], name = 'Workout Sheet') {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, name);
  return wb;
}

const cases: Case[] = [
  { name: 'A. documented order', build: () => ({ filename: 'a.xlsx', wb: sheetFrom([HEAD, ...ROWS]) }) },
  { name: 'B. shuffled columns (video first, notes before sets)', build: () => {
      const order = [9,0,1,8,2,3,4,5,6,7];
      const rows = [HEAD, ...ROWS].map(r => order.map(i => r[i]));
      return { filename: 'b.xlsx', wb: sheetFrom(rows) };
    } },
  { name: 'C. minimal columns (Day, Exercises, Sets, Reps)', build: () => {
      const rows = [['Day','Exercises','Sets','Reps'], ...ROWS.map(r => [r[0],r[1],r[2],r[3]])];
      return { filename: 'c.xlsx', wb: sheetFrom(rows) };
    } },
  { name: 'D. missing required Sets column', build: () => {
      const rows = [['Day','Exercises','Reps'], ...ROWS.map(r => [r[0],r[1],r[3]])];
      return { filename: 'd.xlsx', wb: sheetFrom(rows) };
    } },
  { name: 'E. extra unknown columns interleaved', build: () => {
      const head = ['Day','Notes from coach','Exercises','Sets','Reps','Rest','Weight'];
      const rows = [head, ...ROWS.map(r => [r[0],'keep going',r[1],r[2],r[3],'90s',r[6]])];
      return { filename: 'e.xlsx', wb: sheetFrom(rows) };
    } },
  { name: 'F. separate Day column (repeated day per row)', build: () => {
      const rows = [HEAD, ...ROWS.map(r => [r[0] || 'Day 1 - Push', ...r.slice(1)])];
      return { filename: 'f.xlsx', wb: sheetFrom(rows) };
    } },
  { name: 'G. two workout tabs', build: () => {
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([HEAD, ...ROWS.slice(0,3)]), 'Week 1');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([HEAD, ...ROWS.slice(3)]), 'Week 2');
      return { filename: 'g.xlsx', wb };
    } },
  { name: 'H. duplicate exercise rows', build: () => {
      const dup = [...ROWS, ROWS[1], ROWS[1]];
      return { filename: 'h.xlsx', wb: sheetFrom([HEAD, ...dup]) };
    } },
  { name: 'I. Arabic headers', build: () => {
      const head = ['اليوم','التمارين','المجموعات','التكرارات','الوزن','ملاحظات'];
      const rows = [head, ...ROWS.map(r => [r[0],r[1],r[2],r[3],r[6],r[8]])];
      return { filename: 'i.xlsx', wb: sheetFrom(rows) };
    } },
  { name: 'J. prefilled weight and logged reps', build: () => {
      const rows = [HEAD, ...ROWS.map(r => [r[0],r[1],r[2],r[3],r[4],r[5],r[6],r[7],r[8],r[9]])];
      return { filename: 'j.xlsx', wb: sheetFrom(rows) };
    } },
  { name: 'K. Arabic plural headers + weight + notes', build: () => {
      const head = ['اليوم','التمارين','المجموعات','التكرارات','الوزن','ملاحظات'];
      const rows = [head, ...ROWS.map(r => [r[0],r[1],r[2],r[3],r[6],r[8]])];
      return { filename: 'k.xlsx', wb: sheetFrom(rows) };
    } },
  { name: 'L. mixed Arabic and English headers', build: () => {
      const head = ['اليوم','Exercises','Sets','التكرارات','Weight','Notes'];
      const rows = [head, ...ROWS.map(r => [r[0],r[1],r[2],r[3],r[6],r[8]])];
      return { filename: 'l.xlsx', wb: sheetFrom(rows) };
    } },
  { name: 'M. arbitrary day names (Upper / Lower)', build: () => {
      const rows = [HEAD,
        ['Upper','Bench Press','4','8-12','8','2','60','10','Pause on chest',''],
        ['','Incline DB Press','3','10-12','9','1','22.5','12','',''],
        ['Lower','Squat','4','6-8','8','2','100','6','Brace hard',''],
        ['','Romanian Deadlift','3','8-10','8','2','85','8','','']];
      return { filename: 'm.xlsx', wb: sheetFrom(rows) };
    } },
  { name: 'N. Full Body A / Full Body B', build: () => {
      const rows = [HEAD,
        ['Full Body A','Squat','4','6-8','8','2','100','6','',''],
        ['','Bench Press','4','8-10','8','2','80','8','',''],
        ['Full Body B','Deadlift','3','5','8','2','120','5','',''],
        ['','Overhead Press','3','8-10','9','1','40','9','','']];
      return { filename: 'n.xlsx', wb: sheetFrom(rows) };
    } },
  { name: 'O. Arabic day names with English exercises', build: () => {
      const rows = [['اليوم','التمارين','المجموعات','التكرارات','الوزن','ملاحظات'],
        ['الجزء العلوي','Bench Press','4','8-12','60','Pause on chest'],
        ['','Incline DB Press','3','10-12','22.5',''],
        ['الجزء السفلي','Squat','4','6-8','100','Brace hard']];
      return { filename: 'o.xlsx', wb: sheetFrom(rows) };
    } },
  { name: 'P. one day per sheet, no Day column, day in the sheet name', build: () => {
      const rows = [['Exercises','Sets','Reps','Weight'],
        ['Squat','4','6-8','100'],
        ['Leg Press','3','10-12','120']];
      return { filename: 'p.xlsx', wb: sheetFrom(rows, 'Legs Day') };
    } },
  { name: 'Q. no Day column and no day in the sheet name', build: () => {
      const rows = [['Exercises','Sets','Reps','Weight'],
        ['Squat','4','6-8','100'],
        ['Leg Press','3','10-12','120']];
      return { filename: 'q.xlsx', wb: sheetFrom(rows, 'Sheet1') };
    } },
  { name: 'R. same exercise repeated across weeks (literal rows)', build: () => {
      const rows = [['Day','Exercises','Sets','Reps','Weight'],
        ['Day 1','Bench Press','4','8-12','60'],
        ['Day 1','Bench Press','3','6-8','70'],
        ['Day 1','Bench Press','2','4-6','80']];
      return { filename: 'r.xlsx', wb: sheetFrom(rows) };
    } },
  { name: 'S. headers we do not recognize at all', build: () => {
      const rows = [['Blah','Whatever','Foo'],['a','b','c'],['d','e','f']];
      return { filename: 's.xlsx', wb: sheetFrom(rows) };
    } },
  // The two columns added after this matrix was first written: an exercise rest (A2) and
  // the per-set types (A3). If the import path ever stops reading them, this case fails.
  { name: 'T. rest and set types columns, as the app exports them', build: () => {
      const rows = [
        ['Day','Exercises','Sets','Reps','Rest (s)','Week 1 Done','Week 1 Weight (kg)','Week 1 Reps','Week 1 Set Breakdown','Week 1 Notes','Week 1 Set Times','Week 1 Set Types'],
        ['Day 1 - Push','Bench Press','3','8','120','No','60 / 100 / 80','8 / 5 / 8','Set 1: 60 kg x 8','','','warmup | working | drop'],
      ];
      return { filename: 't.xlsx', wb: sheetFrom(rows) };
    } },
  // The superset grouping (A5). The app writes "Superset (A)" in the Type column; reading that
  // cell back as the whole phrase made the label grow a wrapper on every round trip.
  { name: 'U. superset grouping as the app exports it', build: () => {
      const rows = [
        ['#','Day','Type','Exercise','Sets','Reps','Rest (s)'],
        ['1','Day 1 - Push','Superset (A)','Bench Press','3','8','90'],
        ['2','Day 1 - Push','Superset (A)','Barbell Row','3','8','60'],
        ['3','Day 1 - Push','Standard','Squat','3','6','120'],
      ];
      return { filename: 'u.xlsx', wb: sheetFrom(rows) };
    } },
  // The set-times column now carries the offset each set was performed at (B4). A sheet written
  // by an older build carries the stamp alone, and must still import.
  { name: 'V. set times with and without the performed offset', build: () => {
      const rows = [
        ['Day','Exercises','Sets','Reps','Week 1 Weight (kg)','Week 1 Set Times'],
        ['Day 1','Bench Press','2','8','60','2026-12-01T16:30:00.000Z@540 | 2026-12-02T18:00:00.000Z'],
      ];
      return { filename: 'v.xlsx', wb: sheetFrom(rows) };
    } },
];

async function main() {
const out: any[] = [];
for (const c of cases) {
  const { filename, wb } = c.build();
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  const file = new File([buf], filename);
  try {
    const sheets = await parseSheetFileAllSheets(file as any);
    const w = sheets.map(s => ({
      sheet: s.name,
      role: s.suggestedRole,
      headerMatched: s.headerMatched,
      headerRowIndex: s.headerRowIndex,
      exercises: s.exercises.length,
      days: s.detectedDays,
      missingRequired: s.missingRequiredColumns,
      missingOptional: s.missingOptionalColumns,
      weeks: s.detectedDataWeeks,
      unit: s.detectedWeightUnit,
      first3: s.exercises.slice(0,3).map(e => ({ day: e.day, name: e.name, sets: e.sets, reps: e.reps, rpe: e.rpe, rir: e.rir, weight: e.loggedWeight, unit: e.loggedUnit, actualReps: e.loggedReps, notes: e.notes, video: e.video, rest: (e as any).rest, week1SetTimes: (e as any).weeklyLogs?.[1]?.entries?.map((x: any) => ({ at: x.performedAt || null, offset: x.performedOffsetMinutes ?? null })), isSuperset: (e as any).isSuperset ?? null, supersetGroup: (e as any).supersetGroup ?? null, week1Types: (e as any).weeklyLogs?.[1]?.entries?.map((x: any) => x.setType || null), week1Times: (e as any).weeklyLogs?.[1]?.entries?.map((x: any) => x.performedAt || null) })),
    }));
    out.push({ case: c.name, ok: true, sheets: w });
  } catch (err: any) {
    out.push({ case: c.name, ok: false, error: String(err?.message || err) });
  }
}
let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) { passed += 1; return; }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};

// 1. Every case comes back with an answer: parsed, or an explicit error. Never silence.
check('every case produced a result', out.length === cases.length, { cases: cases.length, results: out.length });
check('every parsed case has at least one sheet', out.every((r: any) => !r.ok || (r.sheets || []).length > 0));

// 2. The documented column order still maps to the right fields.
const caseA = out.find((r: any) => r.case.startsWith('A.'));
const firstA = caseA?.sheets?.[0]?.first3?.[0];
check('case A maps the first exercise name', firstA?.name === 'Bench Press', firstA);
check('case A maps sets and reps', firstA?.sets === '4' && firstA?.reps === '8-12', firstA);
check('case A maps the day', firstA?.day === 'Day 1 - Push', firstA);

// 3. Headers the app cannot read are blocked at review instead of saved as a guess.
const caseS = out.find((r: any) => r.case.startsWith('S.'));
check('unrecognized headers are blocked, not silently accepted',
  !caseS?.ok || (caseS.sheets || []).some((sheet: any) => (sheet.missingRequired || []).length > 0), caseS);

// 4. The columns A2 and A3 added are read back.
const caseT = out.find((r: any) => r.case.startsWith('T.'));
const sheetT = caseT?.sheets?.[0];
const exerciseT = sheetT?.first3?.[0];
check('the rest column is read on import', String(exerciseT?.rest ?? '') === '120', exerciseT);
check('a rest column is not also read as a coach note', (exerciseT?.notes || '') !== '120', exerciseT);
check('the set types column is read on import',
  JSON.stringify(exerciseT?.week1Types || null) === JSON.stringify(['warmup', null, 'drop']), exerciseT?.week1Types);

// 5. A superset keeps its label through a round trip, and a second trip does not grow it.
const caseU = out.find((r: any) => r.case.startsWith('U.'));
const firstU = caseU?.sheets?.[0]?.first3?.[0];
const secondU = caseU?.sheets?.[0]?.first3?.[1];
const thirdU = caseU?.sheets?.[0]?.first3?.[2];
check('the exported superset phrase is read back as its label',
  firstU?.isSuperset === true && firstU?.supersetGroup === 'A', firstU);
check('both partners carry the same label', secondU?.supersetGroup === 'A', secondU);
check('a Standard row is not read as a superset',
  thirdU?.isSuperset !== true, thirdU);

const cycle = async (typeCell: string) => {
  const rows = [['Day','Type','Exercises','Sets','Reps'], ['Day 1', typeCell, 'Bench Press', '3', '8']];
  const buf = XLSX.write(sheetFrom(rows), { type: 'array', bookType: 'xlsx' });
  const sheets = await parseSheetFileAllSheets(new File([buf], 'cycle.xlsx') as any);
  return (sheets[0].exercises as any[])[0];
};
const cycleOne = await cycle('Superset (A)');
const cycleTwo = await cycle(`Superset (${cycleOne?.supersetGroup})`);
check('a second export and import keeps the same label',
  cycleOne?.supersetGroup === 'A' && cycleTwo?.supersetGroup === 'A',
  { first: cycleOne?.supersetGroup, second: cycleTwo?.supersetGroup });

// 6. The same round trip through the app's own workbook writer, which is the path that showed
// the label growing: the writer emits "Superset (A)" in the Type column, so a hand-built sheet
// with a different header would never reproduce it.
const planWithGroup = (group: string): WorkoutPlan => ({
  id: 'cycle-plan', ownerUsername: 'member', title: 'Cycle', weeks: 1, defaultWeightUnit: 'kg',
  createdBy: 'admin', createdAt: '2026-12-01T10:00:00Z',
  exercises: [
    { id: 'e1', name: 'Dumbbell Curl', day: 'Day 1', sets: '3', reps: '10', isSuperset: true, supersetGroup: group },
    { id: 'e2', name: 'Skull Crusher', day: 'Day 1', sets: '3', reps: '10', isSuperset: true, supersetGroup: group },
  ],
  exerciseLogs: {},
});
const exportedGroup = async (group: string): Promise<string | null> => {
  const xl = await exportWorkoutPlanToExcelBuffer(planWithGroup(group));
  const sheets = await parseSheetFileAllSheets(new File([xl.buffer as any], 'plan.xlsx'));
  const workout = (sheets as any[]).find((sheet) => sheet.suggestedRole === 'workout') || sheets[0];
  return (workout.exercises as any[]).find((e) => e.isSuperset)?.supersetGroup ?? null;
};
const realCycleOne = await exportedGroup('A');
const realCycleTwo = await exportedGroup(realCycleOne as string);
check('the app\'s own export keeps the label on the first cycle', realCycleOne === 'A', realCycleOne);
check('and on the second cycle through the real writer', realCycleTwo === 'A', realCycleTwo);

// 7. The performed offset survives the sheet, and its absence is not an error.
const caseV = out.find((r: any) => r.case.startsWith('V.'));
const timesV = caseV?.sheets?.[0]?.first3?.[0]?.week1SetTimes;
check('a set time carrying an offset keeps both', JSON.stringify(timesV?.[0]) === JSON.stringify({ at: '2026-12-01T16:30:00.000Z', offset: 540 }), timesV?.[0]);
check('a set time without an offset still imports, with no offset invented',
  JSON.stringify(timesV?.[1]) === JSON.stringify({ at: '2026-12-02T18:00:00.000Z', offset: null }), timesV?.[1]);

// 8. And through the app's own writer, which is where the column is produced.
const offsetPlan: WorkoutPlan = {
  id: 'offset-plan', ownerUsername: 'member', title: 'Offset', weeks: 1, defaultWeightUnit: 'kg',
  createdBy: 'admin', createdAt: '2026-12-01T10:00:00Z',
  exercises: [{ id: 'e1', name: 'Bench Press', day: 'Day 1', sets: '1', reps: '8' }],
  exerciseLogs: {
    w1: {
      e1: {
        sets: '1',
        setEntries: [{
          setNumber: 1, weight: '60', reps: '8', unit: 'kg',
          performedAt: '2026-12-01T16:30:00.000Z', performedOffsetMinutes: 540,
        }],
      },
    },
  },
};
const offsetXlsx = await exportWorkoutPlanToExcelBuffer(offsetPlan);
const offsetSheets = await parseSheetFileAllSheets(new File([offsetXlsx.buffer as any], 'offset.xlsx'));
const offsetWorkout = (offsetSheets as any[]).find((sheet) => sheet.suggestedRole === 'workout') || offsetSheets[0];
const offsetEntry = (offsetWorkout.exercises as any[])[0]?.weeklyLogs?.[1]?.entries?.[0];
check('the performed offset survives the app\'s own export and import',
  offsetEntry?.performedAt === '2026-12-01T16:30:00.000Z' && offsetEntry?.performedOffsetMinutes === 540,
  { at: offsetEntry?.performedAt, offset: offsetEntry?.performedOffsetMinutes });

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
if (process.env.IMPORT_MATRIX_VERBOSE === '1') console.log(JSON.stringify(out, null, 1));
}
main();
