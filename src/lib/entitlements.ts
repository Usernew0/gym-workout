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
import type { ThemeId } from './theme.js';

export const ENTITLEMENT_FEATURES = ['charts', 'themes', 'bot', 'anatomy', 'reference'] as const;
export type EntitlementFeature = (typeof ENTITLEMENT_FEATURES)[number];

export type EntitlementSource = 'default' | 'package' | 'override' | 'global';

/**
 * The charts a package can open, one by one. These are the charts the Progress tab
 * actually draws; the stat numbers beside them are not charts and stay visible.
 */
export const CHART_IDS = ['volume', 'topSet'] as const;
export type ChartId = (typeof CHART_IDS)[number];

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
  /**
   * Which progress charts are open. `max` is a fixed count: when set, the member gets
   * the first `max` charts of the allowed list in CHART_IDS order, the same ones every
   * time. Opening a chart never spends anything and a refresh never changes the set.
   */
  charts: { mode: 'all' | 'list'; allowed: ChartId[]; max: number | null };
  /**
   * `all` opens every theme; `list` opens only the listed ones. `max` is a fixed
   * count: when set, the member gets the first `max` themes of the allowed list in
   * ALL_THEMES order, the same ones every time.
   */
  themes: { mode: 'all' | 'list'; allowed: ThemeId[]; max: number | null };
  bot: {
    enabled: boolean;
    /** Gated commands this package allows. Free commands are not listed here. */
    commands: GatedBotCommand[];
    /**
     * The number a command gets when its own field is empty. `null` means no cap for
     * that command. It is a default, not a shared pool: two commands with the default
     * each get the whole number.
     */
    dailyMessages: number | null;
    /**
     * A command's own number per day. Set, it replaces the default for that command
     * entirely — it may sit above it. `null` uses the default.
     */
    perCommand: Record<GatedBotCommand, number | null>;
    /**
     * Optional cap on the sum across every metered command. Empty means nothing caps
     * the sum, which is the usual case.
     */
    totalCeiling: number | null;
    /**
     * Writes the member may log from the chat per day (a set, water, weight).
     * Separate from `dailyMessages` on purpose: logging a session must not spend the
     * few answers the package allows. 60 when a stored package does not say.
     */
    logWritesPerDay: number | null;
    /**
     * The chat half of the bot: free text, buttons, and logging a session from the chat.
     * Opt-in per package and off everywhere else, so no member reaches it until it has
     * been exercised on a real chat.
     */
    chatSurface: boolean;
    /** `summary` hides per-exercise detail in /workout and /progress. */
    dataScope: BotDataScope;
    /** A message the member sends from the app to their own Telegram chat. */
    memberSend: { enabled: boolean; perDay: number | null };
    /**
     * Bot-initiated notifications this package receives. Account and security
     * notifications are never listed here: they are always delivered.
     */
    notifications: { water: boolean; workout: boolean };
  };
  /**
   * The anatomy map (front/back view coloured by what the member trained) is its own
   * feature, independent of charts. Prepared here so the anatomy workstream has a
   * stable field to fill; nothing reads it yet.
   */
  anatomy: { enabled: boolean; maxRegions: number | null };
  /**
   * The exercise reference (muscles, angles, curated videos) is its own feature too.
   * The caps are fixed counts of what a member may see, not a per-visit budget:
   * opening the reference never spends anything.
   */
  reference: {
    enabled: boolean;
    maxRegions: number | null;
    maxExercisesPerMuscle: number | null;
    maxVideosPerExercise: number | null;
  };
}

export interface PackageDefinition extends PackageEntitlements {
  id: string;
  nameEn: string;
  nameAr: string;
  /** Free text an admin sees in the panel; never shown to members. */
  note?: string;
  /**
   * What the package is sold for, in EGP, as the admin types it. Nothing charges it:
   * the app has no checkout and the ledger is not an invoice. It is here so the list
   * can be read as a price list, and it stays `null` when nobody has stated one.
   */
  price?: number | null;
  /**
   * The usual subscription length in months. A default for the assign/renew control,
   * not a rule: an assignment carries its own dates, and a package can be sold for any
   * length. `null` means "not stated", which is what every package saved before this
   * field existed reads as.
   */
  durationMonths?: number | null;
  /**
   * Whether the package is offered. A package that is off stays on the members already
   * on it (nothing is taken from them behind an admin's back); it just cannot be picked
   * for a new assignment until it is turned back on.
   */
  active?: boolean;
}

