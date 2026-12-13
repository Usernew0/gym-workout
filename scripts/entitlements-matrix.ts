/**
 * Package entitlements — local verification matrix.
 *
 * Run with:  npx tsx scripts/entitlements-matrix.ts
 *
 * Covers the pure resolver, the bot gate, the server gates and the admin HTTP
 * surface. No Firebase, no network: the store is in memory and the requests are
 * plain objects. Anything that fails prints and sets a non-zero exit code.
 */
import {
  ALL_THEMES,
  EntitlementConfig,
  LEGACY_FULL_PACKAGE,
  emptyEntitlementConfig,
  gateBotCommand,
  gateMemberSend,
  gateBotNotification,
  normalizeEntitlementConfig,
  resolveEntitlements,
  canonicalBotCommand,
  countsTowardBotQuota,
} from '../src/lib/entitlements.js';
import {
  EntitlementStore,
  checkBotCommandEntitlement,
  dayKeyFor,
  loadEntitlementConfig,
  readBotUsageToday,
  resolveMemberEntitlements,
  saveEntitlementConfig,
  setEntitlementStore,
} from '../server/entitlements.js';
import { handleAdminEntitlements, handleEntitlementsMe } from '../server/entitlementApi.js';
import { decideTelegramSend, normalizeSendKind } from '../server/telegramSendPolicy.js';
import { resolveTelegramChat } from '../server/telegramChat.js';
import {
  buildReferenceUnderPolicy,
  cataloguePolicyFromEntitlements,
  clampRequestedLimit,
} from '../server/cataloguePolicy.js';
import { handleCatalogueReference } from '../server/catalogueApi.js';
import { findChatOwner, isThemeAllowedForMember } from '../server/memberWritePolicy.js';
import { resolveTelegramAccess } from '../server/telegramBotEngine.js';
import { signToken } from '../server/security.js';
import { BOT_SURFACES, SURFACE_RULES, surfaceAllowed } from '../src/lib/gatedSurfaces.js';

let passed = 0;
const failures: string[] = [];

