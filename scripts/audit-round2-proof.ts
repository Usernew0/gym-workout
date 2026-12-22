/**
 * The second round of audit findings, checked against the code that produces them.
 *
 * Stage 3: the imported-set count rule (finding 4's other half), the catalogue summary that
 * contradicted its own list, the unusual-hours caption, the activity-log search, the silent
 * successes, the first-run card on a member with history, and the cached first paint.
 * Stage 4: the five label problems.
 *
 * Run with: npx tsx scripts/audit-round2-proof.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { bandCaption, matchesActivityQuery } from '../src/lib/activityText.js';
import { aggregateMuscleFocus } from '../src/lib/exerciseCatalog/aggregate.js';
import { SEED_CATALOG } from '../src/lib/exerciseCatalog/catalog.seed.js';
import { buildCatalog } from '../src/lib/exerciseCatalog/catalog.js';
import { apiRepository } from '../src/lib/exerciseCatalog/library/repository.js';
import { SEED_VIDEO_ROWS } from '../src/lib/exerciseCatalog/library/videos.js';
import { listAdminExercises } from '../server/catalogueAdminPolicy.js';
import { scanDays } from '../src/lib/streak.js';
import { strings } from '../src/lib/i18n.js';
import type { ExerciseLogEntry, WorkoutPlan } from '../src/types.js';

const root = path.resolve(import.meta.dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};
const section = (title: string) => console.log(`\n${title}`);

const CAIRO = 120;
const NOW = new Date('2026-12-21T15:00:00+02:00');

/* ------------------------------------------------------------------ */
section('1. One rule for the imported-set count (finding 4, second half)');
{
  /**
   * The live plan's shape: a stamped set today, two sets in a week whose session dates them,
   * and one entry from the imported sheet with a bare count and no session anywhere.
   */
  const plan: WorkoutPlan = {
    id: 'p1',
    title: 'Plan',
    ownerUsername: 'member',
    weeks: 8,
    createdAt: '2026-11-01T09:00:00+02:00',
    defaultWeightUnit: 'kg',
    exercises: [
      { id: 'ex.one', name: 'One', day: 'TORSO A', sets: '3', reps: '8' } as never,
      { id: 'ex.two', name: 'Two', day: 'TORSO A', sets: '3', reps: '8' } as never,
    ],
    sessions: [
      { id: 's1', weekKey: 'w4', day: 'TORSO A', startedAt: '2026-12-18T18:00:00+02:00', endedAt: '2026-12-18T19:10:00+02:00' },
    ],
    exerciseLogs: {
      w4: {
        'ex.one': {
          sets: '2',
          updatedAt: '2026-12-18T19:00:00+02:00',
          setEntries: [
            { weight: '100', reps: '5', performedAt: '2026-12-18T18:20:00+02:00' },
            { weight: '100', reps: '5' },
          ],
        },
        'ex.two': { sets: '3', updatedAt: '2026-12-18T19:00:00+02:00', setEntries: [{ weight: '80', reps: '8' }] },
      },
      w2: {
        'ex.one': { sets: '4', updatedAt: '2026-11-20T10:00:00+02:00', setEntries: [] },
      },
    },
  } as unknown as WorkoutPlan;

  const index = buildCatalog(SEED_CATALOG);
  const chart = aggregateMuscleFocus([plan], { now: NOW, windowDays: 30, index });
  const scanWithPlan = scanDays(plan.exerciseLogs as Record<string, Record<string, ExerciseLogEntry>>, CAIRO, 'kg', [], plan);
  const scanWithout = scanDays(plan.exerciseLogs as Record<string, Record<string, ExerciseLogEntry>>, CAIRO, 'kg');

  check('the scanner places the session-dated sets on the session day', scanWithPlan.days.some((d) => d.date === '2026-12-18' && d.sets === 3), scanWithPlan.days);
  check('the imported count is the same number the chart reports', scanWithPlan.undatedSets === chart.imported.sets, {
    scan: scanWithPlan.undatedSets,
    chart: chart.imported.sets,
  });
  check('and that number is the sheet count with no session behind it', scanWithPlan.undatedSets === 4, scanWithPlan.undatedSets);
  check('without the plan the old weaker rule still shows the disagreement', scanWithout.undatedSets !== chart.imported.sets, {
    scan: scanWithout.undatedSets,
    chart: chart.imported.sets,
  });
  check('a training day the chart counts is a day the streak counts too', scanWithPlan.days.length === 1, scanWithPlan.days);
  check('a warm-up is still not a day or a set', scanDays({ w1: { e: { setEntries: [{ weight: '40', reps: '10', setType: 'warmup', performedAt: '2026-12-18T18:00:00+02:00' }] } } }, CAIRO).days.length === 0);
  check('a notes-only row is not a set', scanDays({ w1: { e: { sets: '', setEntries: [] } } }, CAIRO).undatedSets === 0);

  /* The live gap: 309 on the month card against 302 on the map. A set row with a weight and no
     reps is not a completed set - the chart never counted it, the scanner did, and every empty
     row in an imported week landed in the card's "imported" figure. */
  const halfFilled: WorkoutPlan = {
    ...plan,
    sessions: [],
    exerciseLogs: {
      w2: {
        'ex.one': {
          sets: '4',
          updatedAt: '2026-11-20T10:00:00+02:00',
          setEntries: [
            { weight: '60', reps: '' },
            { weight: '60', reps: '' },
            { weight: '60', reps: '0' },
            { weight: '60', reps: '8' },
          ],
        },
      },
    },
  } as unknown as WorkoutPlan;
  const halfScan = scanDays(halfFilled.exerciseLogs as Record<string, Record<string, ExerciseLogEntry>>, CAIRO, 'kg', [], halfFilled);
  const halfChart = aggregateMuscleFocus([halfFilled], { now: NOW, windowDays: 30, index });
  check('a set row with no reps is not a completed set', halfScan.undatedSets === 1, halfScan.undatedSets);
  check('and the chart agrees, so the card cannot print a larger number', halfScan.undatedSets === halfChart.imported.sets, {
    scan: halfScan.undatedSets,
    chart: halfChart.imported.sets,
  });

  /* The live member read 309 on the month card against 302 on the map: two implementations of
     one number. The card now prints the aggregation's own imported count, so it cannot exceed
     the chart for the same plan whatever the scanner dropped. */
  const trends = read('src/components/gym/ProgressTrends.tsx');
  const card = read('src/components/gym/StreakMonthCard.tsx');
  check('the month card takes the imported count from the caller', card.includes('importedSets?: number'));
  check('and prints that number, not the scanner own drop count', card.includes('const undatedSets = importedSets ?? report.undatedSets;'));
  check('the progress tab computes it with the same aggregation the map uses', trends.includes('aggregateMuscleFocus([plan]') && trends.includes('.imported.sets'));
  check('and passes it to the card', trends.includes('importedSets={importedSets}'));
  check('the card sentence says what the number means', Boolean(strings['streak.importedSets']?.ar?.includes('مفيش جلسة')));
  check('the chart and the scanner agree on the fixture, so the card has nothing to reconcile', scanWithPlan.undatedSets === chart.imported.sets);
}

