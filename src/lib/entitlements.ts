/**
 * Package entitlements: what a member's package allows, and who wins when two
 * rules disagree.
 *
 * This file is pure. It imports nothing that touches Firebase, the DOM or the
 * network, so the server (bot, API) and the browser resolve the same way and the
 * same code is what the tests exercise. `server/entitlements.ts` owns the reads.
 *
 * Order of resolution, highest first:
 *   1. an individual override on that member (set by an admin)
 *   2. the package the member is assigned
 *   3. the default package
 * A global hard-disable is NOT a layer in that order. It is a veto applied after
 * resolution: if an admin turned the feature off globally, nothing below opens it.
 *
 * A member with no assignment and no override resolves to the built-in
 * `legacy_full` package, which grants exactly what the app does today. That is how
 * existing members keep their current experience when packages ship.
 */
import type { ThemeId } from './theme';

export const ENTITLEMENT_FEATURES = ['charts', 'themes', 'bot'] as const;
export type EntitlementFeature = (typeof ENTITLEMENT_FEATURES)[number];

export type EntitlementSource = 'default' | 'package' | 'override' | 'global';

/** Commands a package can allow. Everything else in the bot stays free. */
export const GATED_BOT_COMMANDS = ['workout', 'progress', 'pdf', 'excel', 'water'] as const;
export type GatedBotCommand = (typeof GATED_BOT_COMMANDS)[number];

/** Always available to a whitelisted, linked member, whatever the package says. */
export const FREE_BOT_COMMANDS = ['start', 'confirm', 'id', 'status', 'help'] as const;

/** Commands that spend the package's daily message budget. */
export const METERED_BOT_COMMANDS: readonly string[] = ['workout', 'progress', 'pdf', 'excel'];

export const BOT_COMMAND_ALIASES: Record<string, string> = {
  workout: 'workout',
  workouts: 'workout',
  plan: 'workout',
  today: 'workout',
  progress: 'progress',
  stats: 'progress',
  pdf: 'pdf',
  excel: 'excel',
  xlsx: 'excel',
  sheet: 'excel',
  water: 'water',
  hydration: 'water',
  drink: 'water',
  start: 'start',
  confirm: 'confirm',
  verify: 'confirm',
  access: 'confirm',
  ok: 'confirm',
  yes: 'confirm',
  id: 'id',
  chatid: 'id',
  status: 'status',
  help: 'help',
  commands: 'help',
};

export type BotDataScope = 'full' | 'summary';

export interface PackageEntitlements {
  /** Progress charts (volume, sets, completion, top-set trend). */
  charts: boolean;
  /** `all` opens every theme; `list` opens only the listed ones. */
  themes: { mode: 'all' | 'list'; allowed: ThemeId[] };
  bot: {
    enabled: boolean;
    /** Gated commands this package allows. Free commands are not listed here. */
    commands: GatedBotCommand[];
    /** Replies per member per day. `null` means no cap. */
    dailyMessages: number | null;
    /** `summary` hides per-exercise detail in /workout and /progress. */
    dataScope: BotDataScope;
  };
}

export interface PackageDefinition extends PackageEntitlements {
  id: string;
  nameEn: string;
  nameAr: string;
  /** Free text an admin sees in the panel; never shown to members. */
  note?: string;
}

/** Per-member exceptions. A key that is absent is not an override. */
export interface MemberOverride {
  charts?: boolean;
  /** Explicit theme list for this member; an empty list closes theme choice. */
  themes?: ThemeId[];
  botEnabled?: boolean;
  botCommands?: GatedBotCommand[];
  botDailyMessages?: number | null;
  botDataScope?: BotDataScope;
}

export interface EntitlementAssignment {
  packageId: string;
  overrides?: MemberOverride;
  updatedAt?: string;
  updatedBy?: string;
}

export interface EntitlementConfig {
  /** Monotonic counter, bumped by the admin panel on every save. */
  version: number;
  defaultPackageId: string;
  packages: PackageDefinition[];
  /** Features closed for everyone, applied as a veto after resolution. */
  globalDisabled: EntitlementFeature[];
  /** username (lowercase) -> assignment */
  assignments: Record<string, EntitlementAssignment>;
  updatedAt?: string;
}