/** Per-member exceptions. A key that is absent is not an override. */
export interface MemberOverride {
  /** Explicit chart list for this member; an empty list closes charts. */
  charts?: ChartId[];
  chartsMax?: number | null;
  /** Explicit theme list for this member; an empty list closes theme choice. */
  themes?: ThemeId[];
  botEnabled?: boolean;
  botCommands?: GatedBotCommand[];
  botDailyMessages?: number | null;
  /** This member's own logging budget; unset follows the package. */
  botLogWritesPerDay?: number | null;
  /** This member's own per-command numbers; an unset key follows the package. */
  botPerCommand?: Partial<Record<GatedBotCommand, number | null>>;
  /** This member's own cap on the sum; unset follows the package. */
  botTotalCeiling?: number | null;
  botDataScope?: BotDataScope;
  botMemberSendEnabled?: boolean;
  botMemberSendPerDay?: number | null;
  botWaterNotifications?: boolean;
  botWorkoutNotifications?: boolean;
  anatomyEnabled?: boolean;
  anatomyMaxRegions?: number | null;
  referenceEnabled?: boolean;
  referenceMaxRegions?: number | null;
  referenceMaxExercises?: number | null;
  referenceMaxVideos?: number | null;
  /**
   * When this exception stops applying, on its own clock. The subscription is not
   * touched: the member keeps the package and loses only what the exception changed.
   * An exception is a bend of a package, not a package, so a date here cannot bring it
   * back after the subscription itself has ended.
   */
  expiresAt?: string;
}

export interface EntitlementAssignment {
  packageId: string;
  overrides?: MemberOverride;
  updatedAt?: string;
  updatedBy?: string;
  /**
   * When the subscription starts. Informational only: it is shown in the admin's
   * review screen and never changes what the member gets.
   */
  startsAt?: string;
  /**
   * When the subscription ends. An assignment whose date has passed stops applying and
   * the member falls back to the default package: expiry is calculated on read, so
   * there is no job that has to run and no account to switch off. Nothing is deleted,
   * which is why a member who comes back keeps their history.
   */
  expiresAt?: string;
  /**
   * When an admin stopped this subscription, and who. A stop is an act, not a date: it
   * ends access at the moment it is recorded rather than at the end date, and it
   * carries a reason because someone will ask why. `expiresAt` is left untouched, so
   * resuming restores the term the member already had.
   */
  stoppedAt?: string;
  stoppedBy?: string;
  stopReason?: string;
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
  /**
   * The body map. Independent of charts and of the reference. `maxRegions` is a fixed
   * count of regions a member may see detail for: null = unlimited, 0 = none, a
   * finite integer = that many. It is a count of what is listed, never a meter:
   * opening or refreshing the map never spends anything.
   */
  anatomy: { enabled: boolean; maxRegions: number | null; source: EntitlementSource };
  /**
   * The exercise reference. Independent switch, and its own caps, same null/0/n
   * meaning: regions, exercises per muscle, videos per exercise. No view meter.
   */
  reference: {
    enabled: boolean;
    maxRegions: number | null;
    maxExercisesPerMuscle: number | null;
    maxVideosPerExercise: number | null;
    source: EntitlementSource;
  };
  charts: {
    /** Charts this member may see, already cut to the package's fixed count. */
    allowed: ChartId[];
    max: number | null;
    /** Convenience: true when at least one chart is open. */
    enabled: boolean;
    source: EntitlementSource;
  };
  themes: {
    /** Themes this member may pick, already cut to the package's fixed count. */
    allowed: ThemeId[];
    max: number | null;
    /** True when the member may choose at all; false means they use the gym default. */
    choiceOpen: boolean;
    source: EntitlementSource;
  };
  bot: {
    enabled: boolean;
    commands: GatedBotCommand[];
    dailyMessages: number | null;
    perCommand: Record<GatedBotCommand, number | null>;
    totalCeiling: number | null;
    logWritesPerDay: number | null;
    /** Free text and buttons in the chat. Off means the bot answers its commands only. */
    chatSurface: boolean;
    dataScope: BotDataScope;
    memberSend: { enabled: boolean; perDay: number | null };
    notifications: { water: boolean; workout: boolean };
    source: EntitlementSource;
  };
  /**
   * The assignment's dates, carried through resolution so the member side and the
   * admin's preview can both say when a package ends instead of guessing.
   */
  subscription: {
    startsAt: string | null;
    expiresAt: string | null;
    /** True when the assignment's date has passed and the default package answered. */
    expired: boolean;
    /**
     * True when an admin stopped it. Kept apart from `expired` because the two are
     * different facts: someone decided this, and their reason is on the record.
     */
    stopped: boolean;
    stoppedAt: string | null;
    stopReason: string | null;
    /** Whole days until expiry (negative once past). null when there is no date. */
    daysLeft: number | null;
  };
  /**
   * The member's exception: what it is, and whether it is still in force. Kept apart
   * from `subscription` because the two end for different reasons, and an admin has to
   * be able to say which one ended.
   */
  overrides: {
    /** True when an exception sets something and its own date has not passed. */
    active: boolean;
    /** The exception's own end date, when it has one. */
    expiresAt: string | null;
    /** True when the exception's date has passed: the package answers as written. */
    expired: boolean;
    /** Whole days until the exception ends (negative once past). null when no date. */
    daysLeft: number | null;
  };
  globalDisabled: EntitlementFeature[];
}

