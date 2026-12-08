import * as XLSX from 'xlsx';
import { parseSheetFileAllSheets } from '../src/lib/sheetParser';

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
      first3: s.exercises.slice(0,3).map(e => ({ day: e.day, name: e.name, sets: e.sets, reps: e.reps, rpe: e.rpe, rir: e.rir, weight: e.loggedWeight, unit: e.loggedUnit, actualReps: e.loggedReps, notes: e.notes, video: e.video })),
    }));
    out.push({ case: c.name, ok: true, sheets: w });
  } catch (err: any) {
    out.push({ case: c.name, ok: false, error: String(err?.message || err) });
  }
}
console.log(JSON.stringify(out, null, 1));
}
main();
