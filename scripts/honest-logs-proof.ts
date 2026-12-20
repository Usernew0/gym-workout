/**
 * Two surfaces that were telling the owner things the data does not say.
 *
 * The Security Logs panel printed "Local / Browser" in a field that reads as an address,
 * and a HIGH/ELEVATED/LOW verdict over counts that a reader could not see behind. The
 * self-test failed on his own account every run because it looked for a password field the
 * account API strips on purpose. These checks hold both to what the data actually carries.
 */
import fs from 'node:fs';
import path from 'node:path';
import { strings } from '../src/lib/i18n';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};

const read = (relative: string) => fs.readFileSync(path.join(process.cwd(), relative), 'utf8');

const panel = read('src/components/SecurityLogsDashboard.tsx');
const tester = read('src/utils/autoTester.ts');

// ---------- the address field says what it knows ----------
// The one remaining mention is the admin's own address from the server, compared against
// the same placeholder — not an entry being given a made-up address.
check('no entry is given a made-up address', !panel.includes("ipMatch ? ipMatch[1].trim() : 'Local / Browser'"));
// The row now carries three states, not two: no address at all, an address, and a value
// that sits in the address field but is not an address (a hostname, "Local / Browser").
// Each one gets a label that says which of the three it is.
check(
  'an entry with no address renders the honest label',
  panel.includes("!event.extractedIp") &&
    panel.includes("t('sec.noAddress')") &&
    panel.includes("t('sec.unknownOrigin')")
);
check('the honest label exists in both languages', Boolean(strings['sec.noAddress']?.en) && Boolean(strings['sec.noAddress']?.ar));
check(
  'an entry with no address never becomes a per-address threat card',
  panel.includes('const ip = e.extractedIp;') && panel.includes(".filter(([ip, data]) => ip !== '' &&")
);

// ---------- the header states counts, not a verdict ----------
check('no threat-level verdict is shown', !panel.includes("t('sec.threat.' +") && !panel.includes('sec.threatLevel'));
check(
  'the header states the failed sign-ins it counted',
  /\{stats\.failedLogins\}\s*\{stats\.failedLogins === 1 \? t\('sec\.failedSignInOne'\) : t\('sec\.failedSignIns'\)\}/.test(panel)
);
check('and the session-guard entries it counted', panel.includes("stats.tampers} {t('sec.sessionGuard')"));
check('both count labels exist in both languages',
  Boolean(strings['sec.failedSignIns']?.en) && Boolean(strings['sec.failedSignIns']?.ar) &&
  Boolean(strings['sec.sessionGuard']?.en) && Boolean(strings['sec.sessionGuard']?.ar));
check('the repeated-failure cards count log entries, not "incidents"', !panel.includes('} Incidents') && panel.includes("t('sec.logEntries')"));
check('the entry-count label exists in both languages', Boolean(strings['sec.logEntries']?.en) && Boolean(strings['sec.logEntries']?.ar));

// ---------- the self-test asks the API's own question ----------
check('the self-test no longer demands a password field', !tester.includes('!u.password'));
check('it checks the username and the id', tester.includes('users.find(u => !u.username || !u.id)'));
check('it reads the server-held password flag', tester.includes('hasLegacyPassword'));
check('it says a server-held password is normal, not breakage', /held server-side/i.test(tester));

// the shapes the account API really returns, run through both predicates
const apiAccounts = [
  { id: 'user_1795814870316', username: 'ebrahim', hasLegacyPassword: false },
  { id: 'user_wwq_mws0gw78', username: 'instinct', hasLegacyPassword: true },
];
const oldPredicate = (u: any) => !u.username || !u.password || !u.id;
const newPredicate = (u: any) => !u.username || !u.id;
check('the old check flagged his own account every run', apiAccounts.some(oldPredicate));
check('the new check passes on the same accounts', !apiAccounts.some(newPredicate));
check('a genuinely broken account still fails', newPredicate({ id: 'x', username: '' }) && newPredicate({ username: 'y' }));

if (failures.length) {
  console.error(`honest-logs-proof: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`honest-logs-proof: ${passed} checks passed`);
