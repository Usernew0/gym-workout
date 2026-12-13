/* Field-by-field proof that re-importing an edited sheet updates a stored plan:
   every contract column gets a distinct value, the sheet is edited, re-imported as an
   update against the local Firestore emulator, and the document is read back. */
import assert from 'node:assert/strict';

assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^127\.0\.0\.1:\d+$/,
  'The update proof requires a loopback Firestore emulator');
import ExcelJS from 'exceljs';

const HEAD = ['Day','Exercises','Sets','Reps','RPE','RIR','Weight','Actual Reps','Notes','Video URL','Done'];
const V1 = [
  ['Upper','Bench Press','4','8-12','8','2','60','10','old note A','https://youtu.be/old1',''],
  ['Upper','Incline DB Press','3','10-12','9','1','22.5','12','old note B','',''],
  ['Lower','Squat','4','6-8','8','2','100','6','old note C','https://youtu.be/old3',''],
];
const V2 = [
  ['Push A','Incline DB Press','5','6-10','7','3','30','11','new note B','https://youtu.be/new2','yes'],
  ['Push A','Bench Press','5','5-8','10','0','77.5','9','new note A','https://youtu.be/new1','yes'],
  ['Legs X','Squat','6','4-6','9','1','120','5','new note C','https://youtu.be/new3','yes'],
];

