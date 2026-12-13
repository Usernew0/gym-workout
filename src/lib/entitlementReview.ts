/**
 * The admin's read-only review of packages: who runs out when, what an admin changed
 * for a member and what it was before, and what one member's package actually resolves
 * to right now.
 *
 * Nothing here writes. It is a pure reading of the same config the resolver uses, so
 * the preview cannot disagree with what the member gets: both call
 * `resolveEntitlements` from `src/lib/entitlements.ts`, with the same clock passed in.
 *
 * The three answers the roadmap asks for live in three functions:
 *   buildExpiringRows  - who has an end date, soonest first
 *   buildOverrideRows  - who has an exception today, and which fields it sets
 *   buildAuditRows     - the history: who changed it, when, and the value before
 *   previewMember      - one member's resolved package, surface by surface
 */
import {
  ALL_THEMES,
  EntitlementAssignment,
  EntitlementConfig,
  EntitlementFeature,
  EntitlementSource,
  MemberOverride,
  ResolvedEntitlements,
  daysUntil,
  isOverrideExpired,
  overrideFieldKeys,
  resolveEntitlements,
  resolvePackageFor,
} from './entitlements.js';

/** A subscription that ends within this many days is flagged as running out. */
export const EXPIRING_SOON_DAYS = 7;

export type ExpiryState = 'expired' | 'today' | 'soon' | 'later';

export interface ExpiringRow {
  username: string;
  packageId: string;
  packageNameEn: string;
  packageNameAr: string;
  /** True when the package named is the one they fall back to, not the one they bought. */
  expired: boolean;
  startsAt: string | null;
  expiresAt: string;
  /** Whole days until the end date; negative once past. */
  daysLeft: number;
  state: ExpiryState;
  hasOverride: boolean;
  updatedBy: string | null;
  updatedAt: string | null;
}

const expiryState = (expiresAt: string, now: Date): ExpiryState => {
  const left = Date.parse(expiresAt) - now.getTime();
  if (!Number.isFinite(left) || left <= 0) return 'expired';
  if (left < 86_400_000) return 'today';
  if (left <= EXPIRING_SOON_DAYS * 86_400_000) return 'soon';
  return 'later';
};

/**
 * Every assignment that carries an end date, soonest first.
 *
 * An expired row still appears: it is the answer to "who ran out and is now on the
 * default package", which is the list an admin works from. The package named on an
 * expired row is the one they fall back to, and `expired` says so.
 */
export function buildExpiringRows(config: EntitlementConfig, now: Date = new Date()): ExpiringRow[] {
  const rows: ExpiringRow[] = [];
  for (const [username, assignment] of Object.entries(config.assignments || {})) {
    const expiresAt = assignment?.expiresAt;
    if (!expiresAt) continue;
    const daysLeft = daysUntil(expiresAt, now);
    if (daysLeft === null) continue;
    const resolved = resolvePackageFor(config, username, now);
    rows.push({
      username,
      packageId: resolved.pkg.id,
      packageNameEn: resolved.pkg.nameEn,
      packageNameAr: resolved.pkg.nameAr,
      expired: Boolean(resolved.expiredAssignment),
      startsAt: assignment.startsAt ?? null,
      expiresAt,
      daysLeft,
      state: expiryState(expiresAt, now),
      hasOverride: hasAnyOverride(assignment.overrides),
      updatedBy: assignment.updatedBy ?? null,
      updatedAt: assignment.updatedAt ?? null,
    });
  }
  return rows.sort((a, b) => {
    const byDate = Date.parse(a.expiresAt) - Date.parse(b.expiresAt);
    return byDate !== 0 ? byDate : a.username.localeCompare(b.username);
  });
}

/** One field an override sets, with both labels so the panel can render either language. */
export interface OverrideField {
  key: keyof MemberOverride;
  labelEn: string;
  labelAr: string;
  value: string;
}

/** The label for every field an override can set. One table, so a new field cannot be
 *  added to the resolver and forgotten in the screen. */
