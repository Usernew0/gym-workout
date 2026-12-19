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

// 1 · both have room
{
  const store = memoryStore(configWith({ dailyMessages: 10, perCommand: { pdf: 3 } }));
  setEntitlementStore(store);
  const gate = await ask('pdf', store);
  eq('both have room: allowed', gate.allowed, true);
  eq('both have room: reports the tighter ceiling', gate.limit, 3);
  eq('both have room: one left on the command', gate.remaining, 2);
}

// 2 · the command's own number blocks while the pool has room
{
  const store = memoryStore(configWith({ dailyMessages: 10, perCommand: { pdf: 1 } }));
  setEntitlementStore(store);
  await ask('pdf', store);
  const blocked = await ask('pdf', store);
  eq('command cap blocks', blocked.allowed, false);
  eq('command cap is what it reports', blocked.limit, 1);
  const other = await ask('progress', store);
  eq('another command still has the pool', other.allowed, true);
}

// 3 · the pool blocks while the command has room, and gives its slot back
{
  const store = memoryStore(configWith({ dailyMessages: 1, perCommand: { progress: 5 } }));
  setEntitlementStore(store);
  await ask('progress', store);
  const blocked = await ask('progress', store);
  eq('pool blocks', blocked.allowed, false);
  eq('pool is what it reports', blocked.limit, 1);
  const scoped = store.counts.get('ebrahim_2026-12-19_progress');
  eq('the refused use gave its command slot back', scoped, 1);
}

// 4 · an empty per-command number inherits the pool
{
  const store = memoryStore(configWith({ dailyMessages: 2, perCommand: {} }));
  setEntitlementStore(store);
  eq('inherit: first allowed', (await ask('pdf', store)).allowed, true);
  eq('inherit: second allowed', (await ask('excel', store)).allowed, true);
  const third = await ask('workout', store);
  eq('inherit: the pool is the only ceiling', third.allowed, false);
  eq('inherit: reports the pool', third.limit, 2);
}

// 5 · a member's own number beats the package's
{
  const store = memoryStore(configWith({ dailyMessages: 10, perCommand: { pdf: 5 } }, { botPerCommand: { pdf: 2 } }));
  setEntitlementStore(store);
  eq('override: first allowed', (await ask('pdf', store)).allowed, true);
  eq('override: second allowed', (await ask('pdf', store)).allowed, true);
  const third = await ask('pdf', store);
  eq('override beats the package', third.allowed, false);
  eq('override number is what it reports', third.limit, 2);
}

// 6 · a package with all four empty behaves exactly as before
{
  const store = memoryStore(configWith({ dailyMessages: 3, perCommand: {} }));
  setEntitlementStore(store);
  const results = [];
  for (let i = 0; i < 4; i += 1) results.push((await ask('pdf', store)).allowed);
  eq('unchanged: three allowed then blocked', results, [true, true, true, false]);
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
