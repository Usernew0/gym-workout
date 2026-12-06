#!/usr/bin/env node
/**
 * OPTIONAL helper: copies password / twoFactor* from userAccounts into a new
 * `userSecrets` collection. It COPIES ONLY: the original userAccounts documents
 * are not modified. Idempotent: running it twice writes the same values.
 *
 * Run it yourself, locally, with a service account (never in the browser):
 *   GOOGLE_APPLICATION_CREDENTIALS=/path/service-account.json \
 *   node scripts/copy-user-secrets.mjs [--dry-run]
 *
 * Firestore rules for `userSecrets` (add when you publish the Phase 2 rules):
 *   match /userSecrets/{userId} { allow read, write: if false; }  // server only
 */
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const dryRun = process.argv.includes('--dry-run');
const app = initializeApp({ credential: applicationDefault() });
const db = getFirestore(app);

const snap = await db.collection('userAccounts').get();
let copied = 0;
let skipped = 0;

for (const doc of snap.docs) {
  const d = doc.data() || {};
  if (!d.password && !d.twoFactorSecret) {
    skipped++;
    continue;
  }
  const payload = {
    username: d.username || doc.id,
    passwordHash: d.password || null,
    twoFactorEnabled: Boolean(d.twoFactorEnabled),
    twoFactorSecret: d.twoFactorSecret || null,
    twoFactorBackupCodes: Array.isArray(d.twoFactorBackupCodes) ? d.twoFactorBackupCodes : null,
    twoFactorCreatedAt: d.twoFactorCreatedAt || null,
    source: 'copy_from_userAccounts',
    copiedAt: new Date().toISOString(),
  };
  if (dryRun) {
    console.log('[dry-run] would copy', doc.id);
  } else {
    await db.collection('userSecrets').doc(doc.id).set(payload, { merge: true });
  }
  copied++;
}

console.log(`${dryRun ? '[dry-run] ' : ''}copied: ${copied}, skipped (no secrets): ${skipped}`);
process.exit(0);