export const ALL_THEMES: ThemeId[] = ['volt', 'calm', 'scoreboard', 'poster', 'current', 'cards'];

/** The package every member is on until an admin assigns one. */
export const LEGACY_FULL_PACKAGE: PackageDefinition = {
  id: 'legacy_full',
  nameEn: 'Full access (legacy)',
  nameAr: 'وصول كامل (الوضع الحالي)',
  charts: { mode: 'all', allowed: [...CHART_IDS], max: null },
  themes: { mode: 'all', allowed: [...ALL_THEMES], max: null },
  anatomy: { enabled: true, maxRegions: null },
  reference: {
    enabled: true,
    maxRegions: null,
    maxExercisesPerMuscle: null,
    maxVideosPerExercise: null,
  },
  bot: {
    enabled: true,
    commands: [...GATED_BOT_COMMANDS],
    dailyMessages: null,
    perCommand: { workout: null, progress: null, pdf: null, excel: null, water: null },
    totalCeiling: null,
    logWritesPerDay: 60,
    chatSurface: false,
    dataScope: 'full',
    memberSend: { enabled: true, perDay: null },
    notifications: { water: true, workout: true },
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

const isChartId = (value: unknown): value is ChartId =>
  typeof value === 'string' && (CHART_IDS as readonly string[]).includes(value);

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

/** Per-command ceilings: a number caps that command, anything else inherits the total. */
function normalizePerCommand(raw: unknown): Record<GatedBotCommand, number | null> {
  const out = {} as Record<GatedBotCommand, number | null>;
  for (const command of GATED_BOT_COMMANDS) {
    const value = (raw as any)?.[command];
    out[command] = value === undefined || value === null ? null : normalizeDailyLimit(value);
  }
  return out;
}

function normalizeScope(value: unknown): BotDataScope {
  return value === 'summary' ? 'summary' : 'full';
}

/**
 * Charts, from stored data. A boolean is accepted for configs written before charts
 * were granular: `true` opened every chart, `false` opened none.
 */
function normalizeCharts(raw: any): PackageEntitlements['charts'] {
  if (raw === true) return { mode: 'all', allowed: [...CHART_IDS], max: null };
  if (raw === false) return { mode: 'list', allowed: [], max: null };
  if (!raw || typeof raw !== 'object') return { mode: 'list', allowed: [], max: null };
  const mode = raw.mode === 'all' ? 'all' : 'list';
  const listed: ChartId[] = Array.isArray(raw.allowed) ? (raw.allowed as unknown[]).filter(isChartId) : [];
  const max = raw.max === null || typeof raw.max === 'undefined' ? null : normalizeDailyLimit(raw.max);
  if (mode === 'all') return { mode: 'all', allowed: [...CHART_IDS], max };
  return { mode: 'list', allowed: [...new Set(listed)], max };
}

function normalizeThemes(raw: any): PackageEntitlements['themes'] {
  if (!raw || typeof raw !== 'object') {
    return { mode: 'all', allowed: [...ALL_THEMES], max: null };
  }
  const mode = raw.mode === 'list' ? 'list' : 'all';
  const listed: ThemeId[] = Array.isArray(raw.allowed) ? (raw.allowed as unknown[]).filter(isThemeId) : [];
  const max = raw.max === null || typeof raw.max === 'undefined' ? null : normalizeDailyLimit(raw.max);
  if (mode === 'all') return { mode: 'all', allowed: [...ALL_THEMES], max };
  // A list with nothing valid left is treated as "no themes", not as "all".
  return { mode: 'list', allowed: [...new Set(listed)], max };
}

/**
 * Reads one package out of stored data. Anything unrecognised falls back to the
 * conservative value for that field, so a half-written document can never open a
 * feature the admin did not name.
 */
/** A price as an admin types it: a non-negative amount, or null when unstated. */
function normalizeMoney(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

/** A default subscription length in months: a whole number of months, or null. */
function normalizeMonths(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 1 || n > 120) return null;
  return n;
}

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
    // Absent is not zero: an unstated price and a stated 0 are different facts, and only
    // the second one means "free".
    price: normalizeMoney(raw.price),
    durationMonths: normalizeMonths(raw.durationMonths),
    // A package saved before this field existed is offered: that is what it was.
    active: raw.active === undefined ? true : raw.active === true,
    charts: normalizeCharts(raw.charts),
    themes: normalizeThemes(raw.themes),
    bot: {
      enabled: raw.bot?.enabled === true,
      commands,
      dailyMessages: normalizeDailyLimit(raw.bot?.dailyMessages),
      perCommand: normalizePerCommand(raw.bot?.perCommand),
      totalCeiling:
        raw.bot?.totalCeiling === undefined ? null : normalizeDailyLimit(raw.bot?.totalCeiling),
      // A package saved before this field existed logs 60 a day, not zero and not
      // unlimited: the number only moves when an admin moves it.
      logWritesPerDay:
        raw.bot?.logWritesPerDay === undefined
          ? 60
          : normalizeDailyLimit(raw.bot?.logWritesPerDay),
      // Absent is shut. Only a package that says so opens the chat half of the bot.
      chatSurface: raw.bot?.chatSurface === true,
      dataScope: normalizeScope(raw.bot?.dataScope),
      memberSend: {
        enabled: raw.bot?.memberSend?.enabled === true,
        perDay: normalizeDailyLimit(raw.bot?.memberSend?.perDay),
      },
      notifications: {
        water: raw.bot?.notifications?.water === true,
        workout: raw.bot?.notifications?.workout === true,
      },
    },
    // Back-compatible defaults: a package saved before these features existed does
    // not silently open them, and `true`/`false` from an older config still read.
    anatomy: {
      enabled: raw.anatomy === true || raw.anatomy?.enabled === true,
      // null = unlimited, 0 = none, a finite integer = that many.
      maxRegions: normalizeDailyLimit(raw.anatomy?.maxRegions),
    },
    reference: {
      enabled: raw.reference === true || raw.reference?.enabled === true,
      maxRegions: normalizeDailyLimit(raw.reference?.maxRegions),
      maxExercisesPerMuscle: normalizeDailyLimit(raw.reference?.maxExercisesPerMuscle),
      maxVideosPerExercise: normalizeDailyLimit(raw.reference?.maxVideosPerExercise),
    },
  };
}

