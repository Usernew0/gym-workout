/**
 * The scheduled monthly summary.
 *
 * Runs once a day in the deployment's timezone and does one thing per member: if today is their
 * own due day, ask the package surface whether their package includes this notification, compose
 * the message and hand it to the send path the water and workout pushes already use.
 *
 * Everything it touches outside itself is injected, so the whole decision can be proved without a
 * server, and so this file cannot quietly choose what a paid tier gates: the permission comes from
 * the caller and is used exactly as given.
 *
 * It never throws for one member's failure. A refused chat or a failed send is counted and reported
 * so the run continues for everybody else.
 */
import { scanDays, type DayScan } from '../src/lib/streak.js';
import { trainedDaysFromSessions } from '../src/lib/freeSessionMount.js';
import type { FreeSession } from '../src/lib/freeSession.js';
import type { ExerciseLogEntry, WeightUnit } from '../src/types.js';
import {
  prepareMonthlySend,
  type MonthlyNotification,
  type NotificationPermission,
} from '../src/lib/monthlyNotification.js';
import type { Lang } from '../src/lib/i18n.js';

export interface MonthlyMember {
  /** Stable member id, for the report. */
  id: string;
  /** The member's username, which is what the package surface is asked about. */
  username?: string;
  /** The chat the send path delivers to, already resolved by the caller. */
  chatId?: string;
  /** The member's own local day, YYYY-MM-DD. */
  todayISO: string;
  /** Their saved work, as the streak scanner produces it. */
  scan: DayScan;
  lang: Lang;
}

export interface MonthlyNotificationDeps {
  /** The members to consider this run. The caller decides which are due to be read. */
  listMembers: () => Promise<MonthlyMember[]>;
  /** The package surface's answer for this member. Never inferred here. */
  permission: (member: MonthlyMember) => Promise<NotificationPermission>;
  /** The existing send path: same one the water and workout pushes go through. */
  send: (input: { chatId: string; text: string; kind: 'monthly' }) => Promise<{ ok: boolean; error?: string }>;
  /** Day of the member's own month the summary goes out. */
  dueDay?: number;
  /** Called for each composed message, for a log line or a test. */
  onCompose?: (member: MonthlyMember, message: MonthlyNotification) => void;
}

/**
 * The permission resolver, from the package surface's own gate.
 *
 * The caller passes the gate it already has, so this file still decides nothing about tiers: a
 * member's package answers, and a missing username answers no rather than guessing.
 */
export const permissionFromGate = (
  check: (username: string, kind: 'monthly') => Promise<{ allowed: boolean }>,
) => async (member: MonthlyMember): Promise<NotificationPermission> => {
  if (!member.username) return { allowed: false, reason: 'notification_not_in_package' };
  const answer = await check(member.username, 'monthly');
  return answer.allowed ? { allowed: true } : { allowed: false, reason: 'notification_not_in_package' };
};

export interface MonthlyRunReport {
  considered: number;
  sent: number;
  /** Members the surface refused, with its reason. */
  refused: { id: string; reason: string }[];
  /** Members with nothing to report, or not due today. */
  skipped: { id: string; reason: string }[];
  /** Members whose send path answered not ok, or who have no chat. */
  failed: { id: string; reason: string }[];
}

/**
 * A member's month as they experienced it: the work inside their plans and the work outside them.
 *
 * Both halves go through the same scanner the screens use, so the summary counts what the streak
 * counts. Plan weeks are keyed by plan so two plans cannot collide on `w1`, and a free session joins
 * the day it was done on rather than becoming a second day. Nothing is counted twice: a plan set and
 * a free session are different records, and a session that somehow appears in both is still one day's
 * sets added once per record, which the proof pins.
 */
export function combineMemberScan(input: {
  /** Each plan's own exerciseLogs, keyed by plan id. */
  plans: { id: string; exerciseLogs?: Record<string, Record<string, ExerciseLogEntry>> }[];
  freeSessions?: FreeSession[];
  offsetMinutes: number;
  unit?: WeightUnit;
}): DayScan {
  const logs: Record<string, Record<string, ExerciseLogEntry>> = {};
  for (const plan of input.plans) {
    for (const [week, byExercise] of Object.entries(plan.exerciseLogs || {})) {
      logs[`${plan.id}:${week}`] = byExercise;
    }
  }
  const extraDays = trainedDaysFromSessions(input.freeSessions || [], input.unit || 'kg');
  return scanDays(logs, input.offsetMinutes, input.unit || 'kg', extraDays);
}

/**
 * One run. Returns what happened to every member it looked at, so a log line can say why a member
 * did not get a message rather than leaving it to be guessed.
 */
export async function runMonthlyNotifications(deps: MonthlyNotificationDeps): Promise<MonthlyRunReport> {
  const report: MonthlyRunReport = { considered: 0, sent: 0, refused: [], skipped: [], failed: [] };
  const members = await deps.listMembers();

  for (const member of members) {
    report.considered += 1;

    const outcome = prepareMonthlySend(
      { scan: member.scan, todayISO: member.todayISO, lang: member.lang },
      await deps.permission(member),
      deps.dueDay ?? 1,
    );

    if (outcome.sent === false) {
      // A refusal by the package surface is reported as a refusal, not as a skip: the two mean
      // different things to whoever reads the log.
      if (outcome.reason === 'not-due' || outcome.reason === 'nothing-to-report') {
        report.skipped.push({ id: member.id, reason: outcome.reason });
      } else {
        report.refused.push({ id: member.id, reason: outcome.reason });
      }
      continue;
    }

    if (!member.chatId) {
      report.failed.push({ id: member.id, reason: 'no-chat' });
      continue;
    }

    deps.onCompose?.(member, outcome.message);
    try {
      const answer = await deps.send({
        chatId: member.chatId,
        text: `${outcome.message.title}\n\n${outcome.message.body}`,
        kind: 'monthly',
      });
      if (answer.ok) report.sent += 1;
      else report.failed.push({ id: member.id, reason: answer.error || 'send-refused' });
    } catch (error) {
      report.failed.push({ id: member.id, reason: error instanceof Error ? error.message : 'send-threw' });
    }
  }

  return report;
}
