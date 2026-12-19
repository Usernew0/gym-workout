/**
 * Proof for the chat's write rules and the three new answers.
 *
 * Run: npx tsx scripts/telegram-logging-proof.ts
 */
import { matchPlanExercise, formatShortlist } from '../server/telegramExerciseMatch.js';
import { currentWeekKey, planSetWrite, planWaterWrite, planWeightWrite, SET_LIMITS } from '../server/telegramLogging.js';
import { buildLatestWeightReply, buildMonthReply, computeMonthSummary, findLastExerciseLog, buildLastExerciseReply } from '../server/telegramAnswers.js';

const plan: any = {
  id: 'plan1',
  ownerUsername: 'ebrahim',
  title: 'TORSO A',
  weeks: 8,
  defaultWeightUnit: 'kg',
  exercises: [
    { id: 'ex1', name: 'Incline Press 45°', day: 'Day 1' },
    { id: 'ex2', name: 'Machine Chest Press', day: 'Day 1' },
    { id: 'ex3', name: 'Cable Crunches', day: 'Day 1' },
    { id: 'ex4', name: 'Cable Lateral Raise', day: 'Day 1' },
  ],
  progress: { w0: ['ex1', 'ex2', 'ex3', 'ex4'], w1: ['ex1'] },
  exerciseLogs: {
    w1: {
      ex1: {
        setEntries: [
          { setNumber: 1, weight: '40', unit: 'kg', reps: '12' },
          { setNumber: 2, weight: '45', unit: 'kg', reps: '10' },
        ],
        updatedAt: '2026-12-18T09:00:00.000Z',
      },
    },
  },
};

const checks: { name: string; got: any; want: any }[] = [];
const eq = (name: string, got: any, want: any) => checks.push({ name, got, want });

// --- matching inside his own plan
eq('بنش is ambiguous', matchPlanExercise(plan, 'بنش').status, 'many');
eq('بنش shortlist size', matchPlanExercise(plan, 'بنش').matches.length, 2);
eq('cable crunch unique', matchPlanExercise(plan, 'كرنش').matches.map((m) => m.name), ['Cable Crunches']);
eq('lateral raise unique', matchPlanExercise(plan, 'lateral').matches.map((m) => m.name), ['Cable Lateral Raise']);
eq('nothing matches', matchPlanExercise(plan, 'ديدليفت').status, 'none');
eq('exact latin name', matchPlanExercise(plan, 'incline press 45°').status, 'one');

// --- which week
eq('first incomplete week', currentWeekKey(plan), 'w1');

// --- set write
const one = matchPlanExercise(plan, 'كرنش').matches[0];
const write = planSetWrite(plan, { exercise: one, weight: 30, reps: 10, now: new Date('2026-12-19T10:00:00.000Z') });
eq('set accepted', write.ok, true);
if (write.ok) {
  eq('set lands in w1', write.weekKey, 'w1');
  eq('set number continues', write.setNumber, 1);
  const patch: any = write.patch[`exerciseLogs.w1.ex3`];
  eq('set row stored', patch.setEntries[0], { setNumber: 1, weight: '30', unit: 'kg', reps: '10' });
}
eq('weight refused above the bound', planSetWrite(plan, { exercise: one, weight: SET_LIMITS.maxWeight + 1, reps: 10 }).ok, false);
eq('zero reps refused', planSetWrite(plan, { exercise: one, weight: 30, reps: 0 }).ok, false);
eq('fractional reps refused', planSetWrite(plan, { exercise: one, weight: 30, reps: 8.5 }).ok, false);

// --- water
const account: any = { id: 'u1', username: 'ebrahim', waterIntake: { date: '2026-12-19', glasses: 2, goalGlasses: 11 } };
const water = planWaterWrite(account, { glasses: 3 }, new Date('2026-12-19T12:00:00.000Z'));
eq('water adds to today', water.glasses, 5);
const liters = planWaterWrite(account, { liters: 1 }, new Date('2026-12-19T12:00:00.000Z'));
eq('one litre is four glasses', liters.glasses, 6);
const stale = planWaterWrite({ ...account, waterIntake: { date: '2026-12-18', glasses: 9 } }, { glasses: 1 }, new Date('2026-12-19T12:00:00.000Z'));
eq('a new day starts from zero', stale.glasses, 1);

// --- weight
const w1 = planWeightWrite({ id: 'u1', username: 'ebrahim', bodyWeightHistory: [{ date: '2026-12-18', weight: 80, unit: 'kg' }] } as any, { value: 79.4 }, new Date('2026-12-19T08:00:00.000Z'));
eq('weight accepted', w1.ok, true);
const history: any[] = (w1.patch as any).bodyWeightHistory;
eq('one entry per day', history.length, 2);
eq('today replaced not duplicated', planWeightWrite({ id: 'u1', username: 'ebrahim', bodyWeightHistory: history } as any, { value: 79.1 }, new Date('2026-12-19T20:00:00.000Z')).patch.bodyWeightHistory.length, 2);
eq('absurd weight refused', planWeightWrite({ id: 'u1', username: 'ebrahim' } as any, { value: 900 }).ok, false);
eq('latest weight reply reads the newest', buildLatestWeightReply({ id: 'u1', username: 'ebrahim', bodyWeightHistory: history } as any, 'en').includes('79.4'), true);

// --- answers
const incline = matchPlanExercise(plan, 'incline').matches[0];
const log = findLastExerciseLog([plan], incline);
eq('last log found', Boolean(log), true);
eq('last log keeps its sets', log?.sets.length, 2);
eq('last log reply names the exercise', buildLastExerciseReply(incline, log, 'en').includes('Incline Press'), true);
const summary = computeMonthSummary([plan], new Date('2026-12-19T00:00:00.000Z'));
eq('month counts two sets', summary.sets, 2);
eq('month volume', summary.volumeKg, 40 * 12 + 45 * 10);
eq('month reply has the volume', buildMonthReply(summary, 'en').includes('930'), true);
eq('shortlist is numbered', formatShortlist(matchPlanExercise(plan, 'بنش').matches, 'ar').includes('1.'), true);

let failures = 0;
for (const c of checks) {
  const ok = JSON.stringify(c.got) === JSON.stringify(c.want);
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${c.name}: ${JSON.stringify(c.got)}${ok ? '' : ` (expected ${JSON.stringify(c.want)})`}`);
}
console.log(`\n${checks.length - failures}/${checks.length} checks passed`);
process.exit(failures === 0 ? 0 : 1);
