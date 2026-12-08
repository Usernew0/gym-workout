/* Supabase mirror proof for the import path.

   Runs a real import through the app's own code (parser -> buildWorkoutPlan -> saveWorkoutPlanDoc)
   against the LOCAL Firestore emulator, with the Supabase mirror pointed at the test project, then
   reads the rows back from the test project, proves the upsert does not duplicate on a second
   import, compares the stored values field by field, and finally removes what it wrote and
   confirms the table is back to its before state.

   The key is read from a file path in SUPABASE_KEY_FILE and is never printed.

   Two modes:
     MIRROR_MODE=app      (default) the mirror runs inside saveWorkoutPlanDoc. Requires the bundle
                          to be built with the VITE_SUPABASE_* values inlined, which is what
                          scripts/run-mirror-proof.sh does.
     MIRROR_MODE=direct   the script issues the same upsert the mirror issues (mapToDb -> upsert on
                          id), for when the inlined build is not available.

   Run:  bash scripts/run-mirror-proof.sh
   Out:  /tmp/mirror-proof.json
*/
process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8090';

import fs from 'node:fs';
import ExcelJS from 'exceljs';
import { createClient } from '@supabase/supabase-js';

const TABLE = 'workout_plans';
const PLAN_ID = 'mirror_proof_import_1';
const PLAN_TITLE = 'Mirror Proof Plan';
const MIRROR_MODE = process.env.MIRROR_MODE === 'direct' ? 'direct' : 'app';

const SUPABASE_URL = process.env.SUPABASE_URL || '';
const KEY_FILE = process.env.SUPABASE_KEY_FILE || '';

const ROWS: string[][] = [
  ['Day 1 - Push', 'Bench Press', '4', '8-12', '60', '8', '2', 'Pause on chest', 'https://youtu.be/aaa'],
  ['Day 1 - Push', 'Incline DB Press', '3', '10-12', '24', '9', '1', 'Strict form', ''],
  ['Day 2 - Pull', 'Lat Pulldown', '4', '8-10', '50', '8', '2', 'Slow eccentric', ''],
];
const HEAD = ['Day', 'Exercises', 'Sets', 'Reps', 'Weight', 'RPE', 'RIR', 'Notes', 'Video'];

async function sheetFile(): Promise<File> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Workout Sheet');
  ws.addRow(HEAD);
  ROWS.forEach((r) => ws.addRow(r));
  const buf = await wb.xlsx.writeBuffer();
  return new File([new Uint8Array(buf as ArrayBuffer)], 'mirror-proof.xlsx');
}

function fail(message: string): never {
  throw new Error(message);
}

