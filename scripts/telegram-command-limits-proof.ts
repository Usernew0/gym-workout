/**
 * Per-command daily limits on the bot.
 *
 * A use counts against the command's own ceiling and the shared pool; whichever has
 * less room decides. These are the six cases the limits have to get right, run against
 * an in-memory store so no Firestore is touched.
 *
 * Run: npx tsx scripts/telegram-command-limits-proof.ts
 */
import { checkBotCommandEntitlement, setEntitlementStore, type EntitlementStore } from '../server/entitlements.js';

const checks: { name: string; got: unknown; want: unknown }[] = [];
const eq = (name: string, got: unknown, want: unknown) => checks.push({ name, got, want });

function memoryStore(config: any): EntitlementStore & { counts: Map<string, number> } {
  const counts = new Map<string, number>();
  const key = (u: string, d: string, scope?: string) => `${u.toLowerCase()}_${d}${scope ? `_${scope}` : ''}`;
  return {
    counts,
    async readConfig() {
      return config;
    },
    async writeConfig() {},
    async readUsage(u, d) {
      return counts.get(key(u, d)) || 0;
    },
    async addUsage(u, d, delta) {
      counts.set(key(u, d), (counts.get(key(u, d)) || 0) + delta);
    },
    async reserveUsage(u, d, limit) {
      const used = counts.get(key(u, d)) || 0;
      if (used >= limit) return { granted: false, used };
      counts.set(key(u, d), used + 1);
      return { granted: true, used: used + 1 };
    },
    async reserveScoped(u, d, scope, limit) {
      const used = counts.get(key(u, d, scope)) || 0;
      if (used >= limit) return { granted: false, used };
      counts.set(key(u, d, scope), used + 1);
      return { granted: true, used: used + 1 };
    },
    async releaseScoped(u, d, scope) {
      counts.set(key(u, d, scope), (counts.get(key(u, d, scope)) || 0) - 1);
    },
  };
}

const pkg = (bot: Record<string, unknown>) => ({
  id: 'p1',
  nameEn: 'P',
  nameAr: 'ب',
  charts: { mode: 'all', allowed: [], max: null },
  themes: { mode: 'all', allowed: [], max: null },
  bot: {
    enabled: true,
    commands: ['workout', 'progress', 'pdf', 'excel', 'water'],
    dailyMessages: 10,
    perCommand: {},
    logWritesPerDay: 60,
    dataScope: 'full',
    memberSend: { enabled: true, perDay: 5 },
    notifications: { water: true, workout: true },
    ...bot,
  },
  anatomy: { enabled: true, maxRegions: null },
  reference: { enabled: true, maxRegions: null, maxExercisesPerMuscle: null, maxVideosPerExercise: null },
});

const configWith = (bot: Record<string, unknown>, overrides: Record<string, unknown> = {}) => ({
  version: 1,
  defaultPackageId: 'p1',
  packages: [pkg(bot)],
  assignments: { ebrahim: { packageId: 'p1', overrides } },
  globalDisabled: [],
});

const DAY = new Date('2026-12-19T09:00:00.000Z');
const ask = (command: string, store: any) =>
  checkBotCommandEntitlement('ebrahim', command, { day: DAY }).then((d) => d.gate);

// 1 · every command empty and no cap: the single shared budget the bot has always had
{
  const store = memoryStore(configWith({ dailyMessages: 5, perCommand: {} }));
  setEntitlementStore(store);
  const pdf = [];
  for (let i = 0; i < 6; i += 1) pdf.push((await ask('pdf', store)).allowed);
  eq('all fields empty: five pass then the sixth is refused', pdf, [true, true, true, true, true, false]);
  eq('all fields empty: the pool is shared, another command is refused too', (await ask('progress', store)).allowed, false);
  eq('all fields empty: the refusal reports the one number', (await ask('progress', store)).limit, 5);
}

// 1b · a package saved before these fields existed resolves to that same shared budget
{
  const saved = configWith({ dailyMessages: 4 });
  delete (saved.packages[0].bot as any).perCommand;
  delete (saved.packages[0].bot as any).totalCeiling;
  const store = memoryStore(saved);
  setEntitlementStore(store);
  const both: boolean[] = [];
  for (let i = 0; i < 2; i += 1) both.push((await ask('pdf', store)).allowed);
  for (let i = 0; i < 3; i += 1) both.push((await ask('progress', store)).allowed);
  eq('older package: one budget across two commands', both, [true, true, true, true, false]);
}