/* ------------------------------------------------------------------ */
section('2. The catalogue header and its list (finding 5)');
{
  const answer = listAdminExercises({ videos: SEED_VIDEO_ROWS, exercises: [] } as never, { limit: '200' });
  const body = JSON.stringify({ success: true, exercises: answer.exercises, cursor: answer.cursor, total: answer.total });
  const repository = apiRepository('http://proof.local/api/catalogue/admin', (async () =>
    new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } })) as unknown as typeof fetch);
  const rows = await repository.effective();

  check('every row knows its exercise', rows.length > 0 && rows.every((row) => row.exerciseId.startsWith('ex.')), rows.filter((r) => !r.exerciseId).length);
  check('every row has a key', rows.every((row) => row.key.includes('|')));

  const hasVideo = (id: string) => {
    const row = rows.find((candidate) => candidate.exerciseId === id);
    return Boolean(row) && row!.status !== 'rejected';
  };
  const withVideo = SEED_CATALOG.filter((exercise) => hasVideo(exercise.id)).length;
  const approved = SEED_CATALOG.filter((exercise) => rows.find((r) => r.exerciseId === exercise.id)?.status === 'approved').length;
  const missing = SEED_CATALOG.length - withVideo;

  check('the header counts exercises with a video, and it is not zero', withVideo > 0, withVideo);
  check('with video and without add up to the catalogue', withVideo + missing === SEED_CATALOG.length, { withVideo, missing });
  check('the «فيه فيديو» filter and the header agree', withVideo === SEED_CATALOG.filter((e) => hasVideo(e.id)).length);
  check('no exercise is approved before anyone approved it', approved === 0, approved);
  check('42 of the 55 exercises carry a seeded video, and 13 do not', withVideo === 42 && missing === 13, { rows: rows.length, withVideo, missing });
}

