import { canActAs, publicError, requireAuth } from '../server/security.js';
import { getAdminDb } from '../server/firestoreAdmin.js';
import { fetchFirestoreTelegramConfig, fetchFirestoreUserAccounts } from '../server/telegramBotEngine.js';

/**
 * Rest-timer alerts over Telegram.
 *
 * The browser schedules an alert the moment a rest timer starts, and cancels it if
 * the member pauses or stops. Nothing is sent until a sender calls `tick` after the
 * end time, because a Vercel function cannot hold a timer of its own.
 *
 * Actions: schedule, cancel, tick. Both schedule and cancel need the member's
 * session token; tick needs the cron secret (or an admin token).
 */

const COLLECTION = 'rest_timer_alerts';
const MAX_AHEAD_MS = 10 * 60 * 1000;
const STALE_AFTER_MS = 10 * 60 * 1000;

function alertId(username: string, timerKey: string) {
  const clean = (value: string) => value.toLowerCase().replace(/[^a-z0-9_-]+/g, '_');
  return `${clean(username)}__${clean(timerKey)}`.slice(0, 400);
}

async function chatIdFor(username: string): Promise<string | null> {
  const accounts = await fetchFirestoreUserAccounts();
  const wanted = username.toLowerCase().trim();
  const account = accounts.find(a => String(a.username || '').toLowerCase().trim() === wanted);
  const chatId = String(account?.telegramChatId || '').trim();
  return chatId || null;
}

async function sendTelegram(chatId: string, text: string) {
  const cfg = await fetchFirestoreTelegramConfig().catch(() => null);
  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim() || String(cfg?.botToken || '').trim();
  if (!token) return { ok: false, error: 'No bot token configured' };
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' }),
    });
    const json: any = await res.json().catch(() => ({}));
    return { ok: res.ok && json?.ok !== false, error: json?.description };
  } catch (err: any) {
    return { ok: false, error: publicError(err, 'Telegram send failed') };
  }
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST' && req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }
  const action = String(req.query?.action || req.body?.action || '').trim();

  try {
    const db = await getAdminDb();
    if (!db) return res.status(503).json({ success: false, error: 'Database unavailable' });

    if (action === 'schedule') {
      const claims = requireAuth(req, res);
      if (!claims) return;
      const body = req.body || {};
      const username = String(body.username || '').trim();
      const timerKey = String(body.timerKey || '').trim();
      const endAtMs = Number(body.endAtMs);
      if (!canActAs(claims, username)) return res.status(403).json({ success: false, error: 'Forbidden' });
      if (!username || !timerKey || !Number.isFinite(endAtMs)) {
        return res.status(400).json({ success: false, error: 'username, timerKey and endAtMs are required' });
      }
      const now = Date.now();
      if (endAtMs < now - 5000 || endAtMs > now + MAX_AHEAD_MS) {
        return res.status(400).json({ success: false, error: 'endAtMs must be within the next ten minutes' });
      }
      const chatId = await chatIdFor(username);
      if (!chatId) {
        return res.status(200).json({ success: true, scheduled: false, reason: 'member has no Telegram chat id' });
      }
      await db.collection(COLLECTION).doc(alertId(username, timerKey)).set({
        username,
        timerKey,
        chatId,
        exerciseName: String(body.exerciseName || ''),
        setNumber: Number(body.setNumber) || 0,
        totalSec: Number(body.totalSec) || 0,
        endAtMs,
        sent: false,
        createdAt: new Date().toISOString(),
      });
      return res.status(200).json({ success: true, scheduled: true, endAtMs });
    }

    if (action === 'cancel') {
      const claims = requireAuth(req, res);
      if (!claims) return;
      const body = req.body || {};
      const username = String(body.username || '').trim();
      const timerKey = String(body.timerKey || '').trim();
      if (!username) return res.status(400).json({ success: false, error: 'username is required' });
      if (!canActAs(claims, username)) return res.status(403).json({ success: false, error: 'Forbidden' });
      if (timerKey) {
        await db.collection(COLLECTION).doc(alertId(username, timerKey)).delete();
        return res.status(200).json({ success: true, cancelled: 1 });
      }
      const snap = await db.collection(COLLECTION).where('username', '==', username).get();
      await Promise.all(snap.docs.map((d: any) => d.ref.delete()));
      return res.status(200).json({ success: true, cancelled: snap.docs.length });
    }

    if (action === 'tick') {
      const secret = String(process.env.REST_TIMER_CRON_SECRET || '').trim();
      const provided = String(req.headers['x-cron-secret'] || req.query?.secret || '').trim();
      const cronOk = Boolean(secret) && provided === secret;
      if (!cronOk) {
        const claims = requireAuth(req, res);
        if (!claims) return;
      }
      const snap = await db.collection(COLLECTION).where('sent', '==', false).limit(50).get();
      const now = Date.now();
      const due = snap.docs.filter((d: any) => Number(d.data()?.endAtMs || 0) <= now);
      const results: any[] = [];
      for (const doc of due) {
        const data = doc.data() || {};
        const endAtMs = Number(data.endAtMs || 0);
        // A member can open the app hours later: never send a rest alert that stale.
        if (now - endAtMs > STALE_AFTER_MS) {
          await doc.ref.update({ sent: true, sentAt: new Date().toISOString(), skipped: 'stale' });
          results.push({ id: doc.id, ok: false, skipped: 'stale' });
          continue;
        }
        const text = `⏱ <b>Rest complete</b>\n${data.exerciseName || 'Your set'} — set ${data.setNumber || ''} is ready.`;
        const sent = await sendTelegram(String(data.chatId || ''), text);
        if (sent.ok) await doc.ref.update({ sent: true, sentAt: new Date().toISOString() });
        results.push({ id: doc.id, ok: sent.ok, error: sent.error });
      }
      return res.status(200).json({ success: true, checked: snap.docs.length, due: due.length, results });
    }

    return res.status(400).json({ success: false, error: 'Unknown action' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: publicError(err, 'Rest timer error') });
  }
}
