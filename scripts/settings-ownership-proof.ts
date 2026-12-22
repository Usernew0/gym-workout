/**
 * The duplicated settings, given one owner each.
 *
 * The failure this guards against is the one that keeps coming back on this project: two
 * implementations of one fact. Here it was the member mirror `publicSettings/app`, which had a
 * builder and a writer in the browser as well as in the server, and `seo_settings/site`, which
 * api/seo reads and writes while the rules never named it.
 *
 * So the checks are about ownership: one builder, one writer, one reader per collection, no
 * rule widened, and the facts a member's screen actually needs still arriving.
 *
 * Run: npx tsx scripts/settings-ownership-proof.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildPublicSettings } from '../api/seo';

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
const seoApi = read('api/seo.ts');
const rules = read('firestore.rules');
const service = read('src/lib/firebaseService.ts');

// ---------------------------------------------------------------------------
// 1. One builder, one writer for the member mirror
// ---------------------------------------------------------------------------
check('exactly one key list, in the server', (seoApi.match(/PUBLIC_SETTING_KEYS = \[/g) || []).length === 1);
check('no second key list in the browser', !/PUBLIC_SETTING_KEYS/.test(service));
check('no mirror builder in the browser', !/export function buildPublicSettings/.test(service));
check('no mirror writer in the browser', !/saveFirestorePublicSettings/.test(service));
check('the browser never writes the mirror', !/setDoc\(\s*doc\(db, 'publicSettings'/.test(service));
check('the browser still reads it (the member path)', /onSnapshot\(\s*doc\(db, 'publicSettings', 'app'\)/.test(service));
check(
  'the server writes the mirror on every settings save',
  /collection\('publicSettings'\)\.doc\('app'\)\.set\(buildPublicSettings\(toSave\)/.test(seoApi)
);

// The facts a member's screen needs still come through the mirror.
const theme = buildPublicSettings({ id: 'appTheme', defaultTheme: 'volt' } as any);
check('mirror carries the default theme', theme.defaultTheme === 'volt');
const security = buildPublicSettings({
  id: 'securityConfig',
  autoLogoutEnabled: true,
  autoLogoutMinutes: 15,
  loginLockoutSeconds: 30,
  loginMaxAttempts: 5,
} as any);
check('mirror carries auto-logout', security.autoLogoutEnabled === true && security.autoLogoutMinutes === 15);
check('mirror carries the lockout', security.loginLockoutSeconds === 30 && security.loginMaxAttempts === 5);
const backdrop = buildPublicSettings({ id: 'loginBackdrop', imageUrl: 'https://x/y.png', dimPercent: 60 } as any);
check('mirror carries the login image', backdrop.imageUrl === 'https://x/y.png' && backdrop.dimPercent === 60);
const telegram = buildPublicSettings({
  id: 'securityConfig',
  telegramConfig: { botToken: 'x', enabled: true, notifyWater: false },
} as any);
check(
  'mirror carries the Telegram flags',
  telegram.telegramBotConfigured === true && telegram.telegramEnabled === true && telegram.telegramNotifyWater === false
);
check('a secret never reaches the mirror', !('password' in security) && !('telegramConfig' in telegram));

// ---------------------------------------------------------------------------
// 2. One owner per collection, stated in the rules, nothing widened
// ---------------------------------------------------------------------------
const block = (name: string) => {
  const at = rules.indexOf(`match /${name}/`);
  if (at < 0) return '';
  const end = rules.indexOf('\n    }', at);
  return end < 0 ? '' : rules.slice(at, end + 7);
};
const publicBlock = block('publicSettings');
check('members can still read the mirror', /allow read: if signedIn\(\);/.test(publicBlock), publicBlock);
check('only the server writes the mirror now', /allow write: if false;/.test(publicBlock), publicBlock);
const seoBlock = block('seo_settings');
check('seo_settings is stated in the rules', seoBlock.length > 0);
check('seo_settings is server-only', /allow read, write: if false;/.test(seoBlock), seoBlock);
const adminBlock = block('adminSettings');
check('adminSettings stays admin-read, client-write-closed', /allow write: if false;/.test(adminBlock), adminBlock);
check('no client write to adminSettings was added', !/allow write: if isAdmin/.test(adminBlock), adminBlock);
const accountBlock = block('userAccounts');
check('userAccounts was not touched', /allow create, delete: if false;/.test(accountBlock), accountBlock);

// One reader for the SEO document: the endpoint that owns it, and nobody in the browser.
check('seo_settings is read and written only by api/seo', (read('api/seo.ts').match(/COLLECTION = 'seo_settings'/g) || []).length === 1);
check('no browser code opens seo_settings', !/seo_settings/.test(read('src/lib/firebaseService.ts')));

console.log(`\n${passed} checks passed, ${failures.length} failed`);
if (failures.length) {
  for (const f of failures) console.log(`  FAIL  ${f}`);
  process.exit(1);
}