export function normalizeOverride(raw: any): MemberOverride {
  if (!raw || typeof raw !== 'object') return {};
  const out: MemberOverride = {};
  if (Array.isArray(raw.charts)) {
    out.charts = [...new Set((raw.charts as unknown[]).filter(isChartId))] as ChartId[];
  }
  if (raw.chartsMax === null) out.chartsMax = null;
  else if (Number.isFinite(Number(raw.chartsMax))) out.chartsMax = normalizeDailyLimit(raw.chartsMax);
  if (typeof raw.botMemberSendEnabled === 'boolean') out.botMemberSendEnabled = raw.botMemberSendEnabled;
  if (raw.botMemberSendPerDay === null) out.botMemberSendPerDay = null;
  else if (Number.isFinite(Number(raw.botMemberSendPerDay))) {
    out.botMemberSendPerDay = normalizeDailyLimit(raw.botMemberSendPerDay);
  }
  if (typeof raw.botWaterNotifications === 'boolean') out.botWaterNotifications = raw.botWaterNotifications;
  if (typeof raw.botWorkoutNotifications === 'boolean') out.botWorkoutNotifications = raw.botWorkoutNotifications;
  if (typeof raw.anatomyEnabled === 'boolean') out.anatomyEnabled = raw.anatomyEnabled;
  if (raw.anatomyMaxRegions === null) out.anatomyMaxRegions = null;
  else if (Number.isFinite(Number(raw.anatomyMaxRegions))) {
    out.anatomyMaxRegions = normalizeDailyLimit(raw.anatomyMaxRegions);
  }
  if (typeof raw.referenceEnabled === 'boolean') out.referenceEnabled = raw.referenceEnabled;
  if (raw.referenceMaxRegions === null) out.referenceMaxRegions = null;
  else if (Number.isFinite(Number(raw.referenceMaxRegions))) {
    out.referenceMaxRegions = normalizeDailyLimit(raw.referenceMaxRegions);
  }
  if (raw.referenceMaxExercises === null) out.referenceMaxExercises = null;
  else if (Number.isFinite(Number(raw.referenceMaxExercises))) {
    out.referenceMaxExercises = normalizeDailyLimit(raw.referenceMaxExercises);
  }
  if (raw.referenceMaxVideos === null) out.referenceMaxVideos = null;
  else if (Number.isFinite(Number(raw.referenceMaxVideos))) {
    out.referenceMaxVideos = normalizeDailyLimit(raw.referenceMaxVideos);
  }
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
  if (raw.botTotalCeiling === null) {
    out.botTotalCeiling = null;
  } else if (Number.isFinite(Number(raw.botTotalCeiling))) {
    out.botTotalCeiling = normalizeDailyLimit(raw.botTotalCeiling);
  }
  if (raw.botPerCommand && typeof raw.botPerCommand === 'object') {
    const cleaned: Partial<Record<GatedBotCommand, number | null>> = {};
    for (const command of GATED_BOT_COMMANDS) {
      const value = (raw.botPerCommand as any)[command];
      if (value === undefined) continue;
      cleaned[command] = value === null ? null : normalizeDailyLimit(value);
    }
    if (Object.keys(cleaned).length) out.botPerCommand = cleaned;
  }
  if (raw.botLogWritesPerDay === null) {
    out.botLogWritesPerDay = null;
  } else if (Number.isFinite(Number(raw.botLogWritesPerDay))) {
    out.botLogWritesPerDay = normalizeDailyLimit(raw.botLogWritesPerDay);
  }
  if (raw.botDataScope === 'full' || raw.botDataScope === 'summary') {
    out.botDataScope = raw.botDataScope;
  }
  const exceptionEndsAt = normalizeDate(raw.expiresAt);
  if (exceptionEndsAt) out.expiresAt = exceptionEndsAt;
  return out;
}

