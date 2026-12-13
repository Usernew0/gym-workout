/**
 * The storage paths, against a real Firestore emulator instead of an in-memory store.
 *
 * Every storage path in this work has only ever run against in-memory doubles, because a
 * live project was out of scope. This closes that gap without touching one: the emulator
 * speaks the same protocol as Firestore, so the same `getAdminDb()` handle, the same
 * transaction and the same reads run here.
 *
 * What it proves, in the order the member and the admin do it:
 *   1. a member saves measurements through the real account-save handler
 *   2. the document reads back with the same values, and the junk that came with them gone
 *   3. an admin renews one member's subscription through the ledger's route
 *   4. the config reads back with the new dates, and the change left an audit line
 *
 * It also covers the account write's edges: a save that names one field leaves the others alone,
 * a key the route does not take never reaches the document, a member cannot grant themselves a
 * role, and a save with no token is refused and changes nothing.
 *
 * Run with a Firestore emulator listening (the config that works is in docs/FREE_SESSIONS.md: the
 * port goes under the `emulators` key, and 8091 is the one that is reliably free here):
 *
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8091 GCLOUD_PROJECT=demo-free \
 *     FIREBASE_SERVICE_ACCOUNT_JSON="$(cat /tmp/sa/sa.json)" \
 *     npx tsx scripts/firestore-emulator-proof.ts
 *
 * The service account is a throwaway key generated locally for the emulator, which ignores it: it
 * lives outside the repository, is never committed, and is deleted when the run ends.
 *
 * With no emulator listening it says so and exits 0: it is a proof, not a gate.
 */
import express from 'express';
import { signToken } from '../server/security.js';
import { getAdminDb } from '../server/firestoreAdmin.js';
import {
  loadEntitlementConfig,
  saveEntitlementConfig,
  setEntitlementStore,
} from '../server/entitlements.js';
import { setActivityLogStore } from '../server/activityLog.js';
import {
  handleAdminEntitlements,
  handleAdminEntitlementsReview,
  handleAdminEntitlementsSubscription,
} from '../server/entitlementApi.js';
import seoHandler from '../api/seo.js';

process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'e'.repeat(48);