export interface ResolvedEntitlements {
  packageId: string;
  packageNameEn: string;
  packageNameAr: string;
  /** True when nothing is assigned: the member is on the built-in legacy package. */
  isLegacyDefault: boolean;
  version: number;
  charts: { enabled: boolean; source: EntitlementSource };
  themes: {
    /** Themes this member may pick. Empty means theme choice is closed. */
    allowed: ThemeId[];
    /** True when the member may choose at all; false means they use the gym default. */
    choiceOpen: boolean;
    source: EntitlementSource;
  };
  bot: {
    enabled: boolean;
    commands: GatedBotCommand[];
    dailyMessages: number | null;
    dataScope: BotDataScope;
    source: EntitlementSource;
  };
  globalDisabled: EntitlementFeature[];
}

export const ALL_THEMES: ThemeId[] = ['volt', 'calm', 'scoreboard', 'poster', 'current'];

/** The package every member is on until an admin assigns one. */
export const LEGACY_FULL_PACKAGE: PackageDefinition = {
  id: 'legacy_full',
  nameEn: 'Full access (legacy)',
  nameAr: 'وصول كامل (الوضع الحالي)',
  charts: true,
  themes: { mode: 'all', allowed: [...ALL_THEMES] },
  bot: {
    enabled: true,
    commands: [...GATED_BOT_COMMANDS],
    dailyMessages: null,
    dataScope: 'full',
  },
  note: 'The behaviour the app has today. Members with no assignment stay on this.',
};

export function emptyEntitlementConfig(): EntitlementConfig {
  return {
    version: 0,
    defaultPackageId: LEGACY_FULL_PACKAGE.id,
    packages: [],
    globalDisabled: [],
    assignments: {},
  };
}

const isThemeId = (value: unknown): value is ThemeId =>
  typeof value === 'string' && (ALL_THEMES as string[]).includes(value);

const isGatedCommand = (value: unknown): value is GatedBotCommand =>
  typeof value === 'string' && (GATED_BOT_COMMANDS as readonly string[]).includes(value);

const isFeature = (value: unknown): value is EntitlementFeature =>
  typeof value === 'string' && (ENTITLEMENT_FEATURES as readonly string[]).includes(value);

/** A daily cap of 0 is legal (bot replies off for metered commands); negatives are not. */
function normalizeDailyLimit(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  if (n < 0) return null;
  return Math.floor(n);
}

function normalizeScope(value: unknown): BotDataScope {
  return value === 'summary' ? 'summary' : 'full';
}

function normalizeThemes(raw: any): PackageEntitlements['themes'] {
  if (!raw || typeof raw !== 'object') return { mode: 'all', allowed: [...ALL_THEMES] };
  const mode = raw.mode === 'list' ? 'list' : 'all';
  const listed: ThemeId[] = Array.isArray(raw.allowed) ? (raw.allowed as unknown[]).filter(isThemeId) : [];
  if (mode === 'all') return { mode: 'all', allowed: [...ALL_THEMES] };
  // A list with nothing valid left is treated as "no themes", not as "all".
  return { mode: 'list', allowed: [...new Set(listed)] };
}

/**
 * Reads one package out of stored data. Anything unrecognised falls back to the
 * conservative value for that field, so a half-written document can never open a
 * feature the admin did not name.
 */
export function normalizePackage(raw: any): PackageDefinition | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  if (!id) return null;
  const commands = Array.isArray(raw.bot?.commands)
    ? [...new Set(raw.bot.commands.filter(isGatedCommand))] as GatedBotCommand[]
    : [];
  return {
    id,
    nameEn: String(raw.nameEn || raw.name || id).slice(0, 80),
    nameAr: String(raw.nameAr || raw.name || id).slice(0, 80),
    note: typeof raw.note === 'string' ? raw.note.slice(0, 400) : undefined,
    charts: raw.charts === true,
    themes: normalizeThemes(raw.themes),
    bot: {
      enabled: raw.bot?.enabled === true,
      commands,
      dailyMessages: normalizeDailyLimit(raw.bot?.dailyMessages),
      dataScope: normalizeScope(raw.bot?.dataScope),
    },
  };
}