/**
 * The fields an override actually bends. The exception's own end date is not one of
 * them: a member whose exception only carries a date has no exception at all, and
 * counting the date as a bend would put them in the override log for nothing.
 */
export function overrideFieldKeys(override: MemberOverride | undefined): (keyof MemberOverride)[] {
  return Object.keys(override || {}).filter((key) => key !== 'expiresAt') as (keyof MemberOverride)[];
}

/** True when an exception carries a date that has passed. No date means no end. */
export function isOverrideExpired(
  override: MemberOverride | undefined,
  now: Date = new Date()
): boolean {
  const at = override?.expiresAt;
  if (!at) return false;
  const parsed = Date.parse(at);
  return Number.isFinite(parsed) && parsed <= now.getTime();
}

/** An ISO timestamp, or undefined. A date that cannot be read is dropped, not guessed. */
export function normalizeDate(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const at = Date.parse(value.trim());
  if (!Number.isFinite(at)) return undefined;
  return new Date(at).toISOString();
}

/**
 * Whole days from `now` to `at`: 0 means "later today", negative means it has passed.
 * A date 2 hours away is 0 days, not 1, so "ends today" reads correctly; two and a half
 * days ago is -2, not -3.
 */
export function daysUntil(at: string | undefined | null, now: Date = new Date()): number | null {
  if (!at) return null;
  const target = Date.parse(at);
  if (!Number.isFinite(target)) return null;
  const days = (target - now.getTime()) / 86_400_000;
  return days >= 0 ? Math.floor(days) : -Math.floor(-days);
}

/** True when an assignment carries an end date that has already passed. */
export function isExpired(assignment: EntitlementAssignment | undefined, now: Date = new Date()): boolean {
  const at = assignment?.expiresAt ? Date.parse(assignment.expiresAt) : NaN;
  return Number.isFinite(at) && at <= now.getTime();
}

/**
 * True when an admin stopped this subscription. A stop needs its timestamp: a reason
 * on its own never ends anyone's access, so a half-written document cannot cut a
 * member off by accident.
 */
