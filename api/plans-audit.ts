import { publicError, requireAuth } from '../server/security.js';
import { getFirebaseAdmin } from '../server/firestoreAdmin.js';

/**
 * Temporary, read-only audit for the Firestore rules change.
 *
 * The rules gate workoutPlans on `resource.data.ownerUsername == token.u`. If any
 * existing plan lacks that field, or carries a username that no longer matches an
 * account, that member loses access the moment the rules are pasted. This reports
 * aggregate counts only: no plan titles, no usernames, nothing that identifies a
 * member. Any signed-in user may call it because the answer is a count.
 *
 * Remove once the rules are published.
 */
export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }
  const claims = requireAuth(req, res);
  if (!claims) return;

  try {
    const admin = await getFirebaseAdmin();
    const db = admin?.db || null;
    if (!db) {
      return res.status(503).json({ success: false, error: 'Firestore admin access is not configured.' });
    }

    const [plansSnap, usersSnap] = await Promise.all([
      db.collection('workoutPlans').get(),
      db.collection('userAccounts').get(),
    ]);

    const usernames = new Set<string>();
    usersSnap.forEach((doc: any) => {
      const u = String(doc.data()?.username || '').trim().toLowerCase();
      if (u) usernames.add(u);
    });

    let total = 0;
    let missing = 0;
    let notAString = 0;
    let unknownOwner = 0;
    let whitespaceOrCaseIssues = 0;

    plansSnap.forEach((doc: any) => {
      total += 1;
      const data = doc.data() || {};
      const raw = data.ownerUsername;
      if (raw === undefined || raw === null || raw === '') {
        missing += 1;
        return;
      }
      if (typeof raw !== 'string') {
        notAString += 1;
        return;
      }
      const trimmed = raw.trim();
      if (trimmed !== raw) whitespaceOrCaseIssues += 1;
      if (!usernames.has(trimmed.toLowerCase())) unknownOwner += 1;
    });

    return res.status(200).json({
      success: true,
      accounts: usernames.size,
      plans: total,
      missingOwnerUsername: missing,
      ownerUsernameNotAString: notAString,
      ownerUsernameNotAnAccount: unknownOwner,
      ownerUsernameNeedingTrim: whitespaceOrCaseIssues,
    });
  } catch (err: any) {
    console.error('plans-audit error:', err);
    return res.status(500).json({ success: false, error: publicError(err, 'Audit failed'), debug: String((err && (err.message || err.code)) || err) });
  }
}