function wbOf(rows: string[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Workout Sheet');
  [HEAD, ...rows].forEach(r => ws.addRow(r));
  return wb;
}
async function fileOf(wb: ExcelJS.Workbook, name: string) {
  const buf = await wb.xlsx.writeBuffer();
  return new File([new Uint8Array(buf as ArrayBuffer)], name);
}

async function main() {
  const { parseSheetFileAllSheets } = await import('../src/lib/sheetParser.js');
  const { buildWorkoutPlan, mergeUpdatedWorksheetIntoPlan, saveWorkoutPlanDoc } = await import('../src/lib/gymService.js');
  const { db } = await import('../src/lib/firebase.js');
  const { doc, getDoc, deleteDoc } = await import('firebase/firestore');

  const planId = 'proof_plan_1';
  const parse = async (rows: string[][], fn: string) => {
    const sheets = await parseSheetFileAllSheets(await fileOf(wbOf(rows), fn));
    const s = sheets.find((x: any) => x.suggestedRole === 'workout');
    if (!s) throw new Error('no workout sheet for ' + fn);
    return s;
  };

  const s1 = await parse(V1, 'v1.xlsx');
  const p1 = buildWorkoutPlan({
    ownerUsername: 'proof_member', title: 'Proof Plan', weeks: 1,
    exercises: s1.exercises, createdBy: 'proof_admin', importSheetData: true,
  });
  p1.id = planId;
  await saveWorkoutPlanDoc(p1);

  const snap1 = await getDoc(doc(db, 'workoutPlans', planId));
  const before = snap1.data() as any;

  const s2 = await parse(V2, 'v2.xlsx');
  const merged = mergeUpdatedWorksheetIntoPlan(before, {
    exercises: s2.exercises,
    weeks: 1,
    importSheetData: true,
    replaceExistingWeekLogs: true,
  });
  merged.id = planId;
  await saveWorkoutPlanDoc(merged);

  const snap2 = await getDoc(doc(db, 'workoutPlans', planId));
  const after = snap2.data() as any;

  const w1 = (p: any, exName: string) => {
    const ex = (p.exercises || []).find((e: any) => e.name === exName);
    if (!ex) return {};
    const entry = p.exerciseLogs?.w1?.[ex.id] || {};
    return {
      weight: entry.weight ?? entry.setEntries?.[0]?.weight ?? '',
      reps: entry.reps ?? entry.setEntries?.[0]?.reps ?? '',
      done: (p.progress?.w1 || []).includes(ex.id) ? 'yes' : '',
    };
  };

  const rows: any[] = [];
  const push = (column: string, oldV: any, newV: any, readBack: any) =>
    rows.push({ column, old: String(oldV ?? ''), new: String(newV ?? ''), readBack: String(readBack ?? ''), ok: String(newV ?? '') === String(readBack ?? '') });

  const namesBefore = (before.exercises || []).map((e: any) => e.name);
  const namesAfter = (after.exercises || []).map((e: any) => e.name);
  push('exercise names + order', namesBefore.join(' | '), V2.map(r => r[1]).join(' | '), namesAfter.join(' | '));
  const daysBefore = (before.exercises || []).map((e: any) => e.day).join(' | ');
  const daysAfter = (after.exercises || []).map((e: any) => e.day).join(' | ');
  push('day names', daysBefore, V2.map(r => r[0]).join(' | '), daysAfter);

  for (const r of V2) {
    const nm = r[1];
    const oldEx = (before.exercises || []).find((e: any) => e.name === nm) || {};
    const newEx = (after.exercises || []).find((e: any) => e.name === nm) || {};
    push(`${nm} sets`, oldEx.sets, r[2], newEx.sets);
    push(`${nm} reps`, oldEx.reps, r[3], newEx.reps);
    push(`${nm} RPE`, oldEx.targetRpe, r[4], newEx.targetRpe);
    push(`${nm} RIR`, oldEx.targetRir, r[5], newEx.targetRir);
    push(`${nm} notes`, oldEx.notes, r[8], newEx.notes);
    push(`${nm} video`, oldEx.videoUrl, r[9], newEx.videoUrl);
    const b = w1(before, nm);
    const a = w1(after, nm);
    push(`${nm} week1 weight`, b.weight, r[6], a.weight);
    push(`${nm} week1 actual reps`, b.reps, r[7], a.reps);
    push(`${nm} week1 done`, b.done, 'yes', a.done);
  }

  // ---- Blank cells must not wipe stored data ----
  const planId2 = 'proof_plan_blank';
  const b1 = buildWorkoutPlan({
    ownerUsername: 'proof_member', title: 'Blank Proof', weeks: 1,
    exercises: s1.exercises, createdBy: 'proof_admin', importSheetData: true,
  });
  b1.id = planId2;
  await saveWorkoutPlanDoc(b1);
  const bBefore = (await getDoc(doc(db, 'workoutPlans', planId2))).data() as any;

  // Same sheet, but the notes, video, weight and actual reps cells are blank; sets and reps changed.
  const V3 = V1.map(r => [r[0], r[1], r[2] === '4' ? '5' : r[2], r[3], r[4], r[5], '', '', '', '', '']);
  const s3 = await parse(V3, 'v3.xlsx');
  const bMerged = mergeUpdatedWorksheetIntoPlan(bBefore, {
    exercises: s3.exercises,
    weeks: 1,
    importSheetData: true,
    replaceExistingWeekLogs: false,
  });
  bMerged.id = planId2;
  await saveWorkoutPlanDoc(bMerged);
  const bAfter = (await getDoc(doc(db, 'workoutPlans', planId2))).data() as any;

  for (const name of ['Bench Press', 'Squat']) {
    const oldEx = (bBefore.exercises || []).find((e: any) => e.name === name) || {};
    const newEx = (bAfter.exercises || []).find((e: any) => e.name === name) || {};
    const ob = w1(bBefore, name);
    const oa = w1(bAfter, name);
    rows.push({ column: `${name} BLANK notes kept`, old: String(oldEx.notes ?? ''), new: String(oldEx.notes ?? ''), readBack: String(newEx.notes ?? ''), ok: String(newEx.notes ?? '') === String(oldEx.notes ?? '') });
    rows.push({ column: `${name} BLANK video kept`, old: String(oldEx.videoUrl ?? ''), new: String(oldEx.videoUrl ?? ''), readBack: String(newEx.videoUrl ?? ''), ok: String(newEx.videoUrl ?? '') === String(oldEx.videoUrl ?? '') });
    rows.push({ column: `${name} BLANK weight kept`, old: String(ob.weight ?? ''), new: String(ob.weight ?? ''), readBack: String(oa.weight ?? ''), ok: String(oa.weight ?? '') === String(ob.weight ?? '') });
    rows.push({ column: `${name} sets updated`, old: String(oldEx.sets ?? ''), new: '5', readBack: String(newEx.sets ?? ''), ok: String(newEx.sets ?? '') === '5' });
  }
  await deleteDoc(doc(db, 'workoutPlans', planId2));

  const failed = rows.filter(r => !r.ok);
  console.log(JSON.stringify({ total: rows.length, failed: failed.length, rows, docCount: 2 }, null, 1));
  await deleteDoc(doc(db, 'workoutPlans', planId));
  console.log(`checks passed: ${rows.length - failed.length}`);
  process.exit(failed.length === 0 ? 0 : 2);
}
main().catch(e => { console.error('FAILED', e); process.exit(1); });
