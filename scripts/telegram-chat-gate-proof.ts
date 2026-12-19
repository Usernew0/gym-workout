/**
 * The chat surface is a package switch, shut everywhere it is not opened.
 *
 * The bot's chat half (free text, buttons, logging from the chat) must not be reachable
 * from a package that has not opened it, so this checks the switch itself against an
 * in-memory config: his package open, every other package shut, and nothing a member's
 * own exception or a stored older package says can open it.
 *
 * Run: npx tsx scripts/telegram-chat-gate-proof.ts
 */
import {
  isChatSurfaceOpen,
  setEntitlementStore,
  type EntitlementStore,
} from '../server/entitlements.js';

const checks: { name: string; got: unknown; want: unknown }[] = [];
const eq = (name: string, got: unknown, want: unknown) => checks.push({ name, got, want });

function memoryStore(config: any): EntitlementStore {
  return {
    async readConfig() {
      return config;
    },
    async writeConfig() {},
    async readUsage() {
      return 0;
    },
    async addUsage() {},
  };
}

const bot = (extra: Record<string, unknown> = {}) => ({
  enabled: true,
  commands: ['workout', 'progress', 'pdf', 'excel', 'water'],
  dailyMessages: 10,
  perCommand: {},
  logWritesPerDay: 60,
  dataScope: 'full',
  memberSend: { enabled: true, perDay: 5 },
  notifications: { water: true, workout: true },
  ...extra,
});

const pkg = (id: string, nameAr: string, botFields: Record<string, unknown>) => ({
  id,
  nameEn: id,
  nameAr,
  charts: { mode: 'all', allowed: [], max: null },
  themes: { mode: 'all', allowed: [], max: null },
  bot: bot(botFields),
  anatomy: { enabled: true, maxRegions: null },
  reference: { enabled: true, maxRegions: null, maxExercisesPerMuscle: null, maxVideosPerExercise: null },
});

/** The live shape: his package carries the chat surface, the other package does not. */
const live = {
  version: 3,
  defaultPackageId: 'package_mxnjiuz7_0',
  packages: [
    pkg('package_mxnjiuz7_0', 'باقة 1', { chatSurface: false }),
    pkg('package_mxuabj0x_1', 'باقة إبراهيم', { chatSurface: true }),
  ],
  assignments: {
    ebrahim: { packageId: 'package_mxuabj0x_1' },
    instinct: { packageId: 'package_mxnjiuz7_0' },
  },
  globalDisabled: [],
};

const open = async (config: any, username: string | null) => {
  setEntitlementStore(memoryStore(config));
  return isChatSurfaceOpen(username);
};

eq('his own package opens the chat surface', await open(live, 'ebrahim'), true);
eq('the other package keeps it shut', await open(live, 'instinct'), false);
eq('a member with no package at all keeps it shut', await open(live, 'nour'), false);
eq('an unlinked chat keeps it shut', await open(live, null), false);

// A stored package saved before this field existed must not open it.
const older = {
  ...live,
  packages: [
    pkg('package_mxuabj0x_1', 'باقة إبراهيم', {}),
    pkg('package_mxnjiuz7_0', 'باقة 1', { chatSurface: false }),
  ],
};
delete (older.packages[0].bot as any).chatSurface;
eq('a package saved before the field existed stays shut', await open(older, 'ebrahim'), false);

// The admin's global veto closes it for everyone, his package included.
eq(
  'the global bot switch closes it',
  await open({ ...live, globalDisabled: ['bot'] }, 'ebrahim'),
  false
);

// A package with the bot closed has no chat surface either.
const botOff = {
  ...live,
  packages: [
    pkg('package_mxnjiuz7_0', 'باقة 1', { chatSurface: false }),
    pkg('package_mxuabj0x_1', 'باقة إبراهيم', { chatSurface: true, enabled: false }),
  ],
};
eq('a closed bot closes the chat surface', await open(botOff, 'ebrahim'), false);

// His own exception cannot open it: the switch belongs to the package.
const overridden = {
  ...live,
  assignments: {
    ebrahim: { packageId: 'package_mxuabj0x_1', overrides: { botEnabled: true } },
    instinct: {
      packageId: 'package_mxnjiuz7_0',
      overrides: { botEnabled: true, chatSurface: true },
    },
  },
};
eq(
  "a member's own exception cannot open it",
  await open(overridden, 'instinct'),
  false
);

setEntitlementStore(null);

let failed = 0;
for (const c of checks) {
  const ok = JSON.stringify(c.got) === JSON.stringify(c.want);
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${c.name}: ${JSON.stringify(c.got)}${ok ? '' : ` (want ${JSON.stringify(c.want)})`}`);
}
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
if (failed) process.exit(1);