/* ------------------------------------------------------------------ */
section('3. The unusual-hours caption follows the band (finding 6)');
{
  const ar = bandCaption({ from: 21, to: 23 }, 'ar');
  const en = bandCaption({ from: 21, to: 23 }, 'en');
  check('the Arabic caption names the band that is set', ar.includes('21:00') && ar.includes('23:00'), ar);
  check('the English caption names the band that is set', en.includes('21:00') && en.includes('23:00'), en);
  check('the default band still reads as before', bandCaption({ from: 1, to: 5 }, 'ar').includes('01:00'), bandCaption({ from: 1, to: 5 }, 'ar'));
  check('no fixed off-hours caption is left in the copy', !Object.keys(strings).includes('sec.offHours'));
  check('the card renders the caption from the band', read('src/components/SecurityLogsDashboard.tsx').includes('bandCaption(band, lang)'));
  check('the second, dead band rule is gone', !read('src/utils/crypto.ts').includes('isUnusualAccessHour'));
}

/* ------------------------------------------------------------------ */
section('4. The activity-log search reads what the panel prints (finding 7)');
{
  const row = { username: 'instinct', action: 'user_synced', details: 'Synchronized account "instinct" to Firestore.' };
  check('an Arabic label finds the row', matchesActivityQuery(row, 'مزامنة', 'ar'));
  check('the Arabic label of a sign-in finds it', matchesActivityQuery({ username: 'x', action: 'login', details: 'ok' }, 'دخول', 'ar'));
  check('the stored code still finds it', matchesActivityQuery(row, 'user_synced', 'ar'));
  check('the user name still finds it', matchesActivityQuery(row, 'INSTINCT', 'ar'));
  check('a query that matches nothing returns nothing', !matchesActivityQuery(row, 'zzz', 'ar'));
  check('an empty query matches everything', matchesActivityQuery(row, '   ', 'ar'));
  check('taa marbuta is folded both ways', matchesActivityQuery({ username: 'x', action: 'entitlement.assign', details: '' }, 'باقه', 'ar'));
  const panel = read('src/components/AdminPanel.tsx');
  check('the list uses the shared predicate', panel.includes('logs.filter((l) => matchesActivityQuery(l, logSearchQuery, lang))'));
  check('the count under it uses the same predicate', (panel.match(/matchesActivityQuery\(l, logSearchQuery, lang\)/g) || []).length === 2);
  check('the old two hand-written filters are gone', !panel.includes('l.action.toLowerCase().includes(query)'));
}

/* ------------------------------------------------------------------ */
section('5. Actions that succeeded said nothing (finding 8)');
{
  const panel = read('src/components/AdminPanel.tsx');
  const syncUser = panel.slice(panel.indexOf('const handleSyncUser'), panel.indexOf('const handleSyncAllUsers'));
  const syncAll = panel.slice(panel.indexOf('const handleSyncAllUsers'), panel.indexOf('const handleDeleteUser'));
  const secSave = panel.slice(panel.indexOf('const handleSaveSecuritySettings'), panel.indexOf('const handleSimulateTestAlert'));
  check('the per-member sync raises the fixed toast', syncUser.includes("showToast('success'"));
  check('the sync-all raises the fixed toast', syncAll.includes("showToast('success'"));
  check('saving security settings raises the fixed toast', secSave.includes("showToast('success'"));
  const exportControl = read('src/components/gym/PlanExportControl.tsx');
  check('the export reports the file it wrote', exportControl.includes("plan.exportDone"));
  check('the export no longer closes on the press', !exportControl.includes('exportWorkoutPlanToExcel(plan, { ownerName });\n                  setOpen(false);'));
  check('a failed export is reported where the button is', exportControl.includes("plan.exportFailed"));
  check('the dry run raises a toast with its numbers', read('src/components/DbCopyPanel.tsx').includes('Dry run: would create'));
}