export const OVERRIDE_FIELD_LABELS: Record<keyof MemberOverride, { en: string; ar: string }> = {
  charts: { en: 'Charts', ar: 'الرسوم' },
  chartsMax: { en: 'Charts shown', ar: 'عدد الرسوم المعروضة' },
  themes: { en: 'Themes', ar: 'الثيمات' },
  botEnabled: { en: 'Bot', ar: 'البوت' },
  botCommands: { en: 'Bot commands', ar: 'أوامر البوت' },
  botDailyMessages: { en: 'Bot messages a day', ar: 'رسائل البوت في اليوم' },
  botDataScope: { en: 'Bot data scope', ar: 'بيانات البوت' },
  botMemberSendEnabled: { en: 'Send from the app', ar: 'الإرسال من التطبيق' },
  botMemberSendPerDay: { en: 'App sends a day', ar: 'إرسال من التطبيق في اليوم' },
  botWaterNotifications: { en: 'Water reminders', ar: 'تنبيهات الماء' },
  botWorkoutNotifications: { en: 'Workout reminders', ar: 'تنبيهات التمرين' },
  anatomyEnabled: { en: 'Body map', ar: 'خريطة الجسم' },
  anatomyMaxRegions: { en: 'Map regions', ar: 'مناطق الخريطة' },
  referenceEnabled: { en: 'Reference', ar: 'المرجع' },
  referenceMaxRegions: { en: 'Reference regions', ar: 'مناطق المرجع' },
  referenceMaxExercises: { en: 'Exercises per muscle', ar: 'تمارين لكل عضلة' },
  referenceMaxVideos: { en: 'Videos per exercise', ar: 'فيديوهات لكل تمرين' },
  // The exception's own end date. It is not a bend, so it never becomes a field chip;
  // the label is here because every override field has to be readable somewhere.
  expiresAt: { en: 'Exception ends', ar: 'انتهاء الاستثناء' },
};

const ON = { en: 'on', ar: 'مفتوح' };
const OFF = { en: 'off', ar: 'مقفول' };
const UNLIMITED = { en: 'no cap', ar: 'بلا حد' };

const boolText = (value: boolean) => (value ? ON : OFF);
const capText = (value: number | null | undefined) =>
  value === null || value === undefined ? UNLIMITED : { en: String(value), ar: String(value) };
const listText = (values: string[] | undefined) =>
  !values || values.length === 0
    ? { en: 'none', ar: 'مفيش' }
    : { en: values.join(', '), ar: values.join(', ') };

export const hasAnyOverride = (override: MemberOverride | undefined): boolean =>
  overrideFieldKeys(override).length > 0;

/**
 * The fields an override actually sets, in a stable order, as text an admin can read.
 * An override that sets nothing is not a row: a member on the plain package is not an
 * exception, and listing them as one would make the log useless.
 */
export function overrideFields(override: MemberOverride | undefined): OverrideField[] {
  if (!override) return [];
  const out: OverrideField[] = [];
  // The value stays in one form in both languages: these are command names, numbers and
  // on/off, and translating them per language made the chip unreadable.
  const push = (key: keyof MemberOverride, value: { en: string; ar: string }) => {
    const label = OVERRIDE_FIELD_LABELS[key];
    out.push({ key, labelEn: label.en, labelAr: label.ar, value: value.en });
  };
  if (Array.isArray(override.charts)) push('charts', listText(override.charts));
  if (typeof override.chartsMax !== 'undefined') push('chartsMax', capText(override.chartsMax));
  if (Array.isArray(override.themes)) push('themes', listText(override.themes));
  if (typeof override.botEnabled === 'boolean') push('botEnabled', boolText(override.botEnabled));
  if (Array.isArray(override.botCommands)) push('botCommands', listText(override.botCommands));
  if (typeof override.botDailyMessages !== 'undefined') push('botDailyMessages', capText(override.botDailyMessages));
  if (typeof override.botDataScope !== 'undefined') push('botDataScope', { en: override.botDataScope, ar: override.botDataScope });
  if (typeof override.botMemberSendEnabled === 'boolean') push('botMemberSendEnabled', boolText(override.botMemberSendEnabled));
  if (typeof override.botMemberSendPerDay !== 'undefined') push('botMemberSendPerDay', capText(override.botMemberSendPerDay));
  if (typeof override.botWaterNotifications === 'boolean') push('botWaterNotifications', boolText(override.botWaterNotifications));
  if (typeof override.botWorkoutNotifications === 'boolean') push('botWorkoutNotifications', boolText(override.botWorkoutNotifications));
  if (typeof override.anatomyEnabled === 'boolean') push('anatomyEnabled', boolText(override.anatomyEnabled));
  if (typeof override.anatomyMaxRegions !== 'undefined') push('anatomyMaxRegions', capText(override.anatomyMaxRegions));
  if (typeof override.referenceEnabled === 'boolean') push('referenceEnabled', boolText(override.referenceEnabled));
  if (typeof override.referenceMaxRegions !== 'undefined') push('referenceMaxRegions', capText(override.referenceMaxRegions));
  if (typeof override.referenceMaxExercises !== 'undefined') push('referenceMaxExercises', capText(override.referenceMaxExercises));
  if (typeof override.referenceMaxVideos !== 'undefined') push('referenceMaxVideos', capText(override.referenceMaxVideos));
  return out;
}

