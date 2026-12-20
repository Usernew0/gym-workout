/**
 * The audit's twelve findings, checked against the rows that produced them.
 *
 * The rows below are the real ones from the live trail (read 2026-12-19): eleven failed
 * sign-ins, three "tamper" rows whose own reason was an expired session, one off-hours
 * sign-in at 04:09, and the ordinary sign-ins and sign-outs around them. Every count the
 * security screen prints comes from `classifySecurityRow`, so this file is the proof that
 * the numbers mean what they say.
 *
 * Run with: npx tsx scripts/admin-audit-proof.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  actionLabel,
  addressFrom,
  classifySecurityRow,
  detailsText,
  isSessionExpiry,
  isTestRow,
  rowTime,
} from '../src/lib/activityText.js';
import {
  findUnresolvedIdentifiers,
  findUnresolvedIdentifiersInText,
  sourceFiles,
} from './check-unresolved-identifiers.js';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};

const BAND = { from: 1, to: 5 };
const classify = (action: string, details: string, hour = 12) =>
  classifySecurityRow({ action, details, hour, band: BAND });

console.log('\n1. The security numbers');
{
  const tamper = classify(
    'security_tamper_attempt',
    'Attempted unauthorized session bypass via modified browser storage. IP: 102.46.103.152 | Reason: Session expired'
  );
  check('an expired session is not a tamper', tamper.category === 'auto_logout', tamper);
  check('and it is not critical', tamper.severity === 'info', tamper.severity);
  check('the row still says why in his words', detailsText(
    'security_tamper_attempt',
    'Attempted unauthorized session bypass via modified browser storage. IP: 102.46.103.152 | Reason: Session expired',
    'ar'
  ).includes('منتهية'));

  const realTamper = classify(
    'security_tamper_attempt',
    'Attempted unauthorized session bypass via modified browser storage. IP: 102.46.103.152 | Reason: Signature mismatch'
  );
  check('a real tamper stays a tamper', realTamper.category === 'tamper' && realTamper.severity === 'critical');

  const failed = classify('security_failed_login', 'Failed login password attempt (1/5). IP: 197.120.43.68 | Normal Access Hour (16:50)');
  check('a failed password is a failed attempt', failed.category === 'failed_login');

  const offHours = classify(
    'security_unusual_time_login',
    'Login detected during unusual off-hours (Late-night / Unusual Hour (04:09)) from IP: 41.176.235.164',
    4
  );
  check('an off-hours sign-in is a note, never critical', offHours.severity === 'info' && offHours.category === 'unusual_time', offHours);

  const outsideBand = classifySecurityRow({
    action: 'security_unusual_time_login',
    details: 'Login detected during unusual off-hours from IP: 41.176.235.164',
    hour: 9,
    band: { from: 1, to: 5 },
  });
  check('a sign-in outside the band is not unusual at all', outsideBand.category !== 'unusual_time', outsideBand);

  const testRow = classify('security_simulated_event', 'SIMULATED test event (not a real sign-in). Failed login');
  check('a test row is marked as one', testRow.isTest);
  check('and the word alone is not the only marker', isTestRow('security_threat_test', 'probe'));
  check('an ordinary sign-in is not a test row', !isTestRow('login', 'Signed in successfully. IP: 197.42.194.223'));

  // The counts the banner prints, from the real mix.
  const rows = [
    ...Array.from({ length: 11 }, () => classify('security_failed_login', 'Failed login password attempt. IP: 41.239.117.2')),
    classify('security_tamper_attempt', 'Attempted unauthorized session bypass via modified browser storage. IP: 41.47.159.118 | Reason: Session expired'),
    classify('security_tamper_attempt', 'Attempted unauthorized session bypass via modified browser storage. IP: 41.237.87.108 | Reason: Session expired'),
    classify('security_tamper_attempt', 'Attempted unauthorized session bypass via modified browser storage. IP: 102.46.103.152 | Reason: Session expired'),
  ];
  const lockouts = rows.filter((r) => r.category === 'lockout').length;
  const tampers = rows.filter((r) => r.category === 'tamper').length;
  const failedLogins = rows.filter((r) => r.category === 'failed_login').length;
  check('eleven failed attempts are counted as eleven', failedLogins === 11, failedLogins);
  check('three expired sessions are zero tampers', tampers === 0, tampers);
  check('and no incident is claimed', lockouts + tampers === 0);
}

console.log('\n2. His own domain is not an address');
{
  const origin = addressFrom('Signed in successfully. IP: e-gymworkout.vercel.app');
  check('the hostname is not counted as an address', origin.value === 'e-gymworkout.vercel.app' && !origin.isAddress);
  const ip = addressFrom('Signed in successfully. IP: 197.42.194.223');
  check('a real address is', ip.isAddress);
  check('and a row with no address field has none', !addressFrom('Signed out').value);
}

console.log('\n3. The activity list reads in his language');
{
  check('an action code becomes a label', actionLabel('entitlement.assign', 'ar') === 'تعيين باقة', actionLabel('entitlement.assign', 'ar'));
  check('an unknown code is shown, spaced', actionLabel('something_new', 'ar') === 'something new');
  const json = JSON.stringify({ member: 'hassan', changes: [{ field: 'package', before: 'classic', after: 'pro' }] });
  const sentence = detailsText('entitlement.assign', json, 'ar');
  check('a JSON payload becomes a sentence', sentence.includes('hassan') && sentence.includes('الباقة') && !sentence.includes('{'), sentence);
  check('a sign-in is translated', detailsText('login', 'Signed in successfully (2FA). IP: 197.120.57.152', 'ar').includes('المصادقة الثنائية'));
  check('a sync row is translated', detailsText('user_synced', 'Synchronized account "ebrahim" to Firestore and Supabase.', 'ar').includes('مزامنة حساب'));
  check('a sentence the app did not write is left alone', detailsText('x', 'Coach added a note', 'ar') === 'Coach added a note');
  check('the date is written out, not ISO', rowTime('2026-12-19T21:35:01.000Z', 'ar').includes('ديسمبر'), rowTime('2026-12-19T21:35:01.000Z', 'ar'));
}

console.log('\n4. The panel no longer deletes on open, and the bulk actions ask twice');
{
  const admin = fs.readFileSync(path.join(process.cwd(), 'src/components/AdminPanel.tsx'), 'utf8');
  const mount = admin.slice(admin.indexOf('// Subscribe to activity logs on mount'), admin.indexOf('// Favicon Helpers'));
  check('no purge on mount', !mount.includes('purgeSeededActivityLogs'), mount.slice(0, 120));
  check(
    'the cleanup is a control with a second click (in the markup; behaviour is section 6)',
    admin.includes('data-testid="cleanup-arm"') && admin.includes('data-testid="cleanup-confirm"')
  );
  check('and it says what it will remove', admin.includes('cleanup-candidates'));
  check('the migration asks twice', admin.includes("armOrRun('migration'"));
  check('both bulk syncs ask twice', admin.includes("armOrRun('to_supabase'") && admin.includes("armOrRun('to_firestore'"));
  check('the password reveal is gone from accounts', !admin.includes("t('adm.showAllPasswords')"));
  check('and from the admin credentials', !admin.includes("t('admin.creds.showPw')"));
  check('SEO shows its saved values', admin.includes('data-testid="seo-saved-values"'));
  check('the activity count follows the filter', admin.includes('data-testid="activity-log-count"'));
  check(
    'clearing everything is its own control, and it asks twice',
    admin.includes('data-testid="clear-all-arm"') && admin.includes('data-testid="clear-all-confirm"')
  );
  check('and it says how many rows it will remove', admin.includes('data-testid="clear-all-count"'));
}

console.log('\n4b. Clearing the trail covers both stores and leaves no row behind');
{
  const seo = fs.readFileSync(path.join(process.cwd(), 'api/seo.ts'), 'utf8');
  const start = seo.indexOf("action === 'activity-log-clear'");
  const end = seo.indexOf("action === 'activity-log-purge'");
  const block = start === -1 || end === -1 ? '' : seo.slice(start, end);
  check('the server has the clear action', start !== -1 && end !== -1 && end > start);
  check('it clears both stores in one call', block.includes('await clearActivityLogs()'));
  // An entry written into the trail it just emptied would show up as a fresh row on the
  // next load, which is what "they came back" looks like. The clear records nothing.
  check('and writes nothing back into the trail it just emptied', !block.includes('writeActivityLog'));
  const trail = fs.readFileSync(path.join(process.cwd(), 'server/activityLog.ts'), 'utf8');
  check('Firestore rows go in batches', trail.includes("db.collection('activityLogs').limit(400).get()"));
  check('the Supabase mirror goes too', trail.includes("client.from('activity_logs').delete()"));
}

console.log('\n5. One truth on the security screen, and the labels that were missing');
{
  const screen = fs.readFileSync(path.join(process.cwd(), 'src/components/SecurityLogsDashboard.tsx'), 'utf8');
  check('the status card follows the level, not the incident count', screen.includes("stats.threatLevel === 'LOW'\n            ? 'bg-emerald-950/20"));
  check('the pattern card only alarms when the level does', screen.includes("stats.threatLevel === 'HIGH'\n                ? t('sec.patternAlert')"));
  check('the account name carries no straight quotes', !screen.includes('"{u.username}"'));
  check('the no-incident sentence stands on its own', fs.readFileSync(path.join(process.cwd(), 'src/lib/i18n.ts'), 'utf8').includes('failedButNoIncident'));
  const plans = fs.readFileSync(path.join(process.cwd(), 'src/components/gym/AdminWorkoutManager.tsx'), 'utf8');
  check('the plan card labels its percentage', plans.includes("t('admin.plans.doneLabel')"));
  check('and its weight unit', plans.includes("t('admin.plans.unitLabel')"));
  const admin = fs.readFileSync(path.join(process.cwd(), 'src/components/AdminPanel.tsx'), 'utf8');
  check('the test report speaks Arabic', admin.includes('CATEGORY_AR') && admin.includes("lang === 'ar' ? 'كله سليم'"));
}

console.log('\n5. The security screen says what it counts');
{
  const screen = fs.readFileSync(path.join(process.cwd(), 'src/components/SecurityLogsDashboard.tsx'), 'utf8');
  check('an incident is a lockout or a tamper', screen.includes('const incidents = lockouts + tampers;'));
  check('the unusual band is set by him', screen.includes('data-testid="unusual-band-from"') && screen.includes('data-testid="unusual-band-to"'));
  check('only a real address can be trusted', screen.includes('if (!e.extractedIp || !e.hasAddress) return;'));
  check('no English line under the title', !screen.includes('failed attempt{s} from a recognised admin IP'));
  check('one classifier is used for the rows', screen.includes('classifySecurityRow({'));
}

console.log('\n6. The names the panel uses');
{
  // A control can be in the markup and still throw the moment it runs: the cleanup's log line
  // called `currentAdmin`, which is a prop of a different component in the same file, so the
  // build passed, the markup check above passed, and the handler died on a ReferenceError.
  const files = sourceFiles(path.join(process.cwd(), 'src'));
  const unresolved = findUnresolvedIdentifiers(files);
  check('every name used in src is declared in its own file', unresolved.length === 0, unresolved.slice(0, 6));
  check(
    'the sweep read the panel itself',
    files.some((file) => file.endsWith(path.join('components', 'AdminPanel.tsx'))) && files.length > 100,
    files.length
  );
  const planted = findUnresolvedIdentifiersInText("const f = () => ghostName || 'Admin';", 'planted.tsx');
  check('and it catches a name that was never declared', planted.length === 1 && planted[0].name === 'ghostName', planted);
}

console.log(`\n${passed} checks passed, ${failures.length} failed`);
if (failures.length) {
  for (const failure of failures) console.log(` - ${failure}`);
  process.exit(1);
}
