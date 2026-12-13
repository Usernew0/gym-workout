/**
 * The monthly summary a member can be sent, and the rules for who is due one.
 *
 * This is the part that decides and writes; it does not send. A scheduled function asks it who is
 * due, and hands the composed message to the same send path the water and workout pushes use. The
 * split is deliberate: what the message says is provable here, and whether a member may receive it
 * is not this module's decision.
 *
 * Three rules.
 *
 * 1. The month is the member's own: their local day decides whether today is the due day, and the
 *    summary is the calendar month before it.
 * 2. Nothing is claimed that the month did not hold. A month with no training day says so and is
 *    not sent as if it had numbers.
 * 3. Whether the member's package includes this notification is answered by the caller, from the
 *    package surface. A refusal is honoured as given: this module never decides what a paid tier
 *    gates, and an empty switch stays empty.
 */
import type { DayScan, MonthReport } from './streak.js';
import { monthReport, streaks } from './streak.js';
import { phraseForCount } from './counts.js';
import type { Lang } from './i18n.js';

export interface MonthlyNotificationInput {
  /** The member's saved sessions, as the streak scanner already produces them. */
  scan: DayScan;
  /** The member's local day, YYYY-MM-DD. */
  todayISO: string;
  lang: Lang;
  /** Day of the member's own month the summary goes out. */
  dueDay?: number;
}

export interface MonthlyNotification {
  /** The month the summary is about, YYYY-MM. */
  month: string;
  title: string;
  body: string;
  /** What the message is built from, so a caller can log or test it without parsing text. */
  numbers: { trainedDays: number; workingSets: number; volumeKg: number; longestRun: number };
}

/** The calendar month before the member's own day, as YYYY-MM. */
export function previousMonthOf(todayISO: string): string {
  const [year, month] = todayISO.split('-').map((part) => parseInt(part, 10));
  if (!Number.isFinite(year) || !Number.isFinite(month)) return '';
  const previous = month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
  return `${previous.year}-${String(previous.month).padStart(2, '0')}`;
}

/** True when the member's own day is the day their summary goes out. */
export function isMonthlyNotificationDay(todayISO: string, dueDay = 1): boolean {
  const day = parseInt(todayISO.split('-')[2] || '', 10);
  return Number.isFinite(day) && day === dueDay;
}

/**
 * The message, or null when the month has nothing to report.
 *
 * A month with no training day is not sent: a summary that says zero every month is a notification
 * a member turns off, and it would also be the only one they could not check against their log.
 */
export function composeMonthlyNotification(input: MonthlyNotificationInput): MonthlyNotification | null {
  const month = previousMonthOf(input.todayISO);
  if (!month) return null;
  const report: MonthReport = monthReport(input.scan, month);
  if (report.trainedDays === 0) return null;

  const run = streaks(input.scan.days, input.todayISO);
  const { lang } = input;
  const trained = phraseForCount(lang, 'day', report.trainedDays);
  const sets = phraseForCount(lang, 'set', report.workingSets);
  const volume = `${Math.round(report.volumeKg).toLocaleString('en-US')} kg`;

  const title = lang === 'ar' ? `ملخص شهر ${month}` : `Your ${month} in the gym`;
  const body = lang === 'ar'
    ? `${trained} تمرين، ${sets}، ${volume}. أطول سلسلة لحد دلوقتي: ${phraseForCount(lang, 'day', run.longest)}.`
    : `${trained} trained, ${sets}, ${volume}. Longest run so far: ${phraseForCount(lang, 'day', run.longest)}.`;

  return {
    month,
    title,
    body,
    numbers: {
      trainedDays: report.trainedDays,
      workingSets: report.workingSets,
      volumeKg: report.volumeKg,
      longestRun: run.longest,
    },
  };
}

/** What the caller's package surface answered about this notification. */
export interface NotificationPermission {
  allowed: boolean;
  reason?: string;
}

export type MonthlySendOutcome =
  | { sent: true; message: MonthlyNotification }
  | { sent: false; reason: 'not-due' | 'nothing-to-report' | 'not-in-package' | string };

/**
 * Decide and compose, honouring the package surface exactly as it answers.
 *
 * The caller supplies the permission from the package surface; this function never guesses it and
 * never widens it. `not-in-package` is returned with the surface's own reason attached, so a log
 * line says why nothing went out.
 */
export function prepareMonthlySend(
  input: MonthlyNotificationInput,
  permission: NotificationPermission,
  dueDay = 1,
): MonthlySendOutcome {
  if (!isMonthlyNotificationDay(input.todayISO, dueDay)) return { sent: false, reason: 'not-due' };
  if (!permission.allowed) return { sent: false, reason: permission.reason || 'not-in-package' };
  const message = composeMonthlyNotification(input);
  if (!message) return { sent: false, reason: 'nothing-to-report' };
  return { sent: true, message };
}