export function isStopped(assignment: EntitlementAssignment | undefined): boolean {
  const at = assignment?.stoppedAt ? Date.parse(assignment.stoppedAt) : NaN;
  return Number.isFinite(at);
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
      startsAt: normalizeDate(entry.startsAt),
      expiresAt: normalizeDate(entry.expiresAt),
      // A stop is only a stop when it has a timestamp. A reason without one is a
      // leftover from an older save and must not silently end someone's access.
      stoppedAt: normalizeDate(entry.stoppedAt),
      stoppedBy:
        normalizeDate(entry.stoppedAt) && typeof entry.stoppedBy === 'string'
          ? entry.stoppedBy.trim() || undefined
          : undefined,
      stopReason:
        normalizeDate(entry.stoppedAt) && typeof entry.stopReason === 'string'
          ? entry.stopReason.trim() || undefined
          : undefined,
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
  username: string | null | undefined,
  now: Date = new Date()
): {
  pkg: PackageDefinition;
  source: EntitlementSource;
  isLegacyDefault: boolean;
  assignment?: EntitlementAssignment;
  /** The assignment whose date has passed, when there was one. Its overrides stop too. */
  expiredAssignment?: EntitlementAssignment;
  /** The assignment an admin stopped. Its overrides stop too, exactly like an expiry. */
  stoppedAssignment?: EntitlementAssignment;
} {
  const key = String(username || '').trim().toLowerCase();
  const assignment = key ? config.assignments[key] : undefined;
  // An assignment stops applying for two reasons, and they are different facts: a stop
  // is an admin's decision, recorded with a name and a reason; an expiry is a date
  // passing with nobody deciding anything. Both leave the member on the default
  // package, overrides included, and both are reported so a screen can say which one
  // happened instead of showing one word for two things.
  const stoppedAssignment = isStopped(assignment) ? assignment : undefined;
  const expiredAssignment =
    !stoppedAssignment && isExpired(assignment, now) ? assignment : undefined;
  const live = stoppedAssignment || expiredAssignment ? undefined : assignment;
  if (live) {
    const assigned = findPackage(config, live.packageId);
    if (assigned) return { pkg: assigned, source: 'package', isLegacyDefault: false, assignment: live };
  }
  const fallback = findPackage(config, config.defaultPackageId);
  if (fallback) {
    return {
      pkg: fallback,
      source: 'default',
      isLegacyDefault: fallback.id === LEGACY_FULL_PACKAGE.id,
      assignment: live,
      expiredAssignment,
      stoppedAssignment,
    };
  }
  return {
    pkg: LEGACY_FULL_PACKAGE,
    source: 'default',
    isLegacyDefault: true,
    assignment: live,
    expiredAssignment,
    stoppedAssignment,
  };
}

