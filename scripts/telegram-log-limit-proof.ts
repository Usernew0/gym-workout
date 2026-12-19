/**
 * The chat's logging budget is a package number, not a constant.
 *
 * Run: npx tsx scripts/telegram-log-limit-proof.ts
 */
import { normalizeEntitlementConfig, resolveEntitlements } from '../src/lib/entitlements.js';

const checks: { name: string; got: unknown; want: unknown }[] = [];
const eq = (name: string, got: unknown, want: unknown) => checks.push({ name, got, want });

const pkg = (bot: Record<string, unknown>) => ({
  id: 'p1',
  nameEn: 'P',
  nameAr: 'ب',
  charts: { mode: 'all', allowed: [], max: null },
  themes: { mode: 'all', allowed: [], max: null },
  bot: { enabled: true, commands: ['workout'], dailyMessages: 5, dataScope: 'summary', memberSend: { enabled: true, perDay: 5 }, notifications: { water: true, workout: true }, ...bot },
  anatomy: { enabled: true, maxRegions: null },
  reference: { enabled: true, maxRegions: null, maxExercisesPerMuscle: null, maxVideosPerExercise: null },
});

const config = (bot: Record<string, unknown>) =>
  normalizeEntitlementConfig({ version: 1, defaultPackageId: 'p1', packages: [pkg(bot)], assignments: { ebrahim: { packageId: 'p1', overrides: {} } }, globalDisabled: [] });

const before = config({});
eq('a package saved before the field logs 60', before.packages[0].bot.logWritesPerDay, 60);
const raised = config({ logWritesPerDay: 120 });
eq('an admin can raise it', raised.packages[0].bot.logWritesPerDay, 120);
const lowered = config({ logWritesPerDay: 10 });
eq('an admin can lower it', lowered.packages[0].bot.logWritesPerDay, 10);
const uncapped = config({ logWritesPerDay: null });
eq('empty in the panel means no cap', uncapped.packages[0].bot.logWritesPerDay, null);
eq('resolution carries it to the member', resolveEntitlements(lowered, 'ebrahim').bot.logWritesPerDay, 10);
const closed = normalizeEntitlementConfig({ version: 1, defaultPackageId: 'p1', packages: [pkg({ enabled: false, logWritesPerDay: 40 })], assignments: { ebrahim: { packageId: 'p1', overrides: {} } }, globalDisabled: [] });
eq('a closed bot logs nothing', resolveEntitlements(closed, 'ebrahim').bot.logWritesPerDay, 0);

// --- per-member exceptions, falling back to the package
const withMember = (overrides: Record<string, unknown>) =>
  normalizeEntitlementConfig({
    version: 1,
    defaultPackageId: 'p1',
    packages: [pkg({ dailyMessages: 5, logWritesPerDay: 60 })],
    assignments: { ebrahim: { packageId: 'p1', overrides } },
    globalDisabled: [],
  });
eq('no exception follows the package', resolveEntitlements(withMember({}), 'ebrahim').bot.logWritesPerDay, 60);
eq('member logs more than the package', resolveEntitlements(withMember({ botLogWritesPerDay: 200 }), 'ebrahim').bot.logWritesPerDay, 200);
eq('member logs less than the package', resolveEntitlements(withMember({ botLogWritesPerDay: 5 }), 'ebrahim').bot.logWritesPerDay, 5);
eq('member reply budget already overridable', resolveEntitlements(withMember({ botDailyMessages: 30 }), 'ebrahim').bot.dailyMessages, 30);
eq('both numbers can differ at once', [
  resolveEntitlements(withMember({ botDailyMessages: 30, botLogWritesPerDay: 7 }), 'ebrahim').bot.dailyMessages,
  resolveEntitlements(withMember({ botDailyMessages: 30, botLogWritesPerDay: 7 }), 'ebrahim').bot.logWritesPerDay,
], [30, 7]);
eq('another member keeps the package numbers', resolveEntitlements(withMember({ botLogWritesPerDay: 7 }), 'instinct').bot.logWritesPerDay, 60);

let failures = 0;
for (const c of checks) {
  const ok = JSON.stringify(c.got) === JSON.stringify(c.want);
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${c.name}: ${JSON.stringify(c.got)}${ok ? '' : ` (expected ${JSON.stringify(c.want)})`}`);
}
console.log(`\n${checks.length - failures}/${checks.length} checks passed`);
process.exit(failures === 0 ? 0 : 1);