let passed = 0;
const failures: string[] = [];
function check(name: string, ok: boolean, detail?: string) {
  if (ok) {
    passed += 1;
    console.log(`  ok   ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    failures.push(name);
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

const ACCOUNT_ID = 'acc-emulator-member';
const USERNAME = 'hassan';

async function main() {
  const host = process.env.FIRESTORE_EMULATOR_HOST || '';
  if (!host) {
    console.log('SKIPPED: FIRESTORE_EMULATOR_HOST is not set, so there is no emulator to talk to.');
    return;
  }
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    console.log('SKIPPED: FIREBASE_SERVICE_ACCOUNT_JSON is not set, so the admin SDK will not start.');
    return;
  }
  const db = await getAdminDb();
  if (!db) {
    console.log('SKIPPED: the admin SDK did not initialise against the emulator.');
    return;
  }

  // The stores stay on their real implementations here: this is the point of the run.
  setEntitlementStore(null);
  setActivityLogStore(null);

  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.all('/api/seo', seoHandler as any);
  app.get('/api/admin/entitlements', handleAdminEntitlements);
  app.get('/api/admin/entitlements/review', handleAdminEntitlementsReview);
  app.post('/api/admin/entitlements/subscription', handleAdminEntitlementsSubscription);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const port = (server.address() as any).port;
  const base = `http://127.0.0.1:${port}`;

  const memberToken = signToken({ typ: 'session', sub: ACCOUNT_ID, u: USERNAME, role: 'user', src: 'userAccount' });
  const adminToken = signToken({ typ: 'session', sub: 'acc-admin', u: 'ebrahim', role: 'admin', src: 'adminAccount' });

  console.log(`\n1. A member saves measurements (emulator at ${host})`);
  {
    await db.collection('userAccounts').doc(ACCOUNT_ID).set({ username: USERNAME, displayName: 'Hassan' }, { merge: true });
    const payload = {
      account: {
        id: ACCOUNT_ID,
        username: USERNAME,
        bodyMeasurements: [
          // Past dates: the sanitizer drops a future date, and this run must not depend on
          // the day it happens to be executed on.
          { id: 'm1', date: '2026-12-01', unit: 'cm', values: { chest: 104, waist: 88.5 }, note: 'morning' },
          { id: 'm2', date: '2026-12-03', unit: 'in', values: { chest: 41, arm: 15.2 } },
          // Junk that must not reach the document.
          { id: 'm3', date: '2026-12-25', unit: 'cm', values: { chest: 104 } },
          { id: 'm4', date: '2026-12-19', unit: 'cm', values: { chest: 820 } },
          { id: 'm5', date: '2026-12-19', unit: 'cm', values: { mystery: 60 } },
          { id: 'm6', date: '2026-12-19', unit: 'stone', values: { chest: 100 } },
        ],
      },
    };
    const res = await fetch(`${base}/api/seo?action=account-save`, {
      method: 'POST',
      headers: { authorization: `Bearer ${memberToken}`, 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const body: any = await res.json().catch(() => null);
    check('the save answers 200', res.status === 200, `${res.status} ${JSON.stringify(body)}`);

    const snap = await db.collection('userAccounts').doc(ACCOUNT_ID).get();
    const stored = snap.exists ? snap.data()?.bodyMeasurements : undefined;
    check('the document holds a measurements list', Array.isArray(stored), typeof stored);
    check('only the two valid entries were stored', Array.isArray(stored) && stored.length === 2, JSON.stringify(stored?.map?.((row: any) => row.id)));
    check('newest first', stored?.[0]?.date === '2026-12-03' && stored?.[1]?.date === '2026-12-01', JSON.stringify(stored?.map?.((row: any) => row.date)));
    check('the unit each entry was typed in is kept', stored?.[0]?.unit === 'in' && stored?.[1]?.unit === 'cm');
    check('the numbers are numbers after a round trip', stored?.[1]?.values?.chest === 104 && stored?.[1]?.values?.waist === 88.5, JSON.stringify(stored?.[1]?.values));
    check('the note survived', stored?.[1]?.note === 'morning', String(stored?.[1]?.note));
    check('the future-dated entry is not in the document', !JSON.stringify(stored).includes('2026-12-25'));
    check('the slipped decimal is not in the document', !JSON.stringify(stored).includes('820'));
    check('the unknown site is not in the document', !JSON.stringify(stored).includes('mystery'));
    check('the bad unit entry is not in the document', !JSON.stringify(stored).includes('stone'));

    const reload = await fetch(`${base}/api/seo?action=account-save`, {
      method: 'POST',
      headers: { authorization: `Bearer ${memberToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ account: { id: ACCOUNT_ID, username: USERNAME, displayName: 'Hassan A' } }),
    });
    check('a save that omits measurements leaves them alone', reload.status === 200, String(reload.status));
    const after = await db.collection('userAccounts').doc(ACCOUNT_ID).get();
    check(
      'and the list is still there on reload',
      Array.isArray(after.data()?.bodyMeasurements) && after.data()?.bodyMeasurements.length === 2,
      JSON.stringify(after.data()?.bodyMeasurements?.length)
    );
  }

  console.log('\n1b. What the account write does at its edges');
  {
    // The save is a merge, so a field it does not mention has to survive it.
    await db.collection('userAccounts').doc(ACCOUNT_ID).set({ username: USERNAME, theme: 'volt', telegramChatId: '4242' }, { merge: true });
    const themed = await fetch(`${base}/api/seo?action=account-save`, {
      method: 'POST',
      headers: { authorization: `Bearer ${memberToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ account: { id: ACCOUNT_ID, username: USERNAME, displayName: 'Hassan B' } }),
    });
    check('a save that names only the display name answers 200', themed.status === 200, String(themed.status));
    const afterTheme = (await db.collection('userAccounts').doc(ACCOUNT_ID).get()).data() || {};
    check(
      'and the fields it did not mention are still there',
      afterTheme.theme === 'volt' && afterTheme.telegramChatId === '4242',
      JSON.stringify({ theme: afterTheme.theme, chat: afterTheme.telegramChatId })
    );
    check('and the measurements are still there too', Array.isArray(afterTheme.bodyMeasurements) && afterTheme.bodyMeasurements.length === 2);

    // A key the route does not accept must not appear in the document.
    const sneaky = await fetch(`${base}/api/seo?action=account-save`, {
      method: 'POST',
      headers: { authorization: `Bearer ${memberToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ account: { id: ACCOUNT_ID, username: USERNAME, role: 'admin', notAField: 'x' } }),
    });
    check('a save carrying fields the route does not take still answers', sneaky.status === 200, String(sneaky.status));
    const afterSneaky = (await db.collection('userAccounts').doc(ACCOUNT_ID).get()).data() || {};
    check('and the member cannot grant themselves a role', afterSneaky.role !== 'admin', String(afterSneaky.role));
    check('and the unknown key is not in the document', afterSneaky.notAField === undefined, String(afterSneaky.notAField));

    // No token, no write.
    const anonymous = await fetch(`${base}/api/seo?action=account-save`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ account: { id: ACCOUNT_ID, username: USERNAME, displayName: 'Nobody' } }),
    });
    check('a save with no token is refused', anonymous.status === 401, String(anonymous.status));
    const afterAnonymous = (await db.collection('userAccounts').doc(ACCOUNT_ID).get()).data() || {};
    check('and nothing changed', afterAnonymous.displayName === 'Hassan B', String(afterAnonymous.displayName));
  }


  console.log('\n2. An admin renews one subscription through the ledger route');
  {
    const pkg = {
      id: 'classic',
      nameEn: 'Classic',
      nameAr: 'كلاسيك',
      charts: { mode: 'list', allowed: ['volume'], max: 1 },
      themes: { mode: 'list', allowed: ['volt'] },
      bot: {
        enabled: true,
        commands: ['workout'],
        dailyMessages: 10,
        dataScope: 'summary',
        memberSend: { enabled: false, perDay: 0 },
        notifications: { water: true, workout: false },
      },
      anatomy: { enabled: true, maxRegions: 2 },
      reference: { enabled: true, maxRegions: 2, maxExercisesPerMuscle: 3, maxVideosPerExercise: 1 },
    };
    const saved = await saveEntitlementConfig(
      {
        version: 1,
        defaultPackageId: 'classic',
        packages: [pkg as any],
        globalDisabled: [],
        assignments: { [USERNAME]: { packageId: 'classic', expiresAt: '2026-12-01T23:59:59.999Z' } },
      },
      'ebrahim'
    );
    check('the config is stored in Firestore', saved.ok === true, saved.ok ? 'ok' : String((saved as any).error));

    const renewed = await fetch(`${base}/api/admin/entitlements/subscription`, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ username: USERNAME, action: 'renew', months: 1 }),
    });
    const renewBody: any = await renewed.json().catch(() => null);
    check('the ledger renew answers 200', renewed.status === 200, `${renewed.status} ${JSON.stringify(renewBody?.error || '')}`);

    const readBack = await loadEntitlementConfig({ fresh: true });
    const assignment = readBack.config.assignments[USERNAME];
    check('the assignment reads back from the database', Boolean(assignment), JSON.stringify(assignment?.packageId));
    check(
      'with a new end date in the future',
      Boolean(assignment?.expiresAt) && Date.parse(assignment!.expiresAt!) > Date.now(),
      String(assignment?.expiresAt)
    );
    check('and the renewal is attributed', assignment?.updatedBy === 'ebrahim', String(assignment?.updatedBy));

    const review = await fetch(`${base}/api/admin/entitlements/review`, {
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const reviewBody: any = await review.json().catch(() => null);
    check('the review reads the config back', review.status === 200 && reviewBody?.config?.version === 2, `${review.status} v${reviewBody?.config?.version}`);
    check('and the change left an audit line in the database', Array.isArray(reviewBody?.log) && reviewBody.log.length >= 1, String(reviewBody?.log?.length));

    const logs = await db.collection('activityLogs').get();
    check('the activity entry is a real document', logs.size >= 1, String(logs.size));
  }

  server.close();
  console.log(`\n${passed} checks passed, ${failures.length} failed`);
  // Explicit: the Firestore client keeps a long-polling connection open, so a script that only
  // returns from main never finishes.
  process.exit(failures.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