export interface OverrideRow {
  username: string;
  packageId: string;
  packageNameEn: string;
  packageNameAr: string;
  fields: OverrideField[];
  updatedBy: string | null;
  updatedAt: string | null;
  /** When the subscription ends. The exception has its own date, below. */
  expiresAt: string | null;
  daysLeft: number | null;
  /** True when the subscription ended, which takes the exception with it. */
  expired: boolean;
  /** The exception's own end date, when an admin gave it one. */
  overrideExpiresAt: string | null;
  overrideDaysLeft: number | null;
  /** True when the exception's own date passed while the subscription is still running. */
  overrideExpired: boolean;
}

/** Every member whose package is currently bent by an exception. */
export function buildOverrideRows(config: EntitlementConfig, now: Date = new Date()): OverrideRow[] {
  const rows: OverrideRow[] = [];
  for (const [username, assignment] of Object.entries(config.assignments || {})) {
    const fields = overrideFields(assignment?.overrides);
    if (fields.length === 0) continue;
    const resolved = resolvePackageFor(config, username, now);
    rows.push({
      username,
      packageId: resolved.pkg.id,
      packageNameEn: resolved.pkg.nameEn,
      packageNameAr: resolved.pkg.nameAr,
      fields,
      updatedBy: assignment.updatedBy ?? null,
      updatedAt: assignment.updatedAt ?? null,
      expiresAt: assignment.expiresAt ?? null,
      daysLeft: daysUntil(assignment.expiresAt, now),
      expired: Boolean(resolved.expiredAssignment),
      overrideExpiresAt: assignment?.overrides?.expiresAt ?? null,
      overrideDaysLeft: daysUntil(assignment?.overrides?.expiresAt, now),
      overrideExpired: isOverrideExpired(assignment?.overrides, now),
    });
  }
  return rows.sort((a, b) => a.username.localeCompare(b.username));
}

// ---------------------------------------------------------------------------
// The change log
// ---------------------------------------------------------------------------

/**
 * One stored audit entry, as the admin review endpoint returns it. Declared here rather
 * than imported from the server so this module stays usable in the browser.
 */
export interface AuditEntry {
  id: string;
  username: string;
  action: string;
  details: string;
  timestamp: string;
}

/** What the server writes into an activity entry when a package config is saved. */
export const ENTITLEMENT_AUDIT_ACTIONS = ['entitlement.assign', 'entitlement.remove', 'entitlement.packages'] as const;
export type EntitlementAuditAction = (typeof ENTITLEMENT_AUDIT_ACTIONS)[number];

export interface AuditChange {
  field: string;
  labelEn: string;
  labelAr: string;
  before: string;
  after: string;
}

export interface AuditRow {
  id: string;
  at: string;
  actor: string;
  /** The member the change is about; null for a package-level change. */
  member: string | null;
  action: string;
  changes: AuditChange[];
  /** The raw line, kept for an entry this screen cannot parse. */
  raw: string;
}