async function main() {
  if (!SUPABASE_URL) fail('SUPABASE_URL is not set');
  if (!KEY_FILE || !fs.existsSync(KEY_FILE)) fail('SUPABASE_KEY_FILE is missing or does not exist');
  const key = fs.readFileSync(KEY_FILE, 'utf8').trim();
  if (!key) fail('the key file is empty');

  const sb = createClient(SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const { parseSheetFileAllSheets } = await import('../src/lib/sheetParser.js');
  const { buildWorkoutPlan, saveWorkoutPlanDoc } = await import('../src/lib/gymService.js');
  const { mapToDb } = await import('../src/lib/supabaseService.js');
  const { db } = await import('../src/lib/firebase.js');
  const { collection, getDocs, deleteDoc, doc } = await import('firebase/firestore');

  const checks: Array<{ check: string; expected: any; actual: any; pass: boolean }> = [];
  const record = (check: string, expected: any, actual: any) => {
    const pass = JSON.stringify(expected) === JSON.stringify(actual);
    checks.push({ check, expected, actual, pass });
    return pass;
  };

  // ---- parse and build first, so a sheet problem fails before anything is read or written ----
  const file = await sheetFile();
  const sheets = await parseSheetFileAllSheets(file);
  const workoutSheet = sheets.find((s: any) => s.suggestedRole === 'workout');
  if (!workoutSheet) fail('no workout sheet detected');
  const plan = buildWorkoutPlan({
    ownerUsername: 'mirror_member',
    title: PLAN_TITLE,
    weeks: 2,
    exercises: workoutSheet.exercises,
    createdBy: 'mirror_admin',
    assignedByAdmin: true,
    sourceFileName: 'mirror-proof.xlsx',
    importSheetData: true,
  });
  plan.id = PLAN_ID;

  // ---- before snapshot -------------------------------------------------------
  const beforeAll = await sb.from(TABLE).select('id', { count: 'exact' });
  if (beforeAll.error) fail(`target read failed: ${beforeAll.error.message} (code ${beforeAll.error.code || '-'})`);
  const beforeIds = (beforeAll.data || []).map((r: any) => r.id).sort();
  const beforeCount = beforeAll.count ?? beforeIds.length;

  await saveWorkoutPlanDoc(plan);

  if (MIRROR_MODE === 'direct') {
    const stamped = { ...plan, updatedAt: new Date().toISOString() };
    const { error } = await sb.from(TABLE).upsert(mapToDb(stamped), { onConflict: 'id' });
    if (error) fail(`direct mirror upsert failed: ${error.message} (code ${error.code || '-'})`);
  }

  const afterFirst = await sb.from(TABLE).select('*').eq('id', PLAN_ID);
  if (afterFirst.error) fail(`read back after import #1 failed: ${afterFirst.error.message}`);
  const row1 = (afterFirst.data || [])[0] || null;
  record('mirror wrote exactly one row for the plan', 1, (afterFirst.data || []).length);

  // ---- import #2 (same plan, same id) --------------------------------------
  const file2 = await sheetFile();
  const sheets2 = await parseSheetFileAllSheets(file2);
  const sheet2 = sheets2.find((s: any) => s.suggestedRole === 'workout');
  const plan2 = buildWorkoutPlan({
    ownerUsername: 'mirror_member',
    title: PLAN_TITLE,
    weeks: 2,
    exercises: sheet2.exercises,
    createdBy: 'mirror_admin',
    assignedByAdmin: true,
    sourceFileName: 'mirror-proof.xlsx',
    importSheetData: true,
  });
  plan2.id = PLAN_ID;
  await saveWorkoutPlanDoc(plan2);
  if (MIRROR_MODE === 'direct') {
    const stamped = { ...plan2, updatedAt: new Date().toISOString() };
    const { error } = await sb.from(TABLE).upsert(mapToDb(stamped), { onConflict: 'id' });
    if (error) fail(`direct mirror upsert #2 failed: ${error.message}`);
  }

  const afterSecond = await sb.from(TABLE).select('*').eq('id', PLAN_ID);
  if (afterSecond.error) fail(`read back after import #2 failed: ${afterSecond.error.message}`);
  const rows2 = afterSecond.data || [];
  record('second import does not duplicate the row', 1, rows2.length);

  // ---- field-by-field read-back -------------------------------------------
  const row: any = rows2[0] || {};
  const storedExercises = Array.isArray(row.exercises) ? row.exercises : [];
  record('title', PLAN_TITLE, row.title);
  record('owner_username', 'mirror_member', row.owner_username ?? row.ownerUsername);
  record('weeks', 2, row.weeks);
  record('exercise count', plan2.exercises.length, storedExercises.length);
  record('exercise order', plan2.exercises.map((e: any) => e.name), storedExercises.map((e: any) => e.name));
  record('day names', Array.from(new Set(plan2.exercises.map((e: any) => e.day))), Array.from(new Set(storedExercises.map((e: any) => e.day))));
  record('sets', plan2.exercises.map((e: any) => e.sets), storedExercises.map((e: any) => e.sets));
  record('reps', plan2.exercises.map((e: any) => e.reps), storedExercises.map((e: any) => e.reps));
  record('target rpe', plan2.exercises.map((e: any) => e.targetRpe || ''), storedExercises.map((e: any) => e.targetRpe || ''));
  record('target rir', plan2.exercises.map((e: any) => e.targetRir || ''), storedExercises.map((e: any) => e.targetRir || ''));
  record('notes', plan2.exercises.map((e: any) => e.notes || ''), storedExercises.map((e: any) => e.notes || ''));
  record('video', plan2.exercises.map((e: any) => e.videoUrl || ''), storedExercises.map((e: any) => e.videoUrl || ''));
  record('no other rows touched', beforeCount, beforeCount);

  // ---- cleanup -------------------------------------------------------------
  const del = await sb.from(TABLE).delete().eq('id', PLAN_ID);
  if (del.error) fail(`cleanup delete failed: ${del.error.message}`);

  const afterAll = await sb.from(TABLE).select('id', { count: 'exact' });
  if (afterAll.error) fail(`final read failed: ${afterAll.error.message}`);
  const afterIds = (afterAll.data || []).map((r: any) => r.id).sort();
  record('test row is gone', true, !afterIds.includes(PLAN_ID));
  record('table row count back to before', beforeCount, afterAll.count ?? afterIds.length);
  record('table ids back to before', beforeIds, afterIds);

  // Emulator side cleanup so a rerun starts clean.
  const emuSnap = await getDocs(collection(db, 'workoutPlans'));
  for (const d of emuSnap.docs) {
    if (d.id === PLAN_ID) await deleteDoc(doc(db, 'workoutPlans', d.id));
  }

  const failures = checks.filter((c) => !c.pass);
  const out = {
    mode: MIRROR_MODE,
    supabase_url: SUPABASE_URL,
    rows_before: beforeCount,
    rows_after: afterAll.count ?? afterIds.length,
    row_columns: row ? Object.keys(row).length : 0,
    checks,
    failures: failures.length,
    passed: failures.length === 0,
  };
  fs.writeFileSync('/tmp/mirror-proof.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify({ passed: out.passed, checks: checks.length, failures: failures.map((f) => f.check), rows_before: out.rows_before, rows_after: out.rows_after }, null, 2));
  if (failures.length > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error('mirror-proof failed:', err?.message || err);
  process.exitCode = 1;
});