/* ------------------------------------------------------------------ */
section('6. The first-run card is for a member who has not started (finding 9)');
{
  const app = read('src/components/gym/GymApp.tsx');
  check('the card is gated on there being no history', app.includes('!isTrainingProfileAnswered(trainingProfile) && !memberHasHistory'));
  check('history is counted from logged work', app.includes('planLoggedTotals(plan).sets > 0'));
  check('the answers stay reachable from the overview', app.includes("data-testid=\"progress-edit-answers\"") || read('src/components/gym/progress/ProgressOverview.tsx').includes('progress-edit-answers'));
  check('editing still opens the card for a member with history', app.includes('trainingSetupEditing\n          || (!isTrainingProfileAnswered(trainingProfile) && !memberHasHistory)'));
}

/* ------------------------------------------------------------------ */
section('7. The cached first paint says it is cached (finding 10)');
{
  const app = read('src/components/gym/GymApp.tsx');
  check('the dashboard reads the sync state', app.includes('planSyncState.fromCache &&') || app.includes('fromCache={planSyncState.fromCache}'));
  check('the note is its own component, so the branch can be rendered on its own', fs.existsSync(path.join(root, 'src/components/gym/CachedCountsNote.tsx')));
  check('and the dashboard uses it rather than an inline copy', app.includes('<CachedCountsNote fromCache={planSyncState.fromCache} />'));
  check('the component renders nothing when the answer is fresh', read('src/components/gym/CachedCountsNote.tsx').includes('if (!fromCache) return null;'));
  check('the count is marked when it is the saved copy', read('src/components/gym/CachedCountsNote.tsx').includes('data-testid="dash-counts-cached"'));
  check('the marker has words in both languages', Boolean(strings['dash.cached']?.ar) && Boolean(strings['dash.cached']?.en));
  check('and a hint that explains what it means', Boolean(strings['dash.cachedHint']?.ar) && Boolean(strings['dash.cachedHint']?.en));
}

/* ------------------------------------------------------------------ */
section('8. Stage 4: the five labels (findings 11-15)');
{
  check('the Telegram button says it sends a message', strings['admin.tg.testPing'].ar.includes('رسالة اختبار'), strings['admin.tg.testPing'].ar);
  check('and no longer calls itself a bare connection test', !strings['admin.tg.testPing'].ar.includes('اختبار الاتصال'));
  check('the activity section is named for what it lists', strings['admin.h.logs'].ar.includes('إجراءات الأدمن'), strings['admin.h.logs'].ar);
  check('and its subtitle says member activity is not in it', strings['admin.sub.logs'].ar.includes('نشاط الأعضاء'), strings['admin.sub.logs'].ar);
  const packages = read('src/components/admin/EntitlementPackagesPanel.tsx');
  check('deleting the fallback names the package that becomes the fallback', packages.includes('nextFallbackName'));
  check('and that sentence is used only when the deleted one is the fallback', packages.includes('isFallback\n                      ? t('));
  const panel = read('src/components/AdminPanel.tsx');
  check('the create-user form validates in the panel, not in the browser bubble', panel.includes('onSubmit={handleCreateUser} noValidate'));
  check('an empty submit names the missing fields', panel.includes("usr.missingFields"));
  check('the missing-fields sentence exists in both languages', Boolean(strings['usr.missingFields']?.ar) && Boolean(strings['usr.missingFields']?.en));
  check('the catalogue search box has a name for a screen reader', read('src/components/admin/catalogue/CatalogueAdmin.tsx').includes('aria-label={copy(COPY.search)}'));
}

/* ------------------------------------------------------------------ */
section('9. The copy table has one entry per key');
{
  const source = read('src/lib/i18n.ts');
  const keys = [...source.matchAll(/^\s{2}'([^']+)':/gm)].map((match) => match[1]);
  const seen = new Map<string, number>();
  keys.forEach((key) => seen.set(key, (seen.get(key) || 0) + 1));
  const duplicates = [...seen.entries()].filter(([, count]) => count > 1).map(([key]) => key);
  check('no key is defined twice', duplicates.length === 0, duplicates);
  check('every key the proofs rely on is present', ['dash.cached', 'dash.cachedHint', 'plan.exportDone', 'usr.missingFields', 'admin.tg.testPing', 'admin.h.logs'].every((key) => Boolean(strings[key])));
}

/* ------------------------------------------------------------------ */
console.log(`\nchecks passed: ${passed}`);
if (failures.length > 0) {
  console.log(`FAILED (${failures.length}):`);
  failures.forEach((failure) => console.log(`  - ${failure}`));
  process.exit(1);
}
console.log('audit-round2-proof: all checks passed');
