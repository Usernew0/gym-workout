import { publicError, requireAuth } from '../../server/security.js';
import { sendTelegramDocument } from '../../server/telegramBotEngine.js';
import { surfaceAllowed } from '../../src/lib/gatedSurfaces.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const claims = requireAuth(req, res, { admin: true });
  if (!claims) return;

  // The paid-tier switch, one list of gated surfaces. Empty today, so this is a no-op until the
  // owner says which surfaces a tier actually gates.
  if (!surfaceAllowed('documentSend')) {
    return res.status(403).json({ success: false, error: 'This is not part of your package.' });
  }

  try {
    const { botToken, chatId, fileBase64, filename, mimeType = 'application/octet-stream', caption } = req.body || {};
    const token = (botToken || process.env.TELEGRAM_BOT_TOKEN || '').trim();
    const chat = (chatId || process.env.TELEGRAM_CHAT_ID || '').trim();

    if (!token || !chat) {
      return res.status(400).json({
        success: false,
        error: 'Missing botToken or chatId. Configure your credentials in Admin Panel.',
      });
    }

    if (!fileBase64 || !filename) {
      return res.status(400).json({ success: false, error: 'File content and filename are required.' });
    }

    const buffer = Buffer.from(String(fileBase64), 'base64');
    const result = await sendTelegramDocument(token, chat, buffer, String(filename), String(mimeType), caption);

    if (!result.ok) {
      return res.status(400).json({
        success: false,
        error: result.error || 'Telegram sendDocument returned an error',
      });
    }

    return res.status(200).json({ success: true, messageId: result.messageId });
  } catch (err: any) {
    console.error('Vercel Telegram send-document error:', err);
    return res.status(500).json({ success: false, error: publicError(err, 'Server error') });
  }
}