const fieldLabel = (field: string): { en: string; ar: string } => {
  const known = (OVERRIDE_FIELD_LABELS as Record<string, { en: string; ar: string }>)[field];
  if (known) return known;
  if (field === 'package') return { en: 'Package', ar: 'الباقة' };
  if (field.startsWith('package:')) {
    const id = field.slice('package:'.length);
    return { en: `Package ${id}`, ar: `الباقة ${id}` };
  }
  if (field === 'defaultPackage') return { en: 'Default package', ar: 'الباقة الافتراضية' };
  if (field === 'expiresAt') return { en: 'End date', ar: 'تاريخ الانتهاء' };
  if (field === 'overrideExpiresAt') return { en: 'Exception ends', ar: 'انتهاء الاستثناء' };
  if (field === 'startsAt') return { en: 'Start date', ar: 'تاريخ البداية' };
  if (field === 'stoppedAt') return { en: 'Stopped on', ar: 'اتوقف في' };
  if (field === 'stoppedBy') return { en: 'Stopped by', ar: 'اتوقف بواسطة' };
  if (field === 'stopReason') return { en: 'Stop reason', ar: 'سبب الإيقاف' };
  return { en: field, ar: field };
};

/**
 * The server stores a change as JSON inside the entry's details. Anything that does not
 * parse is kept as one raw line rather than dropped: an audit trail that hides the
 * entries it could not read is worse than a plain sentence.
 */