export function normalizeOverride(raw: any): MemberOverride {
  if (!raw || typeof raw !== 'object') return {};
  const out: MemberOverride = {};
  if (typeof raw.charts === 'boolean') out.charts = raw.charts;
  if (Array.isArray(raw.themes)) {
    out.themes = [...new Set((raw.themes as unknown[]).filter(isThemeId))] as ThemeId[];
  }
  if (typeof raw.botEnabled === 'boolean') out.botEnabled = raw.botEnabled;
  if (Array.isArray(raw.botCommands)) {
    out.botCommands = [...new Set(raw.botCommands.filter(isGatedCommand))] as GatedBotCommand[];
  }
  if (raw.botDailyMessages === null) {
    out.botDailyMessages = null;
  } else if (Number.isFinite(Number(raw.botDailyMessages))) {
    out.botDailyMessages = normalizeDailyLimit(raw.botDailyMessages);
  }
  if (raw.botDataScope === 'full' || raw.botDataScope === 'summary') {
    out.botDataScope = raw.botDataScope;
  }
  return out;
}

/** Stored config -> config this code can resolve. Never throws on bad input. */
export function normalizeEntitlementConfig(raw: any): EntitlementConfig {
  const base = emptyEntitlementConfig();
  if (!raw || typeof raw !== 'object') return base;
  const packages = Array.isArray(raw.packages)
    ? (raw.packages.map(normalizePackage).filter(Boolean) as PackageDefinition[])
    : [];
  const assignments: Record<string, EntitlementAssignment> = {};
  const rawAssignments = raw.assignments && typeof raw.assignments === 'object' ? raw.assignments : {};
  Object.keys(rawAssignments).forEach((key) => {
    const username = String(key || '').trim().toLowerCase();
    const entry = rawAssignments[key];
    if (!username || !entry || typeof entry !== 'object') return;
    const packageId = String(entry.packageId || '').trim();
    if (!packageId) return;
    assignments[username] = {
      packageId,
      overrides: normalizeOverride(entry.overrides),
      updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : undefined,
      updatedBy: typeof entry.updatedBy === 'string' ? entry.updatedBy : undefined,
    };
  });
  const globalDisabled = Array.isArray(raw.globalDisabled)
    ? ([...new Set(raw.globalDisabled.filter(isFeature))] as EntitlementFeature[])
    : [];
  return {
    version: Number.isFinite(Number(raw.version)) ? Number(raw.version) : 0,
    defaultPackageId: String(raw.defaultPackageId || base.defaultPackageId),
    packages,
    globalDisabled,
    assignments,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
  };
}

function findPackage(config: EntitlementConfig, id: string): PackageDefinition | null {
  return config.packages.find((p) => p.id === id) || null;
}

/**
 * Which package answers for this member. An assigned package that no longer exists
 * (deleted in the panel) falls back to the default package, and a default that no
 * longer exists falls back to the built-in legacy package.
 */
export function resolvePackageFor(
  config: EntitlementConfig,
  username: string | null | undefined
): { pkg: PackageDefinition; source: EntitlementSource; isLegacyDefault: boolean; assignment?: EntitlementAssignment } {
  const key = String(username || '').trim().toLowerCase();
  const assignment = key ? config.assignments[key] : undefined;
  if (assignment) {
    const assigned = findPackage(config, assignment.packageId);
    if (assigned) return { pkg: assigned, source: 'package', isLegacyDefault: false, assignment };
  }
  const fallback = findPackage(config, config.defaultPackageId);
  if (fallback) {
    return { pkg: fallback, source: 'default', isLegacyDefault: fallback.id === LEGACY_FULL_PACKAGE.id, assignment };
  }
  return { pkg: LEGACY_FULL_PACKAGE, source: 'default', isLegacyDefault: true, assignment };
}