/** The one function every caller uses. Pure: same inputs, same answer. */
export function resolveEntitlements(
  config: EntitlementConfig,
  username: string | null | undefined,
  options: { now?: Date } = {}
): ResolvedEntitlements {
  const now = options.now || new Date();
  const { pkg, source, isLegacyDefault, assignment, expiredAssignment, stoppedAssignment } =
    resolvePackageFor(config, username, now);
  // An exception is a bend of a package, not a package: once its own date passes the
  // member gets the package as written. It cannot outlive the subscription either,
  // because `assignment` is already undefined once that has ended or been stopped.
  const storedOverride: MemberOverride = assignment?.overrides || {};
  const exceptionExpired = isOverrideExpired(storedOverride, now);
  const override: MemberOverride = exceptionExpired ? {} : storedOverride;

  // 1-3: override, then package, then default package.
  const packageCharts = pkg.charts.mode === 'all' ? [...CHART_IDS] : [...pkg.charts.allowed];
  const listedCharts = Array.isArray(override.charts) ? [...override.charts] : packageCharts;
  const chartsMax =
    typeof override.chartsMax !== 'undefined' ? override.chartsMax : pkg.charts.max;
  // A fixed count is applied in CHART_IDS order, so the same member always gets the
  // same charts and a refresh never reshuffles them.
  const orderedCharts = CHART_IDS.filter((id) => listedCharts.includes(id));
  const allowedCharts =
    chartsMax === null ? orderedCharts : orderedCharts.slice(0, Math.max(0, chartsMax));
  const chartsSource: EntitlementSource =
    Array.isArray(override.charts) || typeof override.chartsMax !== 'undefined' ? 'override' : source;

  const packageThemes = pkg.themes.mode === 'all' ? [...ALL_THEMES] : [...pkg.themes.allowed];
  const listedThemes = Array.isArray(override.themes) ? [...override.themes] : packageThemes;
  const themesMax = pkg.themes.max;
  // Same rule as charts: a fixed count is cut in ALL_THEMES order, so the same member
  // always gets the same themes and nothing reshuffles between visits.
  const orderedThemes = ALL_THEMES.filter((id) => listedThemes.includes(id));
  const allowedThemes =
    themesMax === null ? orderedThemes : orderedThemes.slice(0, Math.max(0, themesMax));
  const themesSource: EntitlementSource = Array.isArray(override.themes) ? 'override' : source;

  const anatomyEnabled =
    typeof override.anatomyEnabled === 'boolean' ? override.anatomyEnabled : pkg.anatomy.enabled;
  const anatomyMaxRegions =
    typeof override.anatomyMaxRegions !== 'undefined'
      ? override.anatomyMaxRegions
      : pkg.anatomy.maxRegions;
  const referenceEnabled =
    typeof override.referenceEnabled === 'boolean' ? override.referenceEnabled : pkg.reference.enabled;
  const referenceMaxRegions =
    typeof override.referenceMaxRegions !== 'undefined'
      ? override.referenceMaxRegions
      : pkg.reference.maxRegions;
  const referenceMaxExercises =
    typeof override.referenceMaxExercises !== 'undefined'
      ? override.referenceMaxExercises
      : pkg.reference.maxExercisesPerMuscle;
  const referenceMaxVideos =
    typeof override.referenceMaxVideos !== 'undefined'
      ? override.referenceMaxVideos
      : pkg.reference.maxVideosPerExercise;

  const botEnabled = typeof override.botEnabled === 'boolean' ? override.botEnabled : pkg.bot.enabled;
  const memberSendEnabled =
    typeof override.botMemberSendEnabled === 'boolean'
      ? override.botMemberSendEnabled
      : pkg.bot.memberSend.enabled;
  const memberSendPerDay =
    typeof override.botMemberSendPerDay !== 'undefined'
      ? override.botMemberSendPerDay
      : pkg.bot.memberSend.perDay;
  const waterNotifications =
    typeof override.botWaterNotifications === 'boolean'
      ? override.botWaterNotifications
      : pkg.bot.notifications.water;
  const workoutNotifications =
    typeof override.botWorkoutNotifications === 'boolean'
      ? override.botWorkoutNotifications
      : pkg.bot.notifications.workout;
  const botCommands = Array.isArray(override.botCommands) ? [...override.botCommands] : [...pkg.bot.commands];
  const botDailyMessages =
    typeof override.botDailyMessages !== 'undefined' ? override.botDailyMessages : pkg.bot.dailyMessages;
  // A member's own per-command ceiling bends one command, not the whole pool.
  const botPerCommand = { ...pkg.bot.perCommand };
  if (override.botPerCommand) {
    for (const command of GATED_BOT_COMMANDS) {
      const value = override.botPerCommand[command];
      if (typeof value !== 'undefined') botPerCommand[command] = value;
    }
  }
  const botTotalCeiling =
    typeof override.botTotalCeiling !== 'undefined' ? override.botTotalCeiling : pkg.bot.totalCeiling;
  // A member's own logging budget bends the package the same way their reply budget does.
  const botLogWritesPerDay =
    typeof override.botLogWritesPerDay !== 'undefined'
      ? override.botLogWritesPerDay
      : pkg.bot.logWritesPerDay;
  const botDataScope = override.botDataScope || pkg.bot.dataScope;
  const botSource: EntitlementSource =
    typeof override.botEnabled === 'boolean' ||
    Array.isArray(override.botCommands) ||
    typeof override.botDailyMessages !== 'undefined' ||
    typeof override.botPerCommand !== 'undefined' ||
    typeof override.botTotalCeiling !== 'undefined' ||
    typeof override.botLogWritesPerDay !== 'undefined' ||
    typeof override.botDataScope !== 'undefined' ||
    typeof override.botMemberSendEnabled === 'boolean' ||
    typeof override.botMemberSendPerDay !== 'undefined' ||
    typeof override.botWaterNotifications === 'boolean' ||
    typeof override.botWorkoutNotifications === 'boolean'
      ? 'override'
      : source;

  // 4: the global veto, applied last and impossible to override.
  const veto = new Set(config.globalDisabled);
  const finalCharts = veto.has('charts') ? [] : allowedCharts;
  const anatomy = veto.has('anatomy') ? false : anatomyEnabled;
  const reference = veto.has('reference') ? false : referenceEnabled;
  const themeChoiceOpen = !veto.has('themes') && allowedThemes.length > 0;
  const bot = veto.has('bot') ? false : botEnabled;

  return {
    packageId: pkg.id,
    packageNameEn: pkg.nameEn,
    packageNameAr: pkg.nameAr,
    isLegacyDefault,
    version: config.version,
    anatomy: {
      enabled: anatomy,
      maxRegions: anatomyMaxRegions,
      source: veto.has('anatomy')
        ? 'global'
        : typeof override.anatomyEnabled === 'boolean'
          ? 'override'
          : source,
    },
    reference: {
      enabled: reference,
      maxRegions: referenceMaxRegions,
      maxExercisesPerMuscle: referenceMaxExercises,
      maxVideosPerExercise: referenceMaxVideos,
      source: veto.has('reference')
        ? 'global'
        : typeof override.referenceEnabled === 'boolean' ||
          typeof override.referenceMaxRegions !== 'undefined' ||
          typeof override.referenceMaxExercises !== 'undefined' ||
          typeof override.referenceMaxVideos !== 'undefined'
          ? 'override'
          : source,
    },
    charts: {
      allowed: finalCharts,
      max: chartsMax,
      enabled: finalCharts.length > 0,
      source: veto.has('charts') ? 'global' : chartsSource,
    },
    themes: {
      allowed: themeChoiceOpen ? allowedThemes : [],
      max: themesMax,
      choiceOpen: themeChoiceOpen,
      source: veto.has('themes') ? 'global' : themesSource,
    },
    bot: {
      enabled: bot,
      commands: bot ? botCommands : [],
      dailyMessages: botDailyMessages,
      perCommand: botPerCommand,
      totalCeiling: bot ? botTotalCeiling : null,
      logWritesPerDay: bot ? botLogWritesPerDay : 0,
      // A closed bot closes the chat half with it, and no member exception opens it:
      // the flag belongs to the package.
      chatSurface: bot && pkg.bot.chatSurface,
      dataScope: botDataScope,
      // Sending from the app is a bot surface too, so a closed bot closes it.
      memberSend: {
        enabled: bot && memberSendEnabled,
        perDay: memberSendPerDay,
      },
      notifications: {
        // A closed bot stops its own pushes; account and security notices are never
        // part of this answer and are delivered regardless.
        water: bot && waterNotifications,
        workout: bot && workoutNotifications,
      },
      source: veto.has('bot') ? 'global' : botSource,
    },
    subscription: {
      startsAt: (expiredAssignment || stoppedAssignment || assignment)?.startsAt ?? null,
      expiresAt: (expiredAssignment || stoppedAssignment || assignment)?.expiresAt ?? null,
      expired: Boolean(expiredAssignment),
      /** True when an admin stopped it. A stop and an expiry are not the same event. */
      stopped: Boolean(stoppedAssignment),
      stoppedAt: stoppedAssignment?.stoppedAt ?? null,
      stopReason: stoppedAssignment?.stopReason ?? null,
      daysLeft: daysUntil((expiredAssignment || stoppedAssignment || assignment)?.expiresAt, now),
    },
    overrides: {
      active: !exceptionExpired && overrideFieldKeys(storedOverride).length > 0,
      expiresAt: storedOverride.expiresAt ?? null,
      expired: exceptionExpired,
      daysLeft: daysUntil(storedOverride.expiresAt, now),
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

export type SendDenyReason = 'send_disabled' | 'send_quota_exhausted';

export interface MemberSendGate {
  allowed: boolean;
  reason?: SendDenyReason;
  limit: number | null;
  used: number;
  remaining: number | null;
}

/** May this member send a message from the app to their own Telegram chat now? */
export function gateMemberSend(
  entitlements: ResolvedEntitlements,
  usedToday = 0
): MemberSendGate {
  const limit = entitlements.bot.memberSend.perDay;
  const used = Math.max(0, Math.floor(usedToday));
  const remaining = limit === null ? null : Math.max(0, limit - used);
  if (!entitlements.bot.memberSend.enabled) {
    return { allowed: false, reason: 'send_disabled', limit, used, remaining };
  }
  if (limit !== null && used >= limit) {
    return { allowed: false, reason: 'send_quota_exhausted', limit, used, remaining };
  }
  return { allowed: true, limit, used, remaining };
}

/** Bot pushes a package can switch off. Security and account notices are not here. */
export type GatedNotificationKind = 'water' | 'workout' | 'monthly';

export function gateBotNotification(
  entitlements: ResolvedEntitlements,
  kind: GatedNotificationKind
): { allowed: boolean; reason?: 'notification_not_in_package' } {
  if (kind === 'monthly') {
    // No package lists a monthly summary yet, and this does not add one: the field is read if a
    // package grows it, and until then the answer is no, so nothing is gated by this line.
    const monthly = (entitlements.bot.notifications as { monthly?: boolean }).monthly;
    return monthly === true
      ? { allowed: true }
      : { allowed: false, reason: 'notification_not_in_package' };
  }
  if (kind === 'water') {
    return entitlements.bot.notifications.water
      ? { allowed: true }
      : { allowed: false, reason: 'notification_not_in_package' };
  }
  return entitlements.bot.notifications.workout
    ? { allowed: true }
    : { allowed: false, reason: 'notification_not_in_package' };
}

/** The commands a member's package actually opens, for the member's own screen. */
export function availableBotCommands(entitlements: ResolvedEntitlements): string[] {
  if (!entitlements.bot.enabled) return [];
  return [...FREE_BOT_COMMANDS, ...(entitlements.bot.commands as string[])];
}