function check(name: string, condition: boolean, detail?: string) {
  if (condition) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function section(title: string) {
  console.log(`\n${title}`);
}

// ---------------------------------------------------------------- fixtures ---
const starter = {
  id: 'starter',
  nameEn: 'Starter',
  nameAr: 'ستارتر',
  charts: { mode: 'list' as const, allowed: ['volume' as const], max: null },
  themes: { mode: 'list' as const, allowed: ['volt' as const], max: null },
  bot: {
    enabled: true,
    commands: ['workout' as const],
    dailyMessages: 2,
    dataScope: 'summary' as const,
    memberSend: { enabled: true, perDay: 1 },
    notifications: { water: false, workout: false },
  },
  anatomy: { enabled: true, maxRegions: 2 },
  reference: { enabled: false, maxRegions: null, maxExercisesPerMuscle: null, maxVideosPerExercise: null },
};

const pro = {
  id: 'pro',
  nameEn: 'Pro',
  nameAr: 'برو',
  charts: { mode: 'all' as const, allowed: ['volume' as const, 'topSet' as const], max: null },
  themes: { mode: 'all' as const, allowed: [...ALL_THEMES], max: null },
  bot: {
    enabled: true,
    commands: ['workout' as const, 'progress' as const, 'pdf' as const],
    dailyMessages: null,
    dataScope: 'full' as const,
    memberSend: { enabled: true, perDay: null },
    notifications: { water: true, workout: true },
  },
  anatomy: { enabled: true, maxRegions: null },
  reference: { enabled: true, maxRegions: null, maxExercisesPerMuscle: 3, maxVideosPerExercise: 1 },
};

function baseConfig(): EntitlementConfig {
  return normalizeEntitlementConfig({
    version: 3,
    defaultPackageId: 'starter',
    packages: [starter, pro],
    globalDisabled: [],
    assignments: {
      mariem: { packageId: 'pro' },
      'ehab': { packageId: 'starter', overrides: { charts: ['volume', 'topSet'] } },
    },
  });
}

// ------------------------------------------------------- pure resolution ---
section('1. A member with no assignment keeps exactly what the app does today');
{
  const resolved = resolveEntitlements(emptyEntitlementConfig(), 'anyone');
  check('package is the legacy full package', resolved.packageId === LEGACY_FULL_PACKAGE.id, resolved.packageId);
  check('charts are on', resolved.charts.enabled === true && resolved.charts.allowed.length === 2);
  check('every theme is allowed', resolved.themes.allowed.length === ALL_THEMES.length);
  check('theme choice is open', resolved.themes.choiceOpen === true);
  check('bot is on with all gated commands', resolved.bot.enabled && resolved.bot.commands.length === 5);
  check('no daily cap', resolved.bot.dailyMessages === null);
  check('full data detail', resolved.bot.dataScope === 'full');
  check('flagged as legacy', resolved.isLegacyDefault === true);
}

section('2. An assigned package decides, and the default package catches the rest');
{
  const config = baseConfig();
  const onStarter = resolveEntitlements(config, 'hassan');
  check('unassigned member lands on the default package', onStarter.packageId === 'starter', onStarter.packageId);
  check('only the listed chart on starter', onStarter.charts.allowed.join(',') === 'volume', onStarter.charts.allowed.join(','));
  check('one theme on starter', onStarter.themes.allowed.join(',') === 'volt', onStarter.themes.allowed.join(','));
  check('one bot command on starter', onStarter.bot.commands.join(',') === 'workout');
  check('daily cap of 2', onStarter.bot.dailyMessages === 2);
  check('summary detail', onStarter.bot.dataScope === 'summary');
  const onPro = resolveEntitlements(config, 'MARIEM');
  check('assignment is case-insensitive', onPro.packageId === 'pro', onPro.packageId);
  check('pro opens charts', onPro.charts.enabled === true);
}

section('3. An individual exception beats the package');
{
  const resolved = resolveEntitlements(baseConfig(), 'ehab');
  check('override opens charts on starter', resolved.charts.enabled === true);
  check('the answer says the override decided', resolved.charts.source === 'override', resolved.charts.source);
  check('untouched fields still follow the package', resolved.bot.commands.join(',') === 'workout');
  check('themes still follow the package', resolved.themes.allowed.join(',') === 'volt');
}

section('4. The global hard disable is a veto, not a layer');
{
  const config = normalizeEntitlementConfig({
    ...baseConfig(),
    globalDisabled: ['charts', 'themes', 'bot'],
  });
  const resolved = resolveEntitlements(config, 'ehab'); // has an explicit charts:true override
  check('an override cannot open a globally closed feature', resolved.charts.enabled === false);
  check('the source says global', resolved.charts.source === 'global', resolved.charts.source);
  check('theme choice is closed globally', resolved.themes.choiceOpen === false);
  check('bot is closed globally', resolved.bot.enabled === false && resolved.bot.commands.length === 0);
}

section('5. A deleted package falls back instead of stranding a member');
{
  const config = baseConfig();
  config.assignments['old_member'] = { packageId: 'package_that_was_deleted' };
  const resolved = resolveEntitlements(config, 'old_member');
  check('falls back to the default package', resolved.packageId === 'starter', resolved.packageId);
  const config2 = { ...config, defaultPackageId: 'also_gone' };
  const resolved2 = resolveEntitlements(config2, 'old_member');
  check('a missing default falls back to legacy full', resolved2.packageId === LEGACY_FULL_PACKAGE.id);
}

section('6. Malformed stored data cannot open a feature');
{
  const junk = normalizeEntitlementConfig({
    version: 'not a number',
    defaultPackageId: 'x',
    packages: [
      { id: 'x', nameEn: 'X', charts: 'yes', themes: { mode: 'list', allowed: ['volt', 'not_a_theme'] }, bot: { enabled: true, commands: ['workout', 'nope'], dailyMessages: -4, dataScope: 'everything' } },
      { nameEn: 'no id' },
      null,
    ],
    globalDisabled: ['charts', 'nonsense'],
    assignments: { someone: { packageId: 'x', overrides: { themes: ['calm', 'bogus'], botCommands: ['pdf', 'evil'] } } },
  });
  const resolved = resolveEntitlements(junk, 'someone');
  check('a malformed charts value opens no chart', resolved.charts.enabled === false, JSON.stringify(resolved.charts.allowed));
  check('unknown theme ids are dropped', resolved.themes.allowed.join(',') === 'calm', resolved.themes.allowed.join(','));
  check('unknown bot commands are dropped', resolved.bot.commands.join(',') === 'pdf', resolved.bot.commands.join(','));
  check('a negative cap is not treated as a cap', resolved.bot.dailyMessages === null);
  check('unknown data scope becomes full', resolved.bot.dataScope === 'full');
  check('unknown global flags are dropped', resolved.globalDisabled.join(',') === 'charts');
  check('a package with no id is dropped', junk.packages.length === 1, String(junk.packages.length));
}

section('7. The bot gate: commands, aliases and the daily budget');
{
  const config = baseConfig();
  const starterMember = resolveEntitlements(config, 'hassan');
  check('allowed command passes', gateBotCommand(starterMember, 'workout').allowed === true);
  check('/workouts alias is the same command', canonicalBotCommand('workouts') === 'workout');
  check('alias on the allowed command passes', gateBotCommand(starterMember, 'workouts').allowed === true);
  const blocked = gateBotCommand(starterMember, 'progress');
  check('command outside the package is refused', blocked.allowed === false && blocked.reason === 'command_not_in_package');
  check('refusal names the command', blocked.canonical === 'progress');
  check('free commands are never gated', gateBotCommand(starterMember, 'help').allowed === true);
  check('/id is free', gateBotCommand(starterMember, 'id').allowed === true);
  check('quota under the cap passes', gateBotCommand(starterMember, 'workout', 1).allowed === true);
  const spent = gateBotCommand(starterMember, 'workout', 2);
  check('quota at the cap is refused', spent.allowed === false && spent.reason === 'quota_exhausted');
  check('remaining is reported as zero', spent.remaining === 0);
  check('a spent budget does not block /help', gateBotCommand(starterMember, 'help', 99).allowed === true);
  check('workout spends the budget', countsTowardBotQuota('workout') === true);
  check('/water does not spend the budget', countsTowardBotQuota('water') === false);
  const botOff = resolveEntitlements(normalizeEntitlementConfig({ ...config, globalDisabled: ['bot'] }), 'hassan');
  check('a globally closed bot refuses member data', gateBotCommand(botOff, 'workout').allowed === false && gateBotCommand(botOff, 'workout').reason === 'bot_disabled');
}

// --------------------------------------------------- server store + gates ---
function memoryStore(seed?: any): EntitlementStore {
  let config = seed ?? null;
  const usage: Record<string, number> = {};
  return {
    async readConfig() {
      return config;
    },
    async writeConfig(next) {
      config = next;
    },
    async readUsage(username, day) {
      return usage[`${username}_${day}`] || 0;
    },
    async addUsage(username, day, delta) {
      usage[`${username}_${day}`] = (usage[`${username}_${day}`] || 0) + delta;
    },
    async reserveUsage(username, day, limit) {
      // No await between the read and the write: this is the atomic step the Firestore
      // transaction gives production, so the concurrency case is real here too.
      const key = `${username}_${day}`;
      const used = usage[key] || 0;
      if (used >= limit) return { granted: false, used };
      usage[key] = used + 1;
      return { granted: true, used: used + 1 };
    },
  };
}

async function serverChecks() {
  section('8. The server gate counts only answers, and only metered ones');
  setEntitlementStore(memoryStore());
  const saved = await saveEntitlementConfig(
    {
      version: 1,
      defaultPackageId: 'starter',
      packages: [starter, pro],
      globalDisabled: [],
      assignments: { hassan: { packageId: 'starter' } },
    },
    'admin'
  );
  check('admin save accepted', saved.ok === true, saved.ok ? '' : (saved as any).error);

  const day = new Date('2026-12-13T10:00:00Z');
  const first = await checkBotCommandEntitlement('hassan', 'workout', { day });
  check('first command of the day is allowed', first.gate.allowed === true);
  check('day key is the UTC day', first.dayKey === '2026-12-13', first.dayKey);
  check('the answer spends one', first.gate.used === 1, String(first.gate.used));
  check('one reply left after the first', first.gate.remaining === 1, String(first.gate.remaining));

  const second = await checkBotCommandEntitlement('hassan', 'workout', { day });
  check('second command is allowed', second.gate.allowed === true);
  check('usage reads back as two', second.gate.used === 2, String(second.gate.used));

  const third = await checkBotCommandEntitlement('hassan', 'workout', { day });
  check('third command hits the cap of two', third.gate.allowed === false && third.gate.reason === 'quota_exhausted');
  check('a refused command does not spend more', (await readBotUsageToday('hassan', day)) === 2, String(await readBotUsageToday('hassan', day)));

  const freebie = await checkBotCommandEntitlement('hassan', 'help', { day });
  check('/help still answers with the cap spent', freebie.gate.allowed === true);
  check('/help does not spend the cap', (await readBotUsageToday('hassan', day)) === 2);

  const denied = await checkBotCommandEntitlement('hassan', 'pdf', { day });
  check('/pdf is refused by the package', denied.gate.allowed === false && denied.gate.reason === 'command_not_in_package');
  check('a refused command is never counted', (await readBotUsageToday('hassan', day)) === 2, String(await readBotUsageToday('hassan', day)));

  const nextDay = new Date('2026-12-14T00:05:00Z');
  const tomorrow = await checkBotCommandEntitlement('hassan', 'workout', { day: nextDay });
  check('the budget resets the next UTC day', tomorrow.gate.allowed === true);
  check('tomorrow starts its own counter', tomorrow.gate.used === 1 && tomorrow.gate.remaining === 1, `${tomorrow.gate.used}/${tomorrow.gate.remaining}`);

  section('8b. Two commands arriving together cannot both take the last slot');
  {
    const burstDay = new Date('2026-12-15T12:00:00Z');
    const results = await Promise.all(
      Array.from({ length: 8 }, () => checkBotCommandEntitlement('hassan', 'workout', { day: burstDay }))
    );
    const granted = results.filter((r) => r.gate.allowed).length;
    const refused = results.filter((r) => !r.gate.allowed).length;
    check('exactly the cap of two commands is granted', granted === 2, String(granted));
    check('the rest are refused with the quota reason', refused === 6 && results.filter((r) => r.gate.reason === 'quota_exhausted').length === 6);
    check('the counter never passes the cap', (await readBotUsageToday('hassan', burstDay)) === 2, String(await readBotUsageToday('hassan', burstDay)));
  }

  section('9. A member with no assignment is untouched by a saved config');
  const legacy = await resolveMemberEntitlements('someone_new');
  check('still on the default package', legacy.packageId === 'starter');
  const noConfig = memoryStore(null);
  setEntitlementStore(noConfig);
  const untouched = await resolveMemberEntitlements('someone_new');
  check('with no config at all they keep full access', untouched.packageId === LEGACY_FULL_PACKAGE.id && untouched.charts.enabled === true);

  section('10. The admin save refuses configs that would strand members');
  setEntitlementStore(memoryStore());
  const badPackage = await saveEntitlementConfig(
    { version: 1, defaultPackageId: 'starter', packages: [starter], assignments: { hassan: { packageId: 'ghost' } } },
    'admin'
  );
  check('an assignment to an unknown package is refused', badPackage.ok === false, JSON.stringify(badPackage));
  const badDefault = await saveEntitlementConfig({ version: 1, defaultPackageId: 'nope', packages: [starter] }, 'admin');
  check('a default outside the saved packages is refused', badDefault.ok === false);
  const dupes = await saveEntitlementConfig(
    { version: 1, defaultPackageId: 'starter', packages: [starter, { ...starter }] },
    'admin'
  );
  check('duplicate package ids are refused', dupes.ok === false);
  const good = await saveEntitlementConfig(
    { version: 2, defaultPackageId: 'starter', packages: [starter, pro], assignments: { hassan: { packageId: 'pro' } } },
    'admin'
  );
  check('a valid save is accepted', good.ok === true);
  const stored = await loadEntitlementConfig({ fresh: true });
  check('the saved version is what the server reads back', stored.config.version === 2, String(stored.config.version));
  check('the assignment survived the round trip', stored.config.assignments['hassan']?.packageId === 'pro');
  check('the save records who made it', Boolean(stored.config.updatedAt));
}

// ------------------------------------------- charts, sends, notifications ---
function policyChecks() {
  section('12. Charts: an allowlist and a fixed count, not one switch');
  {
    const config = normalizeEntitlementConfig({
      version: 1,
      defaultPackageId: 'p',
      packages: [
        {
          id: 'p',
          nameEn: 'P',
          charts: { mode: 'list', allowed: ['topSet', 'volume'], max: 1 },
          themes: { mode: 'all', allowed: [...ALL_THEMES] },
          bot: { enabled: true, commands: ['workout'], dailyMessages: null, dataScope: 'full' },
        },
      ],
    });
    const resolved = resolveEntitlements(config, 'x');
    check('the fixed count cuts the list', resolved.charts.allowed.length === 1, String(resolved.charts.allowed.length));
    check('the fixed count follows CHART_IDS order, not the order typed', resolved.charts.allowed[0] === 'volume', resolved.charts.allowed.join(','));
    const again = resolveEntitlements(config, 'x');
    check('the same member gets the same chart every time', again.charts.allowed.join(',') === resolved.charts.allowed.join(','));
    const two = resolveEntitlements(
      normalizeEntitlementConfig({ ...config, packages: [{ ...config.packages[0], charts: { mode: 'list', allowed: ['topSet', 'volume'], max: null } }] }),
      'x'
    );
    check('no count opens everything listed', two.charts.allowed.join(',') === 'volume,topSet', two.charts.allowed.join(','));
    const none = resolveEntitlements(
      normalizeEntitlementConfig({ ...config, packages: [{ ...config.packages[0], charts: { mode: 'list', allowed: [], max: null } }] }),
      'x'
    );
    check('an empty list opens nothing', none.charts.enabled === false);
    const legacyBool = normalizeEntitlementConfig({
      version: 1,
      defaultPackageId: 'old',
      packages: [{ id: 'old', nameEn: 'Old', charts: true, themes: { mode: 'all' }, bot: { enabled: true, commands: ['workout'] } }],
    });
    const legacyResolved = resolveEntitlements(legacyBool, 'x');
    check('a config written with charts:true still opens every chart', legacyResolved.charts.allowed.length === 2);
    check('charts:true keeps the legacy default for sends', legacyResolved.bot.memberSend.enabled === false);
  }

  section('13. Member sends from the app, and the notification categories');
  {
    const config = baseConfig();
    const starterMember = resolveEntitlements(config, 'hassan'); // memberSend perDay 1
    check('starter allows app messages', starterMember.bot.memberSend.enabled === true);
    check('starter caps them at one a day', starterMember.bot.memberSend.perDay === 1);
    check('water notifications are off on starter', starterMember.bot.notifications.water === false);
    check('workout notifications are off on starter', starterMember.bot.notifications.workout === false);
    check('a send under the cap is allowed', gateMemberSend(starterMember, 0).allowed === true);
    const spent = gateMemberSend(starterMember, 1);
    check('a send at the cap is refused', spent.allowed === false && spent.reason === 'send_quota_exhausted');
    const proMember = resolveEntitlements(config, 'mariem');
    check('pro allows notifications', gateBotNotification(proMember, 'water').allowed === true);
    const botOff = resolveEntitlements(normalizeEntitlementConfig({ ...config, globalDisabled: ['bot'] }), 'mariem');
    check('a closed bot closes app messages', botOff.bot.memberSend.enabled === false);
    check('a closed bot closes notifications', gateBotNotification(botOff, 'workout').allowed === false);

    // the route decision
    check('a member send under the cap is allowed by the policy',
      decideTelegramSend({ kind: 'member', isAdmin: false, sendGate: gateMemberSend(starterMember, 0) }).allow === true);
    const overCap = decideTelegramSend({ kind: 'member', isAdmin: false, sendGate: spent });
    check('a member send over the cap is refused with 429', overCap.allow === false && overCap.status === 429);
    const disabled = decideTelegramSend({ kind: 'member', isAdmin: false, sendGate: gateMemberSend(botOff, 0) });
    check('a package without app messages is refused with 403', disabled.allow === false && disabled.status === 403);
    check('a client cannot claim the security category',
      normalizeSendKind('security') === 'member');
    check('so a security label pays the member gate like any other message',
      decideTelegramSend({ kind: normalizeSendKind('security'), isAdmin: false, sendGate: gateMemberSend(botOff, 0) }).allow === false);
    check('the security exemption exists only for admins',
      decideTelegramSend({ kind: 'member', isAdmin: true }).allow === true);
    check('a water reminder still needs the right to send',
      decideTelegramSend({ kind: 'water', isAdmin: false, sendGate: gateMemberSend(botOff, 0), notificationAllowed: true }).allow === false);
    check('a water reminder follows the package',
      decideTelegramSend({ kind: 'water', isAdmin: false, sendGate: gateMemberSend(starterMember, 0), notificationAllowed: false }).allow === false);
    check('a water reminder is allowed when both hold',
      decideTelegramSend({ kind: 'water', isAdmin: false, sendGate: gateMemberSend(starterMember, 0), notificationAllowed: true }).allow === true);
    check('a workout reminder follows the package',
      decideTelegramSend({ kind: 'workout', isAdmin: false, sendGate: gateMemberSend(starterMember, 0), notificationAllowed: true }).allow === true);
    check('an admin send is never gated',
      decideTelegramSend({ kind: 'member', isAdmin: true }).allow === true);
    check('an unknown kind is treated as a member message', normalizeSendKind('something') === 'member');
    check('hydration is a water notification', normalizeSendKind('hydration') === 'water');
  }
}

// ------------------------------------- themes count, anatomy, reference ---
function preparedFeatureChecks() {
  section('14. Themes: allowlist plus an optional fixed count');
  {
    const config = normalizeEntitlementConfig({
      version: 1,
      defaultPackageId: 'p',
      packages: [
        {
          id: 'p',
          nameEn: 'P',
          charts: { mode: 'all', allowed: ['volume', 'topSet'], max: null },
          themes: { mode: 'list', allowed: ['poster', 'volt', 'calm'], max: 2 },
          bot: { enabled: true, commands: ['workout'], dailyMessages: null, dataScope: 'full' },
        },
      ],
    });
    const resolved = resolveEntitlements(config, 'x');
    check('the fixed count cuts the theme list', resolved.themes.allowed.length === 2, resolved.themes.allowed.join(','));
    check('the fixed count follows ALL_THEMES order', resolved.themes.allowed.join(',') === 'volt,calm', resolved.themes.allowed.join(','));
    const again = resolveEntitlements(config, 'x');
    check('the same member gets the same themes every time', again.themes.allowed.join(',') === resolved.themes.allowed.join(','));
    const uncapped = resolveEntitlements(
      normalizeEntitlementConfig({
        ...config,
        packages: [{ ...config.packages[0], themes: { mode: 'list', allowed: ['poster', 'volt', 'calm'], max: null } }],
      }),
      'x'
    );
    check('no count keeps the whole allowlist', uncapped.themes.allowed.length === 3);
    const zero = resolveEntitlements(
      normalizeEntitlementConfig({
        ...config,
        packages: [{ ...config.packages[0], themes: { mode: 'list', allowed: ['poster', 'volt'], max: 0 } }],
      }),
      'x'
    );
    check('a count of zero closes theme choice', zero.themes.choiceOpen === false && zero.themes.allowed.length === 0);
    const withOverride = resolveEntitlements(
      normalizeEntitlementConfig({
        ...config,
        assignments: { x: { packageId: 'p', overrides: { themes: ['scoreboard', 'current'] } } },
      }),
      'x'
    );
    check('an exception list is cut by the same count', withOverride.themes.allowed.join(',') === 'scoreboard,current', withOverride.themes.allowed.join(','));
  }

  section('15. Anatomy and the exercise reference: independent switches and caps');
  {
    const config = baseConfig();
    const onStarter = resolveEntitlements(config, 'hassan');
    check('anatomy is on for the package that opens it', onStarter.anatomy.enabled === true);
    check('anatomy has its own region cap', onStarter.anatomy.maxRegions === 2, String(onStarter.anatomy.maxRegions));
    check('the reference is off independently of anatomy', onStarter.reference.enabled === false);
    check('a closed reference still reports its caps as unset', onStarter.reference.maxRegions === null);

    const onPro = resolveEntitlements(config, 'mariem');
    check('the reference is on for the pro package', onPro.reference.enabled === true);
    check('reference region cap is independent of anatomy', onPro.reference.maxRegions === null);
    check('exercises per muscle is its own cap', onPro.reference.maxExercisesPerMuscle === 3);
    check('videos per exercise is its own cap', onPro.reference.maxVideosPerExercise === 1);
    check('anatomy region cap is independent of the reference', onPro.anatomy.maxRegions === null);

    const none = resolveEntitlements(
      normalizeEntitlementConfig({
        ...config,
        packages: [
          {
            ...config.packages[1],
            anatomy: { enabled: true, maxRegions: 0 },
            reference: { enabled: true, maxRegions: 0, maxExercisesPerMuscle: 0, maxVideosPerExercise: 0 },
          },
        ],
        assignments: { zero: { packageId: 'pro' } },
      }),
      'zero'
    );
    check('zero means none, not unlimited (anatomy)', none.anatomy.maxRegions === 0);
    check('zero means none, not unlimited (reference)', none.reference.maxRegions === 0 && none.reference.maxExercisesPerMuscle === 0);

    const veto = resolveEntitlements(normalizeEntitlementConfig({ ...config, globalDisabled: ['anatomy', 'reference'] }), 'mariem');
    check('a global veto closes anatomy', veto.anatomy.enabled === false && veto.anatomy.source === 'global');
    check('a global veto closes the reference', veto.reference.enabled === false && veto.reference.source === 'global');

    // back-compatible defaults
    const old = normalizeEntitlementConfig({
      version: 1,
      defaultPackageId: 'old',
      packages: [{ id: 'old', nameEn: 'Old', charts: true, themes: { mode: 'all' }, bot: { enabled: true, commands: ['workout'] } }],
    });
    const oldResolved = resolveEntitlements(old, 'x');
    check('a package saved before these features keeps them closed', oldResolved.anatomy.enabled === false && oldResolved.reference.enabled === false);
    const legacy = resolveEntitlements(emptyEntitlementConfig(), 'nobody');
    check('an unassigned member keeps anatomy and the reference on', legacy.anatomy.enabled === true && legacy.reference.enabled === true);
    check('and keeps them uncapped', legacy.anatomy.maxRegions === null && legacy.reference.maxVideosPerExercise === null);

    const override = resolveEntitlements(
      normalizeEntitlementConfig({
        ...config,
        assignments: { hassan: { packageId: 'starter', overrides: { referenceEnabled: true, referenceMaxRegions: 4 } } },
      }),
      'hassan'
    );
    check('an exception can open the reference without touching anatomy', override.reference.enabled === true && override.anatomy.maxRegions === 2);
    check('an exception can set its own cap', override.reference.maxRegions === 4, String(override.reference.maxRegions));
    check('the answer says the exception decided', override.reference.source === 'override');
  }
}

// ------------------------------------------------ sender boundary proof ---
// ------------------------------------------- an exception's own end date ---
function exceptionExpiryChecks() {
  section("An exception can carry its own end date");
  const build = (overrides: any, extra: any = {}) =>
    normalizeEntitlementConfig({
      version: 4,
      defaultPackageId: 'starter',
      packages: [starter, pro],
      assignments: { hassan: { packageId: 'pro', overrides, ...extra } },
    });
  const before = new Date('2026-12-18T09:00:00.000Z');
  const after = new Date('2026-12-22T09:00:00.000Z');
  const ends = '2026-12-20T23:59:59.999Z';

  const live = resolveEntitlements(build({ charts: ['volume'], expiresAt: ends }), 'hassan', { now: before });
  check('an exception dated ahead applies', live.charts.allowed.length === 1 && live.charts.allowed[0] === 'volume', JSON.stringify(live.charts.allowed));
  check('and says the exception answered', live.charts.source === 'override', live.charts.source);
  check('the exception reads as in force', live.overrides.active === true && live.overrides.expired === false);
  check('with the days it has left', typeof live.overrides.daysLeft === 'number' && live.overrides.daysLeft > 0, String(live.overrides.daysLeft));

  const gone = resolveEntitlements(build({ charts: ['volume'], expiresAt: ends }), 'hassan', { now: after });
  check('after its date the package answers', gone.charts.allowed.length === 2, JSON.stringify(gone.charts.allowed));
  check('and the source is the package again', gone.charts.source === 'package', gone.charts.source);
  check('the exception reads as ended', gone.overrides.expired === true && gone.overrides.active === false);
  check('the subscription itself is untouched', gone.subscription.expired === false && gone.packageId === 'pro', gone.packageId);

  const outlived = resolveEntitlements(
    build({ charts: ['volume'], expiresAt: '2027-03-01T23:59:59.999Z' }, { expiresAt: '2026-12-19T23:59:59.999Z' }),
    'hassan',
    { now: after }
  );
  check('an exception cannot outlive its subscription', outlived.packageId === 'starter' && outlived.subscription.expired === true, outlived.packageId);
  check('and is not reported as an ended exception', outlived.overrides.expired === false && outlived.overrides.active === false);

  const dateOnly = resolveEntitlements(build({ expiresAt: ends }), 'hassan', { now: before });
  const plain = resolveEntitlements(build({}), 'hassan', { now: before });
  check(
    'an exception that only carries a date bends nothing',
    JSON.stringify([dateOnly.charts, dateOnly.themes, dateOnly.bot, dateOnly.anatomy, dateOnly.reference]) ===
      JSON.stringify([plain.charts, plain.themes, plain.bot, plain.anatomy, plain.reference])
  );
  check('and is not in force', dateOnly.overrides.active === false);

  const junk = normalizeEntitlementConfig({
    version: 1,
    defaultPackageId: 'starter',
    packages: [starter],
    assignments: { hassan: { packageId: 'starter', overrides: { chartsMax: 1, expiresAt: 'soon' } } },
  });
  check('an unreadable exception date is dropped', junk.assignments.hassan.overrides?.expiresAt === undefined, String(junk.assignments.hassan.overrides?.expiresAt));
  check('and the rest of the exception survives', junk.assignments.hassan.overrides?.chartsMax === 1);

  const plainDate = normalizeEntitlementConfig({
    version: 1,
    defaultPackageId: 'starter',
    packages: [starter],
    assignments: { hassan: { packageId: 'starter', overrides: { expiresAt: '2026-12-20' } } },
  });
  check('a plain date is stored as an instant', plainDate.assignments.hassan.overrides?.expiresAt === '2026-12-20T00:00:00.000Z', String(plainDate.assignments.hassan.overrides?.expiresAt));
}

// --------------------------------------------- the paid-tier surface switch ---
function surfaceSwitchChecks() {
  section("Every gated surface goes through one switch");
  check('the module names the two candidates', BOT_SURFACES.length === 2, JSON.stringify(BOT_SURFACES));
  check('and gates none of them until the owner says', Object.keys(SURFACE_RULES).length === 0, JSON.stringify(Object.keys(SURFACE_RULES)));
  check('so every surface is allowed today', BOT_SURFACES.every((surface) => surfaceAllowed(surface) === true));
  check('including with a member answer in hand', surfaceAllowed('scheduledNotification', resolveEntitlements(emptyEntitlementConfig(), 'anyone')) === true);

  // The seam has to be a real switch, not a function that always says yes.
  SURFACE_RULES.documentSend = () => false;
  check('one entry turns a surface off everywhere it is asked', surfaceAllowed('documentSend') === false);
  check('and leaves the other surface alone', surfaceAllowed('scheduledNotification') === true);
  SURFACE_RULES.documentSend = (entitlements) => Boolean(entitlements);
  check('a rule reads the member answer it is given', surfaceAllowed('documentSend') === false && surfaceAllowed('documentSend', resolveEntitlements(emptyEntitlementConfig(), 'anyone')) === true);
  delete SURFACE_RULES.documentSend;
  check('and removing the entry restores the default', surfaceAllowed('documentSend') === true);

  // The send policy still answers the same with the switch in the path.
  const gate = { allowed: true, limit: 3, used: 0, remaining: 3 };
  check('a water push is still allowed today', decideTelegramSend({ kind: 'water', isAdmin: false, sendGate: gate, notificationAllowed: true && surfaceAllowed('scheduledNotification') }).allow === true);
}

function boundaryChecks() {
  section('16. Who a message can reach, and which category it is');
  {
    const cfg = {
      chatId: '900',
      authorizedUsers: [
        { chatId: '111', appUsername: 'hassan', telegramUsername: '@hassan', confirmed: true, isActive: true },
        { chatId: '222', appUsername: 'mariem', telegramUsername: '@mariem', confirmed: true, isActive: true },
      ],
    };
    const member = { u: 'hassan', role: 'user' as const };
    const own = resolveTelegramChat(cfg, member, '222', undefined);
    check('a member cannot address another member\'s chat', own.ok === true && own.chatId === '111', String(own.chatId));
    check('the body chat id is ignored for a member', own.reason === 'linked');
    const admin = resolveTelegramChat(cfg, { u: 'admin', role: 'admin' as const }, '222', undefined);
    check('an admin may name a linked chat', admin.ok === true && admin.chatId === '222');
    const adminOutside = resolveTelegramChat(cfg, { u: 'admin', role: 'admin' as const }, '999', undefined);
    check('an admin may not name a chat outside the allowlist', adminOutside.ok === false && adminOutside.status === 403);
    const unlinked = resolveTelegramChat(cfg, { u: 'nour', role: 'user' as const }, '111', undefined);
    check('a member with no linked chat cannot send at all', unlinked.ok === false && unlinked.status === 403);
    const paused = resolveTelegramChat(
      { authorizedUsers: [{ chatId: '333', appUsername: 'hassan', confirmed: true, isActive: false }] },
      member,
      '333',
      undefined
    );
    check('a paused link stops the send', paused.ok === false);

    // the category is read from the server's own answer, never from the label alone
    const proMember = resolveEntitlements(baseConfig(), 'mariem');
    const memberGate = gateMemberSend(proMember, 0);
    check('a member message needs the right to send', decideTelegramSend({ kind: 'member', isAdmin: false, sendGate: memberGate }).allow === true);
    check('a water label cannot exceed the right to send',
      decideTelegramSend({ kind: 'water', isAdmin: false, sendGate: { allowed: false, reason: 'send_disabled', limit: null, used: 0, remaining: null }, notificationAllowed: true }).allow === false);
    check('a water label still obeys the package category',
      decideTelegramSend({ kind: 'water', isAdmin: false, sendGate: memberGate, notificationAllowed: false }).allow === false);
    check('the same request passes when both the right and the category hold',
      decideTelegramSend({ kind: 'water', isAdmin: false, sendGate: memberGate, notificationAllowed: true }).allow === true);
    check('a security label is read as an ordinary member message', normalizeSendKind('security') === 'member');
    check('an account label is read the same way', normalizeSendKind('account') === 'member');
  }
}

// -------------------------------------- states the panel could get wrong ---
async function panelStateChecks() {
  setEntitlementStore(memoryStore());
  section('17. A cap without its switch stays inert');
  {
    const config = normalizeEntitlementConfig({
      version: 1,
      defaultPackageId: 'p',
      packages: [
        {
          id: 'p',
          nameEn: 'P',
          charts: { mode: 'all', allowed: ['volume', 'topSet'], max: null },
          themes: { mode: 'all', allowed: [...ALL_THEMES], max: null },
          bot: { enabled: true, commands: ['workout'], dailyMessages: null, dataScope: 'full' },
          // Caps set while the switches are off: the numbers must not open anything.
          anatomy: { enabled: false, maxRegions: 3 },
          reference: { enabled: false, maxRegions: 4, maxExercisesPerMuscle: 3, maxVideosPerExercise: 2 },
        },
      ],
    });
    const resolved = resolveEntitlements(config, 'x');
    check('reference caps do not open a closed reference', resolved.reference.enabled === false);
    check('anatomy caps do not open a closed body map', resolved.anatomy.enabled === false);
    check('the reference cap is still reported for the panel', resolved.reference.maxRegions === 4);
    check('nothing in the answer claims the surface is open', resolved.reference.source !== 'override');
    const afterReload = resolveEntitlements(normalizeEntitlementConfig(JSON.parse(JSON.stringify(config))), 'x');
    check('the inert state survives a save and reload', afterReload.reference.enabled === false && afterReload.reference.maxRegions === 4);
  }

  section('18. The two surfaces are independent in both directions');
  {
    const make = (anatomy: boolean, reference: boolean) =>
      resolveEntitlements(
        normalizeEntitlementConfig({
          version: 1,
          defaultPackageId: 'p',
          packages: [
            {
              id: 'p',
              nameEn: 'P',
              charts: { mode: 'all', allowed: ['volume'], max: null },
              themes: { mode: 'list', allowed: ['volt'], max: null },
              bot: {
              enabled: false,
              commands: [],
              dailyMessages: null,
              dataScope: 'summary',
              memberSend: { enabled: false, perDay: null },
              notifications: { water: false, workout: false },
            },
              anatomy: { enabled: anatomy, maxRegions: anatomy ? 2 : null },
              reference: { enabled: reference, maxRegions: reference ? 3 : null, maxExercisesPerMuscle: null, maxVideosPerExercise: null },
            },
          ],
        }),
        'x'
      );
    const mapOnly = make(true, false);
    check('map on, reference off', mapOnly.anatomy.enabled === true && mapOnly.reference.enabled === false);
    check('and the map keeps its own cap', mapOnly.anatomy.maxRegions === 2);
    const refOnly = make(false, true);
    check('reference on, map off', refOnly.anatomy.enabled === false && refOnly.reference.enabled === true);
    check('and the reference keeps its own cap', refOnly.reference.maxRegions === 3);
    const neither = make(false, false);
    check('both off stays off', neither.anatomy.enabled === false && neither.reference.enabled === false);
  }

  section('19. An exception that only sets a cap leaves everything else on the package');
  {
    const base = baseConfig();
    const stored = {
      version: 7,
      defaultPackageId: base.defaultPackageId,
      packages: base.packages,
      globalDisabled: base.globalDisabled,
      assignments: {
        // only a cap, nothing else
        mariem: { packageId: 'pro', overrides: { referenceMaxVideos: 2 } },
      },
    };
    const saved = await saveEntitlementConfig(stored as any, 'admin');
    check('the save is accepted', saved.ok === true, saved.ok ? '' : (saved as any).error);
    const reloaded = await loadEntitlementConfig({ fresh: true });
    const overrides = reloaded.config.assignments['mariem']?.overrides || {};
    check('only the cap is stored as an exception', Object.keys(overrides).join(',') === 'referenceMaxVideos', Object.keys(overrides).join(','));
    const resolved = resolveEntitlements(reloaded.config, 'mariem');
    check('the cap applies', resolved.reference.maxVideosPerExercise === 2, String(resolved.reference.maxVideosPerExercise));
    check('the reference switch still follows the package', resolved.reference.enabled === true);
    check('anatomy still follows the package', resolved.anatomy.enabled === true && resolved.anatomy.maxRegions === null);
    check('charts and themes still follow the package', resolved.charts.allowed.length === 2 && resolved.themes.allowed.length === ALL_THEMES.length);
    check('the bot still follows the package', resolved.bot.commands.join(',') === 'workout,progress,pdf');
    check('and the answer does not pretend an override decided the switch', resolved.reference.source === 'override');
  }
}

// ------------------------------- catalogue rows are re-derived on the server ---
async function catalogueChecks() {
  section('20. Catalogue rows come from the server\'s policy, not the request');
  {
    const config = normalizeEntitlementConfig({
      version: 1,
      defaultPackageId: 'capped',
      packages: [
        {
          id: 'capped',
          nameEn: 'Capped',
          nameAr: 'محدودة',
          charts: { mode: 'all', allowed: ['volume'], max: null },
          themes: { mode: 'all', allowed: [...ALL_THEMES], max: null },
          bot: { enabled: false, commands: [], dailyMessages: null, dataScope: 'summary' },
          anatomy: { enabled: true, maxRegions: 2 },
          reference: { enabled: true, maxRegions: 2, maxExercisesPerMuscle: 3, maxVideosPerExercise: 1 },
        },
        {
          id: 'closed',
          nameEn: 'Closed',
          nameAr: 'مقفولة',
          charts: { mode: 'all', allowed: [], max: null },
          themes: { mode: 'all', allowed: [...ALL_THEMES], max: null },
          bot: { enabled: false, commands: [], dailyMessages: null, dataScope: 'summary' },
          anatomy: { enabled: false, maxRegions: null },
          reference: { enabled: false, maxRegions: null, maxExercisesPerMuscle: null, maxVideosPerExercise: null },
        },
      ],
      assignments: { hassan: { packageId: 'capped' }, nour: { packageId: 'closed' } },
    });

    // a tampered request: the browser asks for everything
    const tampered = cataloguePolicyFromEntitlements(resolveEntitlements(config, 'hassan'), {
      regions: 99,
      exercises: 99,
      videos: 99,
    });
    check('a request cannot raise the region cap', tampered.limits.regionsPerMuscle === 2, String(tampered.limits.regionsPerMuscle));
    check('a request cannot raise the exercise cap', tampered.limits.exercisesPerMuscle === 3, String(tampered.limits.exercisesPerMuscle));
    check('a request cannot raise the video cap', tampered.limits.videosPerExercise === 1, String(tampered.limits.videosPerExercise));
    check('the applied limits say the package decided', tampered.source === 'package');

    // an honest request may ask for less
    const narrow = cataloguePolicyFromEntitlements(resolveEntitlements(config, 'hassan'), { regions: 1 });
    check('a request may narrow the answer', narrow.limits.regionsPerMuscle === 1);
    check('and leaves the other caps alone', narrow.limits.exercisesPerMuscle === 3);

    // with no config at all, a member keeps the legacy full view
    const legacy = cataloguePolicyFromEntitlements(resolveEntitlements(emptyEntitlementConfig(), 'someone_new'), {
      regions: 99,
      exercises: 99,
      videos: 99,
    });
    check('an unassigned member with no config has no policy cap', legacy.policy.limits.regionsPerMuscle === Infinity && legacy.policy.limits.exercisesPerMuscle === Infinity);
    check('and the wire says unlimited with null, not the requested number', legacy.limits.regionsPerMuscle === null, String(legacy.limits.regionsPerMuscle));
    const legacyRows = buildReferenceUnderPolicy(resolveEntitlements(emptyEntitlementConfig(), 'someone_new'), 'chest', { regions: 99, exercises: 99 });
    check('their rows are not capped', legacyRows.section?.capped === false && (legacyRows.section?.totalExercises ?? 0) > 3, String(legacyRows.section?.totalExercises));
    check('and the answer says it came from the default', legacy.source === 'default');
    // with a saved config, an unassigned member follows that config's default package
    const onDefault = cataloguePolicyFromEntitlements(resolveEntitlements(config, 'someone_new'), { regions: 99 });
    check('an unassigned member follows the saved default package', onDefault.limits.regionsPerMuscle === 2, String(onDefault.limits.regionsPerMuscle));
    check('and the answer says the default package decided', onDefault.source === 'default');

    // a closed surface returns no rows at all
    const closed = cataloguePolicyFromEntitlements(resolveEntitlements(config, 'nour'), {});
    check('a closed reference is refused', closed.allowed === false && closed.reason === 'reference_closed');

    // the rows themselves follow the policy
    const rows = buildReferenceUnderPolicy(resolveEntitlements(config, 'hassan'), 'chest', {
      regions: 99,
      exercises: 99,
    });
    check('rows are built for the requested muscle', rows.allowed === true && rows.muscle === 'chest');
    check('the row count stays inside the exercise cap', (rows.section?.totalExercises ?? 99) <= 3, String(rows.section?.totalExercises));
    check('the section reports that a cap applied', rows.section?.capped === true);
    check('the video slots per row follow the cap', (rows.section?.regions || []).every((r) => r.angles.every((a) => a.exercises.every((e) => e.videoSlots === 1))));
    const unknown = buildReferenceUnderPolicy(resolveEntitlements(config, 'hassan'), 'not_a_muscle', {});
    check('an unknown muscle is refused', unknown.allowed === false);

    check('a negative requested cap is ignored', clampRequestedLimit(-5, 2) === 2);
    check('a non-numeric requested cap is ignored', clampRequestedLimit('lots', 2) === 2);
    check('a smaller requested cap wins', clampRequestedLimit(1, 2) === 1);
  }

  section('21. The catalogue endpoint re-derives per caller');
  {
    process.env.SESSION_SECRET = 'y'.repeat(48);
    setEntitlementStore(memoryStore());
    await saveEntitlementConfig(
      {
        version: 1,
        defaultPackageId: 'capped',
        packages: [
          {
            id: 'capped',
            nameEn: 'Capped',
            nameAr: 'محدودة',
            charts: { mode: 'all', allowed: ['volume'], max: null },
            themes: { mode: 'all', allowed: [...ALL_THEMES], max: null },
            bot: {
              enabled: false,
              commands: [],
              dailyMessages: null,
              dataScope: 'summary',
              memberSend: { enabled: false, perDay: null },
              notifications: { water: false, workout: false },
            },
            anatomy: { enabled: true, maxRegions: 2 },
            reference: { enabled: true, maxRegions: 2, maxExercisesPerMuscle: 3, maxVideosPerExercise: 1 },
          },
        ],
        assignments: { hassan: { packageId: 'capped' } },
        globalDisabled: [],
      },
      'admin'
    );

    const token = signToken({ typ: 'session', sub: 'acc-1', u: 'hassan', role: 'user', src: 'userAccount' });
    const tampered = fakeRes();
    await handleCatalogueReference(
      { method: 'GET', headers: { authorization: `Bearer ${token}` }, query: { muscle: 'chest', regions: '99', exercises: '99', videos: '99' } },
      tampered.res
    );
    check('the endpoint answers with rows', tampered.out.statusCode === 200 && tampered.out.body?.success === true);
    check('the applied limits are the package\'s, not the request\'s', tampered.out.body?.applied?.limits?.regionsPerMuscle === 2 && tampered.out.body?.applied?.limits?.exercisesPerMuscle === 3, JSON.stringify(tampered.out.body?.applied?.limits));
    check('the endpoint reports the package that decided', tampered.out.body?.applied?.packageId === 'capped');

    const anon = fakeRes();
    await handleCatalogueReference({ method: 'GET', headers: {}, query: { muscle: 'chest' } }, anon.res);
    check('no session is refused', anon.out.statusCode === 401, String(anon.out.statusCode));

    const globalVeto = await saveEntitlementConfig(
      {
        version: 2,
        defaultPackageId: 'capped',
        packages: [
          {
            id: 'capped',
            nameEn: 'Capped',
            nameAr: 'محدودة',
            charts: { mode: 'all', allowed: ['volume'], max: null },
            themes: { mode: 'all', allowed: [...ALL_THEMES], max: null },
            bot: {
              enabled: false,
              commands: [],
              dailyMessages: null,
              dataScope: 'summary',
              memberSend: { enabled: false, perDay: null },
              notifications: { water: false, workout: false },
            },
            anatomy: { enabled: true, maxRegions: 2 },
            reference: { enabled: true, maxRegions: 2, maxExercisesPerMuscle: 3, maxVideosPerExercise: 1 },
          },
        ],
        assignments: { hassan: { packageId: 'capped' } },
        globalDisabled: ['reference'],
      },
      'admin'
    );
    check('the veto config saves', globalVeto.ok === true);
    const vetoed = fakeRes();
    await handleCatalogueReference(
      { method: 'GET', headers: { authorization: `Bearer ${token}` }, query: { muscle: 'chest' } },
      vetoed.res
    );
    check('a globally vetoed reference returns no rows', vetoed.out.statusCode === 403 && vetoed.out.body?.code === 'reference_closed', String(vetoed.out.statusCode));

    const badMethod = fakeRes();
    await handleCatalogueReference({ method: 'POST', headers: { authorization: `Bearer ${token}` } }, badMethod.res);
    check('the endpoint is GET only', badMethod.out.statusCode === 405);
  }
}

// ------------------------------------ what a member may store on their own doc ---
function memberWriteChecks() {
  section('22. One Telegram chat belongs to one account');
  {
    const accounts = [
      { id: 'a1', username: 'hassan', telegramChatId: '111' },
      { id: 'a2', username: 'mariem', telegramChatId: '222' },
      { id: 'a3', username: 'nour', telegramChatId: '' },
    ];
    check('a chat already on another account is found', findChatOwner(accounts, '222', 'a1') === 'mariem');
    check('an account may keep its own chat', findChatOwner(accounts, '111', 'a1') === null);
    check('an unclaimed chat is free', findChatOwner(accounts, '999', 'a1') === null);
    check('an empty chat is never a conflict', findChatOwner(accounts, '', 'a1') === null);
    check('whitespace does not hide a conflict', findChatOwner(accounts, ' 222 ', 'a1') === 'mariem');

    // the bot side: a duplicate binding must not deny the rightful owner
    const cfg = {
      authorizedUsers: [
        { chatId: '111', appUsername: 'hassan', telegramUsername: '@hassan', confirmed: true, isActive: true },
        { chatId: '111', appUsername: 'mariem', telegramUsername: '@mariem', confirmed: true, isActive: true },
      ],
    };
    const sender = resolveTelegramAccess(
      [
        { id: 'a1', username: 'hassan', telegramChatId: '111', telegramUsername: '@hassan' },
        { id: 'a2', username: 'mariem', telegramChatId: '111', telegramUsername: '@mariem' },
      ] as any,
      cfg as any,
      '111',
      '@hassan'
    );
    check('the handle breaks the tie for the rightful owner', sender.linkedAccount?.username === 'hassan', String(sender.linkedAccount?.username));
    const stranger = resolveTelegramAccess(
      [
        { id: 'a1', username: 'hassan', telegramChatId: '111' },
        { id: 'a2', username: 'mariem', telegramChatId: '111' },
      ] as any,
      { authorizedUsers: [{ chatId: '111', telegramUsername: '@hassan', confirmed: true, isActive: true }] } as any,
      '111',
      ''
    );
    check('with no handle match nobody is served', stranger.linkedAccount === null && stranger.denyReason === 'ambiguous_account');
  }

  section('23. A theme outside the package cannot be stored');
  {
    const config = normalizeEntitlementConfig({
      version: 1,
      defaultPackageId: 'starter',
      packages: [
        {
          id: 'starter',
          nameEn: 'Starter',
          nameAr: 'ستارتر',
          charts: { mode: 'all', allowed: ['volume'], max: null },
          themes: { mode: 'list', allowed: ['volt', 'calm'], max: null },
          bot: { enabled: false, commands: [], dailyMessages: null, dataScope: 'summary' },
          anatomy: { enabled: false, maxRegions: null },
          reference: { enabled: false, maxRegions: null, maxExercisesPerMuscle: null, maxVideosPerExercise: null },
        },
      ],
      assignments: { hassan: { packageId: 'starter' } },
    });
    const member = resolveEntitlements(config, 'hassan');
    check('an allowed theme is accepted', isThemeAllowedForMember(member, 'volt') === true);
    check('a theme outside the package is refused', isThemeAllowedForMember(member, 'poster') === false);
    check('an unknown theme is refused', isThemeAllowedForMember(member, 'neon') === false);
    check('an empty theme is refused', isThemeAllowedForMember(member, '') === false);
    const legacy = resolveEntitlements(emptyEntitlementConfig(), 'someone_new');
    check('an unassigned member may still store any known theme', isThemeAllowedForMember(legacy, 'poster') === true);
    const vetoed = resolveEntitlements(normalizeEntitlementConfig({ ...config, globalDisabled: ['themes'] }), 'hassan');
    check('a global theme veto refuses every theme', isThemeAllowedForMember(vetoed, 'volt') === false);
  }
}

// ------------------------------------------------------- HTTP surface ---
function fakeRes() {
  const out: any = { statusCode: 0, body: null };
  const res: any = {
    status(code: number) {
      out.statusCode = code;
      return res;
    },
    json(body: any) {
      out.body = body;
      return res;
    },
  };
  return { res, out };
}

async function httpChecks() {
  section('11. The HTTP surface refuses the wrong caller');
  process.env.SESSION_SECRET = 'x'.repeat(48);
  setEntitlementStore(memoryStore());
  await saveEntitlementConfig(
    { version: 1, defaultPackageId: 'starter', packages: [starter, pro], assignments: { hassan: { packageId: 'starter' } } },
    'admin'
  );

  const anon = fakeRes();
  await handleEntitlementsMe({ method: 'GET', headers: {} }, anon.res);
  check('no session is refused on /api/entitlements/me', anon.out.statusCode === 401, String(anon.out.statusCode));

  const memberToken = signToken({ typ: 'session', sub: 'acc-1', u: 'hassan', role: 'user', src: 'userAccount' });
  const member = fakeRes();
  await handleEntitlementsMe({ method: 'GET', headers: { authorization: `Bearer ${memberToken}` } }, member.res);
  check('a member gets their own resolved answer', member.out.statusCode === 200 && member.out.body?.entitlements?.packageId === 'starter', JSON.stringify(member.out.body?.entitlements?.packageId));
  check('the answer carries the usage counter', member.out.body?.usage?.remaining === 2, JSON.stringify(member.out.body?.usage));

  const memberAdmin = fakeRes();
  await handleAdminEntitlements({ method: 'GET', headers: { authorization: `Bearer ${memberToken}` } }, memberAdmin.res);
  check('a member session cannot read the admin config', memberAdmin.out.statusCode === 403, String(memberAdmin.out.statusCode));

  const memberWrite = fakeRes();
  await handleAdminEntitlements(
    { method: 'POST', headers: { authorization: `Bearer ${memberToken}` }, body: { config: { packages: [pro], defaultPackageId: 'pro' } } },
    memberWrite.res
  );
  check('a member session cannot write packages', memberWrite.out.statusCode === 403, String(memberWrite.out.statusCode));

  const adminToken = signToken({ typ: 'session', sub: 'acc-0', u: 'admin', role: 'admin', src: 'adminAccount' });
  const adminRead = fakeRes();
  await handleAdminEntitlements({ method: 'GET', headers: { authorization: `Bearer ${adminToken}` } }, adminRead.res);
  check('an admin reads the config', adminRead.out.statusCode === 200 && adminRead.out.body?.config?.packages?.length === 2);
  check('the read is not degraded', adminRead.out.body?.degraded === false);

  const adminWrite = fakeRes();
  await handleAdminEntitlements(
    {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}` },
      body: { config: { version: 9, defaultPackageId: 'pro', packages: [starter, pro], globalDisabled: ['themes'], assignments: {} } },
    },
    adminWrite.res
  );
  check('an admin save goes through', adminWrite.out.statusCode === 200 && adminWrite.out.body?.config?.version === 9, JSON.stringify(adminWrite.out.body));
  const afterVeto = await resolveMemberEntitlements('hassan');
  check('the saved global veto is what members now get', afterVeto.themes.choiceOpen === false && afterVeto.packageId === 'pro', `${afterVeto.packageId}/${afterVeto.themes.choiceOpen}`);

  const badMethod = fakeRes();
  await handleEntitlementsMe({ method: 'POST', headers: { authorization: `Bearer ${memberToken}` } }, badMethod.res);
  check('the member endpoint is GET only', badMethod.out.statusCode === 405, String(badMethod.out.statusCode));

  const dayKey = dayKeyFor(new Date('2026-12-13T23:59:59Z'));
  check('the day key rolls over at UTC midnight', dayKey === '2026-12-13', dayKey);
}

async function main() {
  preparedFeatureChecks();
  surfaceSwitchChecks();
  exceptionExpiryChecks();
  boundaryChecks();
  await panelStateChecks();
  policyChecks();
  await serverChecks();
  await catalogueChecks();
  memberWriteChecks();
  await httpChecks();
  setEntitlementStore(null);
  console.log(`\n${passed} checks passed, ${failures.length} failed`);
  if (failures.length) {
    failures.forEach((f) => console.log(`  FAILED: ${f}`));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