// 2 · a command above the default: PDF 8 with the default at 5
{
  const store = memoryStore(configWith({ dailyMessages: 5, perCommand: { pdf: 8 } }));
  setEntitlementStore(store);
  const pdf = [];
  for (let i = 0; i < 9; i += 1) pdf.push((await ask('pdf', store)).allowed);
  eq('PDF 8 above the default: eight pass, the ninth is refused', pdf.filter(Boolean).length, 8);
  eq('PDF 8 above the default: the ninth refused', pdf[8], false);
  const others = [];
  for (let i = 0; i < 6; i += 1) others.push((await ask('progress', store)).allowed);
  eq('the rest still stop at the default 5', others.filter(Boolean).length, 5);
}

// 3 · a command below the default: PDF 3 with the default at 5
{
  const store = memoryStore(configWith({ dailyMessages: 5, perCommand: { pdf: 3 } }));
  setEntitlementStore(store);
  const pdf = [];
  for (let i = 0; i < 4; i += 1) pdf.push((await ask('pdf', store)).allowed);
  eq('PDF 3: three pass, the fourth is refused', pdf.filter(Boolean).length, 3);
  const others = [];
  for (let i = 0; i < 6; i += 1) others.push((await ask('progress', store)).allowed);
  eq('the rest still stop at 5', others.filter(Boolean).length, 5);
}

// 4 · the sum cap binds: PDF 8 with a ceiling of 5
{
  const store = memoryStore(configWith({ dailyMessages: 5, perCommand: { pdf: 8 }, totalCeiling: 5 }));
  setEntitlementStore(store);
  const pdf = [];
  for (let i = 0; i < 6; i += 1) pdf.push((await ask('pdf', store)).allowed);
  eq('ceiling binds: five pass, the sixth is refused', pdf.filter(Boolean).length, 5);
  eq('ceiling binds: the refusal is the ceiling', (await ask('pdf', store)).limit, 5);
}

// 5 · no ceiling: nothing caps the sum across commands
{
  const store = memoryStore(configWith({ dailyMessages: 5, perCommand: { pdf: 8 }, totalCeiling: null }));
  setEntitlementStore(store);
  for (let i = 0; i < 5; i += 1) await ask('progress', store);
  const pdf = [];
  for (let i = 0; i < 8; i += 1) pdf.push((await ask('pdf', store)).allowed);
  eq('no ceiling: PDF still gets its full eight after progress used five', pdf.filter(Boolean).length, 8);
}

// 6 · a member's own number beats the package's
{
  const store = memoryStore(configWith({ dailyMessages: 5, perCommand: { pdf: 8 } }, { botPerCommand: { pdf: 2 } }));
  setEntitlementStore(store);
  const pdf = [];
  for (let i = 0; i < 3; i += 1) pdf.push((await ask('pdf', store)).allowed);
  eq('override beats the package', pdf, [true, true, false]);
  eq('override number is what it reports', (await ask('pdf', store)).limit, 2);
}

// 7 · a member's own sum cap beats the package's
{
  const store = memoryStore(configWith({ dailyMessages: 10, totalCeiling: null }, { botTotalCeiling: 2 }));
  setEntitlementStore(store);
  eq('member ceiling: first allowed', (await ask('pdf', store)).allowed, true);
  eq('member ceiling: second allowed', (await ask('excel', store)).allowed, true);
  eq('member ceiling: third refused', (await ask('progress', store)).allowed, false);
  // The refusal names the member's own sum cap, not the package's (which is empty here).
  eq('member ceiling: the refusal is that cap', (await ask('progress', store)).limit, 2);
}

// 8 · logging is untouched by any of it
{
  const store = memoryStore(configWith({ dailyMessages: 1, perCommand: { pdf: 1 }, totalCeiling: 1 }));
  setEntitlementStore(store);
  await ask('pdf', store);
  await ask('pdf', store);
  const decision = await checkBotCommandEntitlement('ebrahim', 'pdf', { day: DAY });
  eq('logging budget unchanged by the reply limits', decision.entitlements.bot.logWritesPerDay, 60);
}

setEntitlementStore(null);

let failures = 0;
for (const c of checks) {
  const ok = JSON.stringify(c.got) === JSON.stringify(c.want);
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${c.name}: ${JSON.stringify(c.got)}${ok ? '' : ` (expected ${JSON.stringify(c.want)})`}`);
}
console.log(`\n${checks.length - failures}/${checks.length} checks passed`);
process.exit(failures === 0 ? 0 : 1);
