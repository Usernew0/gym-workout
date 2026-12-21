/**
 * The password cell, held to what the data can actually say.
 *
 * The panel offered to reveal a member's password. It could not: the server deletes the
 * field before the account reaches the browser, and what it deletes is a one-way hash. The
 * cell now states whether a password is set and offers the reset that exists.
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

const panel = read('src/components/AdminPanel.tsx');
const api = read('api/seo.ts');
const crypto = read('src/utils/crypto.ts');

// ---------- what is stored is a hash, and the server does not send it ----------
check('the account list deletes the password field', /for \(const key of \['password'/.test(api));
check('the account list reports whether a legacy copy is left', api.includes('hasLegacyPassword'));
check('the 2FA material is stripped too', api.includes("'twoFactorSecret'") && api.includes("'twoFactorBackupCodes'"));
check('current passwords are scrypt hashes only the server can check', crypto.includes("startsWith('scrypt$')"));
check('older passwords are one-way sha256 hashes', crypto.includes('sha256_v1:'));

// ---------- the reveal is gone ----------
check('no member reveal state is left', !panel.includes('visiblePasswordIds') && !panel.includes('showAllUserPasswords'));
check('the eight-dot mask is gone from the member cell', !panel.includes("'••••••••'") || panel.includes('adm.showPassword'));
check(
  'the member cell no longer prints a hash marker',
  !panel.includes('🔒 [SHA-256]'),
);
check(
  'the member cell reads the server flag, not a value',
  panel.includes('hasLegacyPassword') && panel.includes("t('usr.passwordSet')") && panel.includes("t('usr.noPassword')"),
);

// ---------- the reset that does exist is offered instead ----------
check('the cell offers the reset', panel.includes('usr.resetPasswordTip') && panel.includes('data-testid={`reset-password-'));
check('the reset opens the edit form', /const openReset = \(\) => \{\s*setUserFormOpen\(true\);/.test(panel));
check('the reset clears the password box rather than filling it', panel.includes("setEditingPassword('')"));
for (const key of ['usr.passwordSet', 'usr.noPassword', 'usr.resetPasswordTip']) {
  check(`${key} is written in both languages`, Boolean(strings[key]?.en) && Boolean(strings[key]?.ar));
}

if (failures.length) {
  console.error(`password-reveal-proof: ${passed} passed, ${failures.length} failed`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log(`password-reveal-proof: ${passed} checks passed`);