/** The one function every caller uses. Pure: same inputs, same answer. */
export function resolveEntitlements(
  config: EntitlementConfig,
  username: string | null | undefined
): ResolvedEntitlements {
  const { pkg, source, isLegacyDefault, assignment } = resolvePackageFor(config, username);
  const override: MemberOverride = assignment?.overrides || {};

  // 1-3: override, then package, then default package.
  const chartsEnabled = typeof override.charts === 'boolean' ? override.charts : pkg.charts;
  const chartsSource: EntitlementSource =
    typeof override.charts === 'boolean' ? 'override' : source;

  const packageThemes = pkg.themes.mode === 'all' ? [...ALL_THEMES] : [...pkg.themes.allowed];
  const allowedThemes = Array.isArray(override.themes) ? [...override.themes] : packageThemes;
  const themesSource: EntitlementSource = Array.isArray(override.themes) ? 'override' : source;

  const botEnabled = typeof override.botEnabled === 'boolean' ? override.botEnabled : pkg.bot.enabled;
  const botCommands = Array.isArray(override.botCommands) ? [...override.botCommands] : [...pkg.bot.commands];
  const botDailyMessages =
    typeof override.botDailyMessages !== 'undefined' ? override.botDailyMessages : pkg.bot.dailyMessages;
  const botDataScope = override.botDataScope || pkg.bot.dataScope;
  const botSource: EntitlementSource =
    typeof override.botEnabled === 'boolean' ||
    Array.isArray(override.botCommands) ||
    typeof override.botDailyMessages !== 'undefined' ||
    typeof override.botDataScope !== 'undefined'
      ? 'override'
      : source;

  // 4: the global veto, applied last and impossible to override.
  const veto = new Set(config.globalDisabled);
  const charts = veto.has('charts') ? false : chartsEnabled;
  const themeChoiceOpen = !veto.has('themes') && allowedThemes.length > 0;
  const bot = veto.has('bot') ? false : botEnabled;

  return {
    packageId: pkg.id,
    packageNameEn: pkg.nameEn,
    packageNameAr: pkg.nameAr,
    isLegacyDefault,
    version: config.version,
    charts: { enabled: charts, source: veto.has('charts') ? 'global' : chartsSource },
    themes: {
      allowed: themeChoiceOpen ? allowedThemes : [],
      choiceOpen: themeChoiceOpen,
      source: veto.has('themes') ? 'global' : themesSource,
    },
    bot: {
      enabled: bot,
      commands: bot ? botCommands : [],
      dailyMessages: botDailyMessages,
      dataScope: botDataScope,
      source: veto.has('bot') ? 'global' : botSource,
    },
    globalDisabled: [...config.globalDisabled],
  };
}

/** `workouts`, `stats`, `today` … all land on one canonical name. */
export function canonicalBotCommand(command: string): string {
  const key = String(command || '').trim().toLowerCase().replace(/^\//, '');
  return BOT_COMMAND_ALIASES[key] || key;
}

export function countsTowardBotQuota(command: string): boolean {
  return METERED_BOT_COMMANDS.includes(canonicalBotCommand(command));
}

export type BotDenyReason =
  | 'bot_disabled'
  | 'command_not_in_package'
  | 'quota_exhausted';

export interface BotGateResult {
  allowed: boolean;
  reason?: BotDenyReason;
  canonical: string;
  metered: boolean;
  limit: number | null;
  used: number;
  remaining: number | null;
}

/**
 * The server's single answer for "may this member run this command now".
 * `usedToday` is the count already spent today, read from the usage store.
 */
export function gateBotCommand(
  entitlements: ResolvedEntitlements,
  command: string,
  usedToday = 0
): BotGateResult {
  const canonical = canonicalBotCommand(command);
  const metered = countsTowardBotQuota(canonical);
  const limit = entitlements.bot.dailyMessages;
  const used = Math.max(0, Math.floor(usedToday));
  const remaining = limit === null ? null : Math.max(0, limit - used);
  const base = { canonical, metered, limit, used, remaining };

  // Free commands are not gated by the package: they carry no member data.
  if ((FREE_BOT_COMMANDS as readonly string[]).includes(canonical)) {
    return { allowed: true, ...base };
  }
  if (!entitlements.bot.enabled) {
    return { allowed: false, reason: 'bot_disabled', ...base };
  }
  if (!(entitlements.bot.commands as string[]).includes(canonical)) {
    return { allowed: false, reason: 'command_not_in_package', ...base };
  }
  if (metered && limit !== null && used >= limit) {
    return { allowed: false, reason: 'quota_exhausted', ...base };
  }
  return { allowed: true, ...base };
}

/** The commands a member's package actually opens, for the member's own screen. */
export function availableBotCommands(entitlements: ResolvedEntitlements): string[] {
  if (!entitlements.bot.enabled) return [];
  return [...FREE_BOT_COMMANDS, ...(entitlements.bot.commands as string[])];
}