export function buildAuditRows(entries: AuditEntry[]): AuditRow[] {
  const rows: AuditRow[] = [];
  for (const entry of entries || []) {
    if (!(ENTITLEMENT_AUDIT_ACTIONS as readonly string[]).includes(entry.action)) continue;
    let parsed: any = null;
    try {
      parsed = JSON.parse(entry.details);
    } catch {
      parsed = null;
    }
    const changes: AuditChange[] = Array.isArray(parsed?.changes)
      ? parsed.changes
          .filter((change: any) => change && typeof change.field === 'string')
          .map((change: any) => {
            const label = fieldLabel(change.field);
            return {
              field: change.field,
              labelEn: label.en,
              labelAr: label.ar,
              before: String(change.before ?? ''),
              after: String(change.after ?? ''),
            };
          })
      : [];
    rows.push({
      id: entry.id,
      at: entry.timestamp,
      actor: entry.username,
      member: typeof parsed?.member === 'string' ? parsed.member : null,
      action: entry.action,
      changes,
      raw: entry.details,
    });
  }
  return rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

// ---------------------------------------------------------------------------
// Preview as member
// ---------------------------------------------------------------------------

export type SurfaceKey = 'charts' | 'themes' | 'bot' | 'anatomy' | 'reference';

export interface SurfaceView {
  key: SurfaceKey;
  labelEn: string;
  labelAr: string;
  open: boolean;
  source: EntitlementSource;
  detailEn: string;
  detailAr: string;
}

export interface MemberPreview {
  username: string;
  packageId: string;
  packageNameEn: string;
  packageNameAr: string;
  /** Which layer answered: an exception, the package, the default package, or the veto. */
  source: EntitlementSource;
  isLegacyDefault: boolean;
  startsAt: string | null;
  expiresAt: string | null;
  daysLeft: number | null;
  expired: boolean;
  /** The exception on this member, and whether it is still in force. */
  overrides: ResolvedEntitlements['overrides'];
  vetoes: EntitlementFeature[];
  surfaces: SurfaceView[];
  /** The exact answer the member's own screens and the bot receive. */
  entitlements: ResolvedEntitlements;
}

const SURFACE_LABELS: Record<SurfaceKey, { en: string; ar: string }> = {
  charts: { en: 'Progress charts', ar: 'رسوم التقدم' },
  themes: { en: 'Themes', ar: 'الثيمات' },
  bot: { en: 'Telegram bot', ar: 'بوت تليجرام' },
  anatomy: { en: 'Body map', ar: 'خريطة الجسم' },
  reference: { en: 'Exercise reference', ar: 'مرجع التمارين' },
};

const countText = (n: number | null) => (n === null ? { en: 'no cap', ar: 'بلا حد' } : { en: String(n), ar: String(n) });

/**
 * One member's resolved package, surface by surface, with the layer that answered.
 *
 * This calls the resolver the member's own screens call, with the same clock, so a
 * preview that says "reference closed" and a member screen that shows it open cannot
 * both be right.
 */
export function previewMember(
  config: EntitlementConfig,
  username: string,
  now: Date = new Date()
): MemberPreview {
  const entitlements = resolveEntitlements(config, username, { now });
  const { source } = resolvePackageFor(config, username, now);
  const charts = entitlements.charts;
  const themes = entitlements.themes;
  const bot = entitlements.bot;
  const anatomy = entitlements.anatomy;
  const reference = entitlements.reference;

  const surfaces: SurfaceView[] = [
    {
      key: 'charts',
      labelEn: SURFACE_LABELS.charts.en,
      labelAr: SURFACE_LABELS.charts.ar,
      open: charts.enabled,
      source: charts.source,
      detailEn: charts.enabled ? `${charts.allowed.length} open: ${charts.allowed.join(', ')}` : 'no chart open',
      detailAr: charts.enabled ? `${charts.allowed.length} مفتوح: ${charts.allowed.join(', ')}` : 'مفيش رسم مفتوح',
    },
    {
      key: 'themes',
      labelEn: SURFACE_LABELS.themes.en,
      labelAr: SURFACE_LABELS.themes.ar,
      open: themes.choiceOpen,
      source: themes.source,
      detailEn: themes.choiceOpen ? `${themes.allowed.length} of ${ALL_THEMES.length}: ${themes.allowed.join(', ')}` : 'choice closed, gym default applies',
      detailAr: themes.choiceOpen ? `${themes.allowed.length} من ${ALL_THEMES.length}: ${themes.allowed.join(', ')}` : 'الاختيار مقفول، بيمشي على ثيم الجيم',
    },
    {
      key: 'bot',
      labelEn: SURFACE_LABELS.bot.en,
      labelAr: SURFACE_LABELS.bot.ar,
      open: bot.enabled,
      source: bot.source,
      detailEn: bot.enabled
        ? `${bot.commands.length} commands, ${countText(bot.dailyMessages).en} replies a day, ${bot.dataScope} data`
        : 'closed',
      detailAr: bot.enabled
        ? `${bot.commands.length} أمر، ${countText(bot.dailyMessages).ar} رد في اليوم، بيانات ${bot.dataScope}`
        : 'مقفول',
    },
    {
      key: 'anatomy',
      labelEn: SURFACE_LABELS.anatomy.en,
      labelAr: SURFACE_LABELS.anatomy.ar,
      open: anatomy.enabled,
      source: anatomy.source,
      detailEn: anatomy.enabled ? `regions ${countText(anatomy.maxRegions).en}` : 'closed',
      detailAr: anatomy.enabled ? `مناطق ${countText(anatomy.maxRegions).ar}` : 'مقفول',
    },
    {
      key: 'reference',
      labelEn: SURFACE_LABELS.reference.en,
      labelAr: SURFACE_LABELS.reference.ar,
      open: reference.enabled,
      source: reference.source,
      detailEn: reference.enabled
        ? `regions ${countText(reference.maxRegions).en}, ${countText(reference.maxExercisesPerMuscle).en} exercises a muscle, ${countText(reference.maxVideosPerExercise).en} videos an exercise`
        : 'closed',
      detailAr: reference.enabled
        ? `مناطق ${countText(reference.maxRegions).ar}، ${countText(reference.maxExercisesPerMuscle).ar} تمرين لكل عضلة، ${countText(reference.maxVideosPerExercise).ar} فيديو لكل تمرين`
        : 'مقفول',
    },
  ];

  return {
    username: String(username || '').trim().toLowerCase(),
    packageId: entitlements.packageId,
    packageNameEn: entitlements.packageNameEn,
    packageNameAr: entitlements.packageNameAr,
    source,
    isLegacyDefault: entitlements.isLegacyDefault,
    startsAt: entitlements.subscription.startsAt,
    expiresAt: entitlements.subscription.expiresAt,
    daysLeft: entitlements.subscription.daysLeft,
    expired: entitlements.subscription.expired,
    overrides: entitlements.overrides,
    vetoes: [...entitlements.globalDisabled],
    surfaces,
    entitlements,
  };
}

/** Everyone an admin can preview: assigned members first, then the roster's own names. */
export function previewCandidates(config: EntitlementConfig, roster: string[] = []): string[] {
  const names = new Set<string>();
  Object.keys(config.assignments || {}).forEach((name) => names.add(name));
  roster.forEach((name) => {
    const key = String(name || '').trim().toLowerCase();
    if (key) names.add(key);
  });
  return [...names].sort();
}

export type { EntitlementAssignment };
