/**
 * The scheduled entry point for the monthly summary.
 *
 * A cron hits this route once a day. It authenticates the caller as the scheduler, reads the members
 * who have a chat, runs the same runMonthlyNotifications the proofs cover, and answers with the
 * report. It composes nothing and decides nothing itself: the message, the due day and the package
 * answer all live behind that function.
 *
 * Two things it is careful about. It refuses to run without CRON_SECRET, so a deployment that has not
 * set one cannot be triggered by anyone who guesses the path. And it sends through the same Telegram
 * call the water and workout pushes use, with the server's own bot token, never one supplied by a
 * caller.
 */
import { fetchFirestoreTelegramConfig } from '../server/telegramBotEngine.js';
import { checkBotNotificationEntitlement } from '../server/entitlements.js';
import {
  combineMemberScan,
  permissionFromGate,
  runMonthlyNotifications,
  type MonthlyMember,
  type MonthlyRunReport,
} from '../server/monthlyNotification.js';
import { getAdminDb } from '../server/firestoreAdmin.js';
import type { FreeSession } from '../src/lib/freeSession.js';
import type { ExerciseLogEntry } from '../src/types.js';

const localDayIn = (timeZone: string, now: Date): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

/**
 * Members with a linked chat, their own local day, and their month as they lived it.
 *
 * Both kinds of work are read: the sets inside each of their plans, and the sessions outside them.
 * The composition is combineMemberScan, the same helper the proof covers, so the summary counts what
 * the streak counts and a plan week cannot collide with another plan's.
 */
async function listMonthlyMembers(now: Date): Promise<MonthlyMember[]> {
  const db = await getAdminDb();
  if (!db) return [];
  const snapshot = await db.collection('users').where('telegramChatId', '!=', '').get();
  const members: MonthlyMember[] = [];

  for (const doc of snapshot.docs) {
    const data = doc.data();
    const timeZone = typeof data.timezone === 'string' && data.timezone ? data.timezone : 'UTC';
    const todayISO = localDayIn(timeZone, now);
    const unit = data.unit === 'lbs' ? 'lbs' : 'kg';

    const plans = await db.collection('workoutPlans')
      .where('ownerUid', '==', doc.id).get()
      .catch(() => null);
    const sessions = await db.collection('freeSessions')
      .where('ownerUid', '==', doc.id).get()
      .catch(() => null);

    members.push({
      id: doc.id,
      username: data.username,
      chatId: data.telegramChatId,
      todayISO,
      lang: data.lang === 'ar' ? 'ar' : 'en',
      scan: combineMemberScan({
        plans: (plans?.docs || []).map((row: any) => ({
          id: row.id,
          exerciseLogs: row.data()?.exerciseLogs as Record<string, Record<string, ExerciseLogEntry>> | undefined,
        })),
        freeSessions: (sessions?.docs || []).map((row: any) => ({
          id: row.id,
          ...row.data(),
        })) as FreeSession[],
        offsetMinutes: 0,
        unit,
      }),
    });
  }
  return members;
}

export default async function handler(req: any, res: any) {
  const secret = (process.env.CRON_SECRET || '').trim();
  if (!secret) {
    return res.status(503).json({ success: false, error: 'Scheduled sending is not configured.' });
  }
  const presented = String(req.headers?.authorization || '').replace(/^Bearer\s+/i, '');
  if (presented !== secret) {
    return res.status(401).json({ success: false, error: 'Unauthorized' });
  }

  try {
    const cfg = await fetchFirestoreTelegramConfig().catch(() => null);
    const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim() || (cfg?.botToken || '').trim();
    if (!token) {
      return res.status(503).json({ success: false, error: 'No bot token configured.' });
    }

    const report: MonthlyRunReport = await runMonthlyNotifications({
      listMembers: () => listMonthlyMembers(new Date()),
      // The gate learns the monthly kind in its own patch; until that lands the cast is the only
      // thing standing between this file and a type error, and it disappears with the patch.
      permission: permissionFromGate((username, kind) =>
        checkBotNotificationEntitlement(username, kind as Parameters<typeof checkBotNotificationEntitlement>[1])),
      send: async ({ chatId, text }) => {
        const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
        });
        const body = (await response.json().catch(() => null)) as any;
        return response.ok && body?.ok ? { ok: true } : { ok: false, error: body?.description || 'telegram-rejected' };
      },
    });

    return res.status(200).json({ success: true, report });
  } catch (error) {
    return res.status(500).json({ success: false, error: 'Scheduled run failed.' });
  }
}
