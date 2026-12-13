/**
 * The wiring the app gives the free-session card, without the app.
 *
 * Two things are pinned here. The covered-day sentence comes from the plan's own logged days, so it
 * is a fact about the plan rather than something a caller remembers to pass. And the writer is the
 * only thing that changes when the collection lands: the props the card receives are identical
 * whichever writer is behind them, which is what makes the swap one line.
 */
import { freeSessionCardProps, planDayScan } from '../src/lib/freeSessionMount';
import { fakeWriter, unconfiguredWriter, type FreeSessionWriter } from '../src/lib/freeSessionWriter';
import { matchedExercise, newSession, type FreeSession } from '../src/lib/freeSession';
import type { ExerciseLogEntry } from '../src/types';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) { passed += 1; return; }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};
const eq = (label: string, actual: unknown, expected: unknown) =>
  check(label, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });

const CAIRO = 120;
const planLogs: Record<string, Record<string, ExerciseLogEntry>> = {
  w1: {
    'plan-ex-1': {
      setEntries: [{
        setNumber: 1, weight: '100', reps: '5', unit: 'kg',
        performedAt: '2026-12-13T09:00:00+02:00', performedOffsetMinutes: CAIRO,
      }],
    },
  },
};
const input = { planLogs, offsetMinutes: CAIRO, unit: 'kg' as const, countsForStreak: true };

const sessionOn = (date: string): FreeSession => ({
  ...newSession(date, 1765620000000),
  exercises: [{
    ...matchedExercise(1, { id: 'ex.barbell-bench-press', name: 'Bench Press' }),
    sets: [{ setNumber: 1, weight: '80', reps: '8', unit: 'kg' }],
  }],
});

// ---------------------------------------------------------------- the covered day comes from the plan
const scan = planDayScan(input);
eq('the plan has one logged day', scan.days.map((day) => day.date), ['2026-12-13']);
eq('a session on the plan day is told the day is already covered',
  freeSessionCardProps(sessionOn('2026-12-13'), input, unconfiguredWriter, scan).streak,
  { counts: true, dayAlreadyTrained: true });
eq('a session on a day the plan does not cover is told it is the day itself',
  freeSessionCardProps(sessionOn('2026-12-14'), input, unconfiguredWriter, scan).streak,
  { counts: true, dayAlreadyTrained: false });
eq('when free work is not counted, the card is told so',
  freeSessionCardProps(sessionOn('2026-12-13'), { ...input, countsForStreak: false }, unconfiguredWriter, scan).streak,
  { counts: false, dayAlreadyTrained: true });
const emptyPlan = freeSessionCardProps(sessionOn('2026-12-13'), { ...input, planLogs: undefined }, unconfiguredWriter);
eq('a plan with nothing logged covers no day', emptyPlan.streak.dayAlreadyTrained, false);

// ---------------------------------------------------------------- the writer is the only difference
const propsWithFake = freeSessionCardProps(sessionOn('2026-12-13'), input, fakeWriter(), scan);
const propsWithReal = freeSessionCardProps(sessionOn('2026-12-13'), input, unconfiguredWriter, scan);
eq('the props are identical whichever writer is behind them',
  { ...propsWithFake, writer: 'x' }, { ...propsWithReal, writer: 'x' });
eq('and the streak line does not depend on the writer at all',
  propsWithFake.streak, propsWithReal.streak);
check('both writers answer the same interface, so the swap is one line',
  typeof propsWithFake.writer.save === 'function' && typeof propsWithReal.writer.save === 'function');

// ---------------------------------------------------------------- what each writer answers
const session = sessionOn('2026-12-13');
const unconfigured = await unconfiguredWriter.save(session);
eq('the unconfigured writer never claims a save', unconfigured.ok, false);
eq('and says why', unconfigured.error, 'free-sessions-not-configured');
const landing = fakeWriter();
const landed = await landing.save(session);
eq('a writer that lands answers ok', landed.ok, true);
eq('and receives exactly the session it was given', landing.saved, [session]);
const refusing = fakeWriter({ fail: true });
const refused = await refusing.save(session);
eq('a writer that refuses answers not ok', refused.ok, false);
eq('and stores nothing', refusing.saved.length, 0);

// The card's own contract: it reports saved only on ok, which is why the writers answer this shape.
const writers: FreeSessionWriter[] = [unconfiguredWriter, fakeWriter(), fakeWriter({ fail: true })];
const answers = await Promise.all(writers.map((writer) => writer.save(session)));
eq('every writer answers a boolean and nothing else decides it',
  answers.map((answer) => typeof answer.ok), ['boolean', 'boolean', 'boolean']);

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
