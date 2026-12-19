/**
 * Admin panel: packages.
 *
 * One screen that answers three questions an admin actually asks:
 *   - what does each package open? (charts, themes, bot commands, daily replies, data detail)
 *   - who is on which package, and what exceptions does one member have?
 *   - what is closed for everyone, whatever the package says?
 *
 * The component is props-driven and does no data access of its own, so the same
 * markup can be rendered in the screenshot harness and in the panel. The server
 * owns validation: this screen cannot save a config the API would refuse, and an
 * error from the API is shown instead of being swallowed.
 */
import React, { useMemo, useState } from 'react';
import { AlertCircle, Check, Crown, Plus, Search, ShieldOff, Trash2, Users } from 'lucide-react';
import { Dialog } from './Dialog';
import { toneFor } from './packageTones';
import { readableDate } from './formatDate';
import {
  ALL_THEMES,
  CHART_IDS,
  ChartId,
  EntitlementConfig,
  EntitlementFeature,
  GATED_BOT_COMMANDS,
  MemberOverride,
  PackageDefinition,
  emptyEntitlementConfig,
  overrideFieldKeys,
} from '../../lib/entitlements';
import type { ThemeId } from '../../lib/theme';

export type EntitlementsLang = 'en' | 'ar';

export interface PackageMember {
  username: string;
  displayName?: string;
}

export interface EntitlementPackagesPanelProps {
  config: EntitlementConfig;
  members: PackageMember[];
  lang: EntitlementsLang;
  saving?: boolean;
  status?: { kind: 'ok' | 'error'; text: string } | null;
  onSave: (config: EntitlementConfig) => void;
  /** Panel chrome (the outer section header) is drawn by the caller. */
  compact?: boolean;
}

/* Keyed by ThemeId, not by string: a new theme that is not named here used to
   crash this screen on open (the label lookup returned undefined), so the type
   now refuses to compile until every theme has a name. */
const THEME_LABELS: Record<ThemeId, { en: string; ar: string }> = {
  volt: { en: 'Volt', ar: 'فولت' },
  calm: { en: 'Calm', ar: 'هدوء' },
  scoreboard: { en: 'Scoreboard', ar: 'سكوربورد' },
  poster: { en: 'Poster', ar: 'بوستر' },
  current: { en: 'Classic', ar: 'الحالي' },
  cards: { en: 'Cards', ar: 'الكروت' },
};

/** The four metered commands with a ceiling of their own, in the order the panel shows them. */
const COMMAND_LIMIT_FIELDS: { command: 'pdf' | 'excel' | 'progress' | 'workout'; en: string; ar: string }[] = [
  { command: 'pdf', en: 'PDF / day', ar: 'PDF / يوم' },
  { command: 'excel', en: 'Excel / day', ar: 'Excel / يوم' },
  { command: 'progress', en: 'Progress / day', ar: 'التقدم / يوم' },
  { command: 'workout', en: 'Workout / day', ar: 'التمرين / يوم' },
];

const COMMAND_LABELS: Record<string, { en: string; ar: string }> = {
  workout: { en: '/workout', ar: '/workout' },
  progress: { en: '/progress', ar: '/progress' },
  pdf: { en: '/pdf', ar: '/pdf' },
  excel: { en: '/excel', ar: '/excel' },
  water: { en: '/water', ar: '/water' },
};

const CHART_LABELS: Record<ChartId, { en: string; ar: string }> = {
  volume: { en: 'Weekly volume', ar: 'الحجم الأسبوعي' },
  topSet: { en: 'Top set per week', ar: 'أعلى وزن أسبوعي' },
};

const FEATURE_LABELS: Record<EntitlementFeature, { en: string; ar: string }> = {
  charts: { en: 'Progress charts', ar: 'رسوم التقدم' },
  themes: { en: 'Theme choice', ar: 'اختيار الشكل' },
  bot: { en: 'Telegram bot', ar: 'بوت تليجرام' },
  anatomy: { en: 'Body map', ar: 'خريطة الجسم' },
  reference: { en: 'Exercise reference', ar: 'مرجع التمارين' },
};

const t = (lang: EntitlementsLang, en: string, ar: string) => (lang === 'ar' ? ar : en);

function blankPackage(index: number): PackageDefinition {
  return {
    id: `package_${Date.now().toString(36)}_${index}`,
    nameEn: `Package ${index + 1}`,
    nameAr: `باقة ${index + 1}`,
    charts: { mode: 'list', allowed: [], max: null },
    themes: { mode: 'list', allowed: ['volt'], max: null },
    bot: {
      enabled: false,
      commands: [],
      dailyMessages: null,
      dataScope: 'summary',
      memberSend: { enabled: false, perDay: null },
      notifications: { water: false, workout: false },
    },
    anatomy: { enabled: false, maxRegions: null },
    reference: { enabled: false, maxRegions: null, maxExercisesPerMuscle: null, maxVideosPerExercise: null },
  };
}

/** One readable line about what a package grants, so the list can be read without opening it. */
function packageSummary(pkg: PackageDefinition, lang: EntitlementsLang): string {
  const count = (n: number, total: number) =>
    n >= total ? t(lang, 'all', 'الكل') : `${n}/${total}`;
  const charts = pkg.charts.mode === 'all' ? CHART_IDS.length : pkg.charts.allowed.length;
  const themes = pkg.themes.mode === 'all' ? ALL_THEMES.length : pkg.themes.allowed.length;
  const off = t(lang, 'off', 'مقفول');
  const bot = pkg.bot.enabled
    ? `${pkg.bot.commands.length} ${t(lang, 'commands', 'أوامر')}${
        pkg.bot.dailyMessages === null
          ? `, ${t(lang, 'no daily cap', 'من غير حد يومي')}`
          : `, ${pkg.bot.dailyMessages}/${t(lang, 'day', 'يوم')}`
      }`
    : off;
  const bodyMap = pkg.anatomy.enabled
    ? pkg.anatomy.maxRegions === null
      ? t(lang, 'all regions', 'كل المناطق')
      : `${pkg.anatomy.maxRegions} ${t(lang, 'regions', 'مناطق')}`
    : off;
  return [
    `${t(lang, 'Charts', 'الرسوم')}: ${count(charts, CHART_IDS.length)}`,
    `${t(lang, 'Themes', 'الثيمات')}: ${count(themes, ALL_THEMES.length)}`,
    `${t(lang, 'Bot', 'البوت')}: ${bot}`,
    `${t(lang, 'Body map', 'خريطة الجسم')}: ${bodyMap}`,
    `${t(lang, 'Reference', 'المرجع')}: ${pkg.reference.enabled ? t(lang, 'open', 'مفتوح') : off}`,
  ].join(' · ');
}

/** What each global switch actually closes, in the member's own terms. */
const FEATURE_HINTS: Record<EntitlementFeature, { en: string; ar: string }> = {
  charts: { en: 'The progress charts on the member screen', ar: 'رسوم التقدم في شاشة العضو' },
  themes: { en: 'Choosing a colour theme', ar: 'اختيار شكل الألوان' },
  bot: { en: 'The Telegram bot and its commands', ar: 'بوت تيليجرام وأوامره' },
  anatomy: { en: 'The body map of the muscles a session worked', ar: 'خريطة الجسم للعضلات اللي اشتغلت' },
  reference: { en: 'The exercise reference: muscles, exercises, videos', ar: 'مرجع التمارين: العضلات والتمارين والفيديوهات' },
};

const Toggle: React.FC<{
  on: boolean;
  onChange: (next: boolean) => void;
  label: string;
  hint?: string;
  testId?: string;
}> = ({ on, onChange, label, hint, testId }) => (
  <button
    type="button"
    data-testid={testId}
    onClick={() => onChange(!on)}
    className={`w-full flex items-center justify-between gap-3 rounded-xl border px-3 py-2 text-start transition-colors cursor-pointer ${
      on ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-white/10 bg-neutral-950/60'
    }`}
  >
    <span className="min-w-0">
      <span className="block text-[12px] font-semibold text-neutral-100">{label}</span>
      {hint && <span className="block text-[10px] text-neutral-500 mt-0.5">{hint}</span>}
    </span>
    <span
      className={`shrink-0 w-9 h-5 rounded-full relative transition-colors ${
        on ? 'bg-emerald-500' : 'bg-neutral-700'
      }`}
    >
      <span
        className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${
          on ? 'start-[18px]' : 'start-0.5'
        }`}
      />
    </span>
  </button>
);

/** A fixed-count control: empty = unlimited (null), 0 = none, n = that many. */
const CapInput: React.FC<{
  label: string;
  value: number | null;
  onChange: (next: number | null) => void;
  lang: EntitlementsLang;
  testId?: string;
  placeholder?: string;
}> = ({ label, value, onChange, lang, testId, placeholder }) => (
  <label className="space-y-1 block">
    <span className="text-[10px] text-neutral-400 block">{label}</span>
    <input
      type="number"
      min={0}
      data-testid={testId}
      placeholder={placeholder || t(lang, 'All', 'الكل')}
      value={value === null ? '' : value}
      onChange={(e) => onChange(e.target.value === '' ? null : Math.max(0, Number(e.target.value)))}
      className="w-full rounded-lg border border-white/10 bg-neutral-900 px-1.5 py-1 text-[11px] text-white outline-none focus:border-amber-500/50"
    />
  </label>
);

/**
 * A field label sits at its own field's edge.
 *
 * The app-wide Arabic rule (`index.css`) gives every span `unicode-bidi: plaintext` so an
 * untranslated English sentence keeps its punctuation at the end. That rule also resolves
 * a *label* by its first strong character, so «PDF / يوم» was laid out as a left-to-right
 * paragraph and sat against the left edge of a field whose Arabic neighbours sat right.
 * These labels opt out of plaintext and take the panel's direction, so the whole column
 * lines up whatever the label happens to start with.
 */
const labelDir = (lang: 'ar' | 'en') => {
  const rtl = lang === 'ar';
  return {
    dir: rtl ? ('rtl' as const) : ('ltr' as const),
    style: { unicodeBidi: 'isolate' as const, textAlign: rtl ? ('right' as const) : ('left' as const) },
  };
};

export const EntitlementPackagesPanel: React.FC<EntitlementPackagesPanelProps> = ({
  config,
  members,
  lang,
  saving = false,
  status = null,
  onSave,
  compact = false,
}) => {
  const [draft, setDraft] = useState<EntitlementConfig>(config);
  const [dirty, setDirty] = useState(false);
  const [search, setSearch] = useState('');
  const [openMember, setOpenMember] = useState<string | null>(null);
  /** Which package's editor is open. The editor writes, so it lives in a dialog. */
  const [editingPackage, setEditingPackage] = useState<string | null>(null);
  /** The new package being named. Adding one writes too, so it is a dialog as well. */
  const [adding, setAdding] = useState<{ nameEn: string; nameAr: string; template: string } | null>(null);

  // The panel is remounted by the caller when a save returns, so a fresh config
  // replaces the draft. Until then the admin's edits are kept.
  const configVersion = config.version;
  const [seenVersion, setSeenVersion] = useState(configVersion);
  if (configVersion !== seenVersion) {
    setSeenVersion(configVersion);
    setDraft(config);
    setDirty(false);
  }

  const update = (next: Partial<EntitlementConfig>) => {
    setDraft((prev) => ({ ...prev, ...next }));
    setDirty(true);
  };

  const updatePackage = (id: string, patch: (pkg: PackageDefinition) => PackageDefinition) => {
    setDraft((prev) => ({
      ...prev,
      packages: prev.packages.map((pkg) => (pkg.id === id ? patch(pkg) : pkg)),
    }));
    setDirty(true);
  };

  /**
   * Add one package from the dialog: a name, and either the empty starter or a copy of a
   * package that already exists. The copy keeps the switches, never the id.
   */
  const createPackage = () => {
    if (!adding) return;
    const starter = blankPackage(draft.packages.length);
    const template = adding.template ? draft.packages.find((p) => p.id === adding.template) : null;
    const base: PackageDefinition = template
      ? (JSON.parse(JSON.stringify(template)) as PackageDefinition)
      : starter;
    const next: PackageDefinition = {
      ...base,
      id: starter.id,
      nameEn: adding.nameEn.trim() || starter.nameEn,
      nameAr: adding.nameAr.trim() || starter.nameAr,
    };
    update({
      packages: [...draft.packages, next],
      defaultPackageId: draft.defaultPackageId || next.id,
    });
    setAdding(null);
  };

  const removePackage = (id: string) => {
    setDraft((prev) => {
      const packages = prev.packages.filter((pkg) => pkg.id !== id);
      const assignments: EntitlementConfig['assignments'] = {};
      Object.keys(prev.assignments).forEach((key) => {
        if (prev.assignments[key].packageId !== id) assignments[key] = prev.assignments[key];
      });
      return {
        ...prev,
        packages,
        assignments,
        defaultPackageId:
          prev.defaultPackageId === id ? packages[0]?.id || '' : prev.defaultPackageId,
      };
    });
    setDirty(true);
  };

  const setAssignment = (username: string, packageId: string) => {
    setDraft((prev) => {
      const assignments = { ...prev.assignments };
      const key = username.toLowerCase();
      if (!packageId) delete assignments[key];
      else assignments[key] = { ...(assignments[key] || {}), packageId };
      return { ...prev, assignments };
    });
    setDirty(true);
  };

  /**
   * The subscription's dates. Stored as a timestamp: the start at the beginning of the
   * day and the end at the end of it, in UTC, so "ends on the 20th" covers the 20th and
   * the member is not cut off at midnight before their last day.
   */
  const setAssignmentDate = (username: string, field: 'startsAt' | 'expiresAt', value: string) => {
    setDraft((prev) => {
      const key = username.toLowerCase();
      const current = prev.assignments[key];
      if (!current) return prev;
      const next: any = { ...current };
      if (!value) delete next[field];
      else next[field] = field === 'startsAt' ? `${value}T00:00:00.000Z` : `${value}T23:59:59.999Z`;
      return { ...prev, assignments: { ...prev.assignments, [key]: next } };
    });
    setDirty(true);
  };

  const setOverride = (username: string, patch: MemberOverride) => {
    setDraft((prev) => {
      const key = username.toLowerCase();
      const current = prev.assignments[key];
      if (!current) return prev;
      const overrides: MemberOverride = { ...(current.overrides || {}), ...patch };
      Object.keys(patch).forEach((k) => {
        const value = (patch as any)[k];
        if (value === undefined) delete (overrides as any)[k];
      });
      return { ...prev, assignments: { ...prev.assignments, [key]: { ...current, overrides } } };
    });
    setDirty(true);
  };

  const filteredMembers = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const list = needle
      ? members.filter(
          (m) =>
            m.username.toLowerCase().includes(needle) ||
            (m.displayName || '').toLowerCase().includes(needle)
        )
      : members;
    return [...list].sort((a, b) => a.username.localeCompare(b.username));
  }, [members, search]);

  const assignedCount = Object.keys(draft.assignments).length;
  const globalSet = new Set(draft.globalDisabled);

  return (
    <div className="space-y-4" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      {!compact && (
        <div className="gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-4 sm:p-5 space-y-3">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300">
              <Crown className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white">
                {t(lang, 'Packages & member entitlements', 'الباقات وصلاحيات الأعضاء')}
              </h2>
              <p className="text-[11px] text-neutral-400 mt-1 leading-relaxed">
                {t(
                  lang,
                  'A package is one set of what a member can use: which progress charts, which colour themes, which Telegram commands and how often, the body map, and the exercise reference.',
                  'الباقة هي مجموعة واحدة بتحدد العضو يقدر يستخدم إيه: أنهي رسوم تقدم، أنهي ثيمات ألوان، أنهي أوامر تيليجرام وكام مرة، خريطة الجسم، ومرجع التمارين.'
                )}
              </p>
            </div>
          </div>
          <ol className="space-y-1.5 text-[11px] text-neutral-300 leading-relaxed">
            <li className="flex gap-2">
              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-[9px] font-bold text-amber-200">1</span>
              <span>
                {t(
                  lang,
                  'Packages decide what one member gets. The line under each package name says what it opens right now.',
                  'الباقات بتحدد العضو بياخد إيه. السطر اللي تحت اسم كل باقة بيقول هي بتفتح إيه دلوقتي.'
                )}
              </span>
            </li>
            <li className="flex gap-2">
              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-[9px] font-bold text-amber-200">2</span>
              <span>
                {t(
                  lang,
                  'Each member is on one package. A member with no package, or whose package has ended, gets the fallback package.',
                  'كل عضو على باقة واحدة. العضو اللي من غير باقة، أو باقة انتهت، بياخد الباقة الاحتياطية.'
                )}
              </span>
            </li>
            <li className="flex gap-2">
              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-red-500/20 text-[9px] font-bold text-red-200">3</span>
              <span>
                {t(
                  lang,
                  'The red switches at the bottom apply to everyone: they close something for the whole app, whatever a package says.',
                  'المفاتيح الحمرا تحت بتتطبق على الكل: بتقفل حاجة في التطبيق كله، مهما كانت الباقة بتقول.'
                )}
              </span>
            </li>
          </ol>
        </div>
      )}


      {/* Packages */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[12px] font-bold text-neutral-200">
            {t(lang, 'Packages', 'الباقات')}{' '}
            <span className="text-neutral-500 font-normal">({draft.packages.length})</span>
          </h3>
          <button
            type="button"
            data-testid="add-package"
            onClick={() => setAdding({ nameEn: '', nameAr: '', template: '' })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-neutral-200 hover:bg-white/10 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {t(lang, 'Add package', 'أضف باقة')}
          </button>
        </div>

        {draft.packages.length === 0 && (
          <p className="text-[11px] text-neutral-500 rounded-xl border border-dashed border-white/10 p-4 text-center">
            {t(
              lang,
              'No packages yet. Everyone is on full access until you add one and assign it.',
              'مفيش باقات لسه. الكل على الوصول الكامل لحد ما تضيف باقة وتعينها.'
            )}
          </p>
        )}

        {draft.packages.map((pkg, index) => {
          const tone = toneFor(index);
          return (
          <div
            key={pkg.id}
            data-testid={`package-${pkg.id}`}
            className={`rounded-2xl border p-4 space-y-3 ${tone.card}`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className={`h-7 w-1.5 shrink-0 rounded-full ${tone.bar}`} aria-hidden="true" />
              <span
                data-testid={`package-colour-${pkg.id}`}
                className={`inline-flex h-5 min-w-5 items-center justify-center rounded-md border px-1 text-[10px] font-bold ${tone.chip}`}
              >
                {index + 1}
              </span>
              <span className="flex-1 min-w-[120px] truncate text-[13px] font-bold text-white" dir="auto">
                {lang === 'ar' ? pkg.nameAr : pkg.nameEn}
              </span>
              <button
                type="button"
                data-testid={`fallback-${pkg.id}`}
                aria-pressed={draft.defaultPackageId === pkg.id}
                onClick={() => update({ defaultPackageId: pkg.id })}
                title={t(
                  lang,
                  'Members with no package, or whose package has ended, get this one.',
                  'الأعضاء اللي من غير باقة، أو باقة انتهت، بياخدوا الباقة دي.'
                )}
                className={`rounded-lg border px-2 py-1 text-[10px] font-semibold cursor-pointer ${
                  draft.defaultPackageId === pkg.id
                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                    : 'border-white/10 bg-white/5 text-neutral-400 hover:text-neutral-200'
                }`}
              >
                {draft.defaultPackageId === pkg.id
                  ? t(lang, 'Fallback package', 'الباقة الاحتياطية')
                  : t(lang, 'Make fallback', 'خليها الاحتياطية')}
              </button>
              <button
                type="button"
                onClick={() => setEditingPackage(pkg.id)}
                data-testid={`edit-package-${pkg.id}`}
                className="rounded-lg border border-white/15 px-2.5 py-1 text-[11px] font-bold text-neutral-200 hover:bg-white/5 cursor-pointer"
              >
                {t(lang, 'Edit', 'تعديل')}
              </button>
              <button
                type="button"
                onClick={() => removePackage(pkg.id)}
                className="p-1.5 rounded-lg text-neutral-500 hover:text-red-300 hover:bg-red-500/10 cursor-pointer"
                aria-label={t(lang, 'Delete package', 'احذف الباقة')}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>

            <p
              data-testid={`package-summary-${pkg.id}`}
              className="text-[10px] text-neutral-300 font-mono leading-relaxed"
            >
              {packageSummary(pkg, lang)}
            </p>

            {editingPackage === pkg.id && (
              <Dialog
                size="lg"
                title={t(lang, 'Edit package', 'تعديل الباقة')}
                subtitle={lang === 'ar' ? pkg.nameAr : pkg.nameEn}
                onClose={() => setEditingPackage(null)}
                footer={
                  <button
                    type="button"
                    onClick={() => setEditingPackage(null)}
                    className="rounded-xl border border-white/15 px-3 py-1.5 text-[11px] font-bold text-neutral-200 hover:bg-white/5 cursor-pointer"
                  >
                    {t(lang, 'Done', 'تم')}
                  </button>
                }
              >
            {/* The name is edited here, in the dialog, not in the card. A card you can
                type in looks like the editor, and the edit dialog looked like a second one. */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="space-y-1 block">
                <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wide block">
                  {t(lang, 'Name (English)', 'الاسم بالإنجليزي')}
                </span>
                <input
                  value={pkg.nameEn}
                  data-testid={`package-name-en-${pkg.id}`}
                  onChange={(e) => updatePackage(pkg.id, (p) => ({ ...p, nameEn: e.target.value }))}
                  className="w-full rounded-lg border border-white/10 bg-neutral-950/70 px-2.5 py-1.5 text-[12px] font-bold text-white outline-none focus:border-amber-500/50"
                  dir="ltr"
                />
              </label>
              <label className="space-y-1 block">
                <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wide block">
                  {t(lang, 'Name (Arabic)', 'الاسم بالعربي')}
                </span>
                <input
                  value={pkg.nameAr}
                  data-testid={`package-name-ar-${pkg.id}`}
                  onChange={(e) => updatePackage(pkg.id, (p) => ({ ...p, nameAr: e.target.value }))}
                  className="w-full rounded-lg border border-white/10 bg-neutral-950/70 px-2.5 py-1.5 text-[12px] font-bold text-white outline-none focus:border-amber-500/50"
                  dir="rtl"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="rounded-xl border border-white/10 bg-neutral-950/60 px-3 py-2 space-y-1.5">
                <p className="text-[12px] font-semibold text-neutral-100">
                  {t(lang, 'Progress charts', 'رسوم التقدم')}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {CHART_IDS.map((chart) => {
                    const on = pkg.charts.mode === 'all' || pkg.charts.allowed.includes(chart);
                    return (
                      <button
                        key={chart}
                        type="button"
                        data-testid={`chart-${pkg.id}-${chart}`}
                        onClick={() =>
                          updatePackage(pkg.id, (p) => {
                            const current = p.charts.mode === 'all' ? [...CHART_IDS] : [...p.charts.allowed];
                            const next = on ? current.filter((c) => c !== chart) : [...current, chart];
                            return { ...p, charts: { ...p.charts, mode: 'list', allowed: next } };
                          })
                        }
                        className={`rounded-lg border px-2 py-1 text-[11px] cursor-pointer ${
                          on
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                            : 'border-white/10 bg-neutral-900 text-neutral-500'
                        }`}
                      >
                        {CHART_LABELS[chart][lang]}
                      </button>
                    );
                  })}
                </div>
                <label className="flex items-center gap-1.5 text-[10px] text-neutral-400">
                  <span>{t(lang, 'Fixed count', 'عدد ثابت')}</span>
                  <input
                    type="number"
                    min={0}
                    max={CHART_IDS.length}
                    placeholder={t(lang, 'All', 'الكل')}
                    value={pkg.charts.max === null ? '' : pkg.charts.max}
                    onChange={(e) =>
                      updatePackage(pkg.id, (p) => ({
                        ...p,
                        charts: {
                          ...p.charts,
                          max: e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                        },
                      }))
                    }
                    className="w-16 rounded-lg border border-white/10 bg-neutral-900 px-1.5 py-1 text-[11px] text-white outline-none focus:border-amber-500/50"
                  />
                </label>
              </div>
              <Toggle
                testId={`bot-${pkg.id}`}
                on={pkg.bot.enabled}
                label={t(lang, 'Telegram bot data', 'بيانات بوت تليجرام')}
                hint={t(lang, 'Off = the bot sends this member nothing but /id and /help', 'مقفول = مش بيبعت للعضو غير /id و/help')}
                onChange={(next) =>
                  updatePackage(pkg.id, (p) => ({ ...p, bot: { ...p.bot, enabled: next } }))
                }
              />
            </div>

            <div className="space-y-1.5">
              <p className="text-[10px] font-bold text-neutral-400 uppercase tracking-wide">
                {t(lang, 'Bot commands', 'أوامر البوت')}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {GATED_BOT_COMMANDS.map((cmd) => {
                  const on = pkg.bot.commands.includes(cmd);
                  return (
                    <button
                      key={cmd}
                      type="button"
                      data-testid={`cmd-${pkg.id}-${cmd}`}
                      onClick={() =>
                        updatePackage(pkg.id, (p) => ({
                          ...p,
                          bot: {
                            ...p.bot,
                            commands: on
                              ? p.bot.commands.filter((c) => c !== cmd)
                              : [...p.bot.commands, cmd],
                          },
                        }))
                      }
                      dir="ltr"
                      className={`rounded-lg border px-2 py-1 text-[11px] font-mono cursor-pointer ${
                        on
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                          : 'border-white/10 bg-neutral-950/60 text-neutral-500'
                      }`}
                    >
                      <bdi dir="ltr">{COMMAND_LABELS[cmd][lang]}</bdi>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Toggle
                testId={`send-${pkg.id}`}
                on={pkg.bot.memberSend.enabled}
                label={t(lang, 'Messages from the app', 'رسائل من التطبيق')}
                hint={t(lang, 'Member sends their own message to their chat', 'العضو يبعت رسالة لحسابه')}
                onChange={(next) =>
                  updatePackage(pkg.id, (p) => ({ ...p, bot: { ...p.bot, memberSend: { ...p.bot.memberSend, enabled: next } } }))
                }
              />
              <label className="space-y-1 block">
                <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wide block">
                  {t(lang, 'App messages / day', 'رسائل التطبيق / يوم')}
                </span>
                <input
                  type="number"
                  min={0}
                  placeholder={t(lang, 'No cap', 'بلا سقف')}
                  value={pkg.bot.memberSend.perDay === null ? '' : pkg.bot.memberSend.perDay}
                  onChange={(e) =>
                    updatePackage(pkg.id, (p) => ({
                      ...p,
                      bot: {
                        ...p.bot,
                        memberSend: {
                          ...p.bot.memberSend,
                          perDay: e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                        },
                      },
                    }))
                  }
                  className="w-full rounded-lg border border-white/10 bg-neutral-950/70 px-2 py-1.5 text-[12px] text-white outline-none focus:border-amber-500/50"
                />
              </label>
            </div>

            <div className="space-y-1.5">
              <p className="text-[10px] font-bold text-neutral-400 uppercase tracking-wide">
                {t(lang, 'Bot notifications (account & security are always sent)', 'إشعارات البوت (الحساب والأمان دايمًا بيتبعتوا)')}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Toggle
                  testId={`water-${pkg.id}`}
                  on={pkg.bot.notifications.water}
                  label={t(lang, 'Water reminders', 'تذكير المية')}
                  onChange={(next) =>
                    updatePackage(pkg.id, (p) => ({ ...p, bot: { ...p.bot, notifications: { ...p.bot.notifications, water: next } } }))
                  }
                />
                <Toggle
                  testId={`workout-${pkg.id}`}
                  on={pkg.bot.notifications.workout}
                  label={t(lang, 'Workout reminders', 'تذكير التمرين')}
                  onChange={(next) =>
                    updatePackage(pkg.id, (p) => ({ ...p, bot: { ...p.bot, notifications: { ...p.bot.notifications, workout: next } } }))
                  }
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="space-y-1">
                <p className="text-[10px] font-bold text-neutral-400 uppercase tracking-wide">
                  {t(lang, 'Themes', 'الثيمات')}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_THEMES.map((theme) => {
                    const on =
                      pkg.themes.mode === 'all' || pkg.themes.allowed.includes(theme);
                    return (
                      <button
                        key={theme}
                        type="button"
                        onClick={() =>
                          updatePackage(pkg.id, (p) => {
                            const current =
                              p.themes.mode === 'all' ? [...ALL_THEMES] : [...p.themes.allowed];
                            const next = on
                              ? current.filter((x) => x !== theme)
                              : [...current, theme];
                            return { ...p, themes: { ...p.themes, mode: 'list', allowed: next } };
                          })
                        }
                        className={`rounded-lg border px-2 py-1 text-[11px] cursor-pointer ${
                          on
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                            : 'border-white/10 bg-neutral-950/60 text-neutral-500'
                        }`}
                      >
                        {THEME_LABELS[theme][lang]}
                      </button>
                    );
                  })}
                </div>
                <label className="flex items-center gap-1.5 text-[10px] text-neutral-400">
                  <span>{t(lang, 'Fixed count', 'عدد ثابت')}</span>
                  <input
                    type="number"
                    min={0}
                    max={ALL_THEMES.length}
                    placeholder={t(lang, 'All', 'الكل')}
                    value={pkg.themes.max === null ? '' : pkg.themes.max}
                    onChange={(e) =>
                      updatePackage(pkg.id, (p) => ({
                        ...p,
                        themes: {
                          ...p.themes,
                          max: e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                        },
                      }))
                    }
                    className="w-16 rounded-lg border border-white/10 bg-neutral-900 px-1.5 py-1 text-[11px] text-white outline-none focus:border-amber-500/50"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1 block">
                  <span
                    {...labelDir(lang)}
                    className="text-[10px] font-bold text-neutral-400 uppercase tracking-wide block"
                  >
                    {t(lang, 'Default / day', 'الافتراضي / يوم')}
                  </span>
                  <input
                    type="number"
                    min={0}
                    placeholder={t(lang, 'No cap', 'بلا سقف')}
                    value={pkg.bot.dailyMessages === null ? '' : pkg.bot.dailyMessages}
                    onChange={(e) =>
                      updatePackage(pkg.id, (p) => ({
                        ...p,
                        bot: {
                          ...p.bot,
                          dailyMessages:
                            e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                        },
                      }))
                    }
                    className="w-full rounded-lg border border-white/10 bg-neutral-950/70 px-2 py-1.5 text-[12px] text-white outline-none focus:border-amber-500/50"
                  />
                </label>
                {/* Optional cap on the sum across every command. Empty is the usual
                    case: nothing caps the sum, and each command keeps its own number. */}
                <label className="space-y-1 block">
                  <span
                    {...labelDir(lang)}
                    className="text-[10px] font-bold text-neutral-400 uppercase tracking-wide block"
                  >
                    {t(lang, 'Overall cap / day', 'سقف كلي / يوم')}
                  </span>
                  <input
                    type="number"
                    min={0}
                    data-testid={`bot-ceiling-${pkg.id}`}
                    placeholder={t(lang, 'No cap', 'بلا سقف')}
                    value={pkg.bot.totalCeiling === null ? '' : pkg.bot.totalCeiling}
                    onChange={(e) =>
                      updatePackage(pkg.id, (p) => ({
                        ...p,
                        bot: {
                          ...p.bot,
                          totalCeiling: e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                        },
                      }))
                    }
                    className="w-full rounded-lg border border-white/10 bg-neutral-950/70 px-2 py-1.5 text-[12px] text-white outline-none focus:border-amber-500/50"
                  />
                </label>
                {/* A command's own number. Set, it replaces the default for that command
                    and may sit above it; empty uses the default. */}
                {COMMAND_LIMIT_FIELDS.map((field) => (
                  <label key={field.command} className="space-y-1 block">
                    <span
                      {...labelDir(lang)}
                      className="text-[10px] font-bold text-neutral-400 uppercase tracking-wide block"
                    >
                      {t(lang, field.en, field.ar)}
                    </span>
                    <input
                      type="number"
                      min={0}
                      data-testid={`bot-cap-${field.command}-${pkg.id}`}
                      placeholder={t(lang, 'As the default', 'زي الافتراضي')}
                      value={
                        typeof pkg.bot.perCommand?.[field.command] === 'number'
                          ? (pkg.bot.perCommand[field.command] as number)
                          : ''
                      }
                      onChange={(e) =>
                        updatePackage(pkg.id, (p) => ({
                          ...p,
                          bot: {
                            ...p.bot,
                            perCommand: {
                              ...p.bot.perCommand,
                              [field.command]:
                                e.target.value === ''
                                  ? null
                                  : Math.max(0, Number(e.target.value)),
                            },
                          },
                        }))
                      }
                      className="w-full rounded-lg border border-white/10 bg-neutral-950/70 px-2 py-1.5 text-[12px] text-white outline-none focus:border-amber-500/50"
                    />
                  </label>
                ))}
                <label className="space-y-1 block">
                  <span
                    {...labelDir(lang)}
                    className="text-[10px] font-bold text-neutral-400 uppercase tracking-wide block"
                  >
                    {t(lang, 'Bot detail', 'تفاصيل البوت')}
                  </span>
                  <select
                    value={pkg.bot.dataScope}
                    onChange={(e) =>
                      updatePackage(pkg.id, (p) => ({
                        ...p,
                        bot: { ...p.bot, dataScope: e.target.value as 'full' | 'summary' },
                      }))
                    }
                    className="w-full rounded-lg border border-white/10 bg-neutral-950/70 px-2 py-1.5 text-[12px] text-white outline-none focus:border-amber-500/50"
                  >
                    <option value="full">{t(lang, 'Full detail', 'تفاصيل كاملة')}</option>
                    <option value="summary">{t(lang, 'Counts only', 'أرقام بس')}</option>
                  </select>
                </label>
                {/* Logging from the chat has its own budget: a session of ten sets must
                    not spend the handful of answers the package allows. */}
                <label className="space-y-1 block">
                  <span
                    {...labelDir(lang)}
                    className="text-[10px] font-bold text-neutral-400 uppercase tracking-wide block"
                  >
                    {t(lang, 'Chat logging / day', 'تسجيل الشات / يوم')}
                  </span>
                  <input
                    type="number"
                    min={0}
                    data-testid={`bot-log-writes-${pkg.id}`}
                    placeholder="60"
                    value={pkg.bot.logWritesPerDay === null ? '' : pkg.bot.logWritesPerDay}
                    onChange={(e) =>
                      updatePackage(pkg.id, (p) => ({
                        ...p,
                        bot: {
                          ...p.bot,
                          logWritesPerDay:
                            e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                        },
                      }))
                    }
                    className="w-full rounded-lg border border-white/10 bg-neutral-950/70 px-2 py-1.5 text-[12px] text-white outline-none focus:border-amber-500/50"
                  />
                </label>

                {/* The chat half of the bot: free text, buttons, logging from the chat.
                    Off, the bot answers its commands only, exactly as it does today. */}
                <div className="sm:col-span-2">
                  <Toggle
                    testId={`bot-chat-surface-${pkg.id}`}
                    on={pkg.bot.chatSurface}
                    label={t(lang, 'Chat surface', 'سطح الشات')}
                    hint={t(
                      lang,
                      'Free text and buttons in the chat. Off, the bot answers its commands only.',
                      'كلام حر وأزرار في الشات. مقفول، البوت بيرد على أوامره بس.'
                    )}
                    onChange={(next) =>
                      updatePackage(pkg.id, (p) => ({ ...p, bot: { ...p.bot, chatSurface: next } }))
                    }
                  />
                </div>
              </div>
            </div>

            {/* Anatomy and the exercise reference: separate switches, separate caps.
                Same control as charts and themes: empty = unlimited, 0 = none, n = fixed. */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="rounded-xl border border-white/10 bg-neutral-950/60 px-3 py-2 space-y-1.5">
                <Toggle
                  testId={`anatomy-${pkg.id}`}
                  on={pkg.anatomy.enabled}
                  label={t(lang, 'Body map', 'خريطة الجسم')}
                  hint={t(lang, 'Independent of charts. Regions is a fixed count.', 'مستقلة عن الرسوم. عدد المناطق سقف ثابت.')}
                  onChange={(next) => updatePackage(pkg.id, (p) => ({ ...p, anatomy: { ...p.anatomy, enabled: next } }))}
                />
                <CapInput
                  lang={lang}
                  testId={`anatomy-regions-${pkg.id}`}
                  label={t(lang, 'Regions', 'المناطق')}
                  value={pkg.anatomy.maxRegions}
                  onChange={(next) => updatePackage(pkg.id, (p) => ({ ...p, anatomy: { ...p.anatomy, maxRegions: next } }))}
                />
              </div>
              <div className="rounded-xl border border-white/10 bg-neutral-950/60 px-3 py-2 space-y-1.5">
                <Toggle
                  testId={`reference-${pkg.id}`}
                  on={pkg.reference.enabled}
                  label={t(lang, 'Exercise reference', 'مرجع التمارين')}
                  hint={t(lang, 'Independent of the map. Caps are fixed counts, never a meter.', 'مستقل عن الخريطة. السقوف أعداد ثابتة، مش عدّاد.')}
                  onChange={(next) => updatePackage(pkg.id, (p) => ({ ...p, reference: { ...p.reference, enabled: next } }))}
                />
                <div className="grid grid-cols-3 gap-1.5">
                  <CapInput
                  lang={lang}
                    testId={`reference-regions-${pkg.id}`}
                    label={t(lang, 'Regions', 'المناطق')}
                    value={pkg.reference.maxRegions}
                    onChange={(next) => updatePackage(pkg.id, (p) => ({ ...p, reference: { ...p.reference, maxRegions: next } }))}
                  />
                  <CapInput
                  lang={lang}
                    testId={`reference-exercises-${pkg.id}`}
                    label={t(lang, 'Per muscle', 'لكل عضلة')}
                    value={pkg.reference.maxExercisesPerMuscle}
                    onChange={(next) => updatePackage(pkg.id, (p) => ({ ...p, reference: { ...p.reference, maxExercisesPerMuscle: next } }))}
                  />
                  <CapInput
                  lang={lang}
                    testId={`reference-videos-${pkg.id}`}
                    label={t(lang, 'Videos', 'فيديوهات')}
                    value={pkg.reference.maxVideosPerExercise}
                    onChange={(next) => updatePackage(pkg.id, (p) => ({ ...p, reference: { ...p.reference, maxVideosPerExercise: next } }))}
                  />
                </div>
              </div>
            </div>
              </Dialog>
            )}
          </div>
          );
        })}
      </div>

      {/* Adding a package is a dialog like editing one: it writes, so it is a decision with
          a beginning and an end instead of a card that appears mid-list. */}
      {adding && (
        <Dialog
          title={t(lang, 'Add package', 'أضف باقة')}
          subtitle={t(
            lang,
            'It starts empty. Its switches are in the Edit dialog on the card.',
            'بتبدأ فاضية. مفاتيحها في نافذة التعديل على الكارت.'
          )}
          onClose={() => setAdding(null)}
          footer={
            <>
              <button
                type="button"
                onClick={() => setAdding(null)}
                className="rounded-xl border border-white/15 px-3 py-1.5 text-[11px] font-bold text-neutral-200 hover:bg-white/5 cursor-pointer"
              >
                {t(lang, 'Cancel', 'إلغاء')}
              </button>
              <button
                type="button"
                data-testid="add-package-confirm"
                disabled={!adding.nameEn.trim() && !adding.nameAr.trim()}
                onClick={createPackage}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-black hover:bg-amber-400 disabled:opacity-40 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {t(lang, 'Add it', 'ضيفها')}
              </button>
            </>
          }
        >
          <label className="space-y-1 block">
            <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wide block">
              {t(lang, 'Name (English)', 'الاسم بالإنجليزي')}
            </span>
            <input
              value={adding.nameEn}
              data-testid="add-package-name-en"
              onChange={(e) => setAdding({ ...adding, nameEn: e.target.value })}
              placeholder="Package 3"
              className="w-full rounded-lg border border-white/10 bg-neutral-950/70 px-2.5 py-1.5 text-[12px] text-white outline-none focus:border-amber-500/50"
              dir="ltr"
            />
          </label>
          <label className="space-y-1 block">
            <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wide block">
              {t(lang, 'Name (Arabic)', 'الاسم بالعربي')}
            </span>
            <input
              value={adding.nameAr}
              data-testid="add-package-name-ar"
              onChange={(e) => setAdding({ ...adding, nameAr: e.target.value })}
              placeholder="باقة 3"
              className="w-full rounded-lg border border-white/10 bg-neutral-950/70 px-2.5 py-1.5 text-[12px] text-white outline-none focus:border-amber-500/50"
              dir="rtl"
            />
          </label>
          <label className="space-y-1 block">
            <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wide block">
              {t(lang, 'Start from', 'ابدأ من' )}
            </span>
            <select
              value={adding.template}
              data-testid="add-package-template"
              onChange={(e) => setAdding({ ...adding, template: e.target.value })}
              className="w-full rounded-lg border border-white/10 bg-neutral-950/70 px-2 py-1.5 text-[12px] text-white outline-none focus:border-amber-500/50"
            >
              <option value="">{t(lang, 'Empty package', 'باقة فاضية')}</option>
              {draft.packages.map((pkg) => (
                <option key={pkg.id} value={pkg.id}>
                  {t(lang, 'A copy of', 'نسخة من')} {lang === 'ar' ? pkg.nameAr : pkg.nameEn}
                </option>
              ))}
            </select>
          </label>
        </Dialog>
      )}

      {/* Members */}
      <div className="gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-neutral-400" />
              <h3 className="text-[12px] font-bold text-neutral-200">
                {t(lang, 'Who is on what', 'مين على إيه')}{' '}
                <span className="text-neutral-500 font-normal">
                  ({assignedCount} {t(lang, 'assigned', 'معينين')})
                </span>
              </h3>
            </div>
            <p className="text-[10px] text-neutral-500 mt-0.5">
              {t(
                lang,
                'Each member is on one package. Leaving it empty means the fallback package.',
                'كل عضو على باقة واحدة. لو سيبتها فاضية يعني الباقة الاحتياطية.'
              )}
            </p>
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-neutral-500 absolute start-2 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t(lang, 'Search members', 'ابحث عن عضو')}
              className="rounded-lg border border-white/10 bg-neutral-950/70 ps-7 pe-2 py-1.5 text-[11px] text-white outline-none focus:border-amber-500/50 w-40"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          {filteredMembers.slice(0, 60).map((member) => {
            const key = member.username.toLowerCase();
            const assignment = draft.assignments[key];
            const open = openMember === key;
            const overrides = assignment?.overrides || {};
            // The row carries the colour of the package the member is on, so the list reads
            // as the same colours as the cards above it.
            const assignedIndex = draft.packages.findIndex((p) => p.id === assignment?.packageId);
            const tone = assignedIndex >= 0 ? toneFor(assignedIndex) : null;
            return (
              <div
                key={key}
                data-testid={`member-${key}`}
                className={`rounded-xl border bg-neutral-950/60 ${tone ? tone.card : 'border-white/10'}`}
              >
                <div className="px-3 py-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-neutral-100 truncate min-w-0">
                      {member.displayName || member.username}
                      <span className="text-neutral-500 font-normal"> · {member.username}</span>
                    </span>
                    <button
                      type="button"
                      disabled={!assignment}
                      onClick={() => setOpenMember(open ? null : key)}
                      className={`shrink-0 rounded-lg border px-2 py-1 text-[10px] font-semibold cursor-pointer disabled:opacity-40 ${
                        overrideFieldKeys(overrides).length > 0
                          ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                          : 'border-white/10 bg-white/5 text-neutral-300'
                      }`}
                    >
                      {t(lang, 'Exceptions', 'استثناءات')}
                      {overrideFieldKeys(overrides).length > 0 ? ` (${overrideFieldKeys(overrides).length})` : ''}
                    </button>
                  </div>
                  <select
                    value={assignment?.packageId || ''}
                    onChange={(e) => setAssignment(key, e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1.5 text-[11px] text-white outline-none focus:border-amber-500/50"
                    aria-label={t(lang, 'Package', 'الباقة')}
                  >
                    <option value="">
                      {t(lang, 'No package (uses fallback)', 'من غير باقة (بتاخد الاحتياطية)')}
                    </option>
                    {draft.packages.map((pkg) => (
                      <option key={pkg.id} value={pkg.id}>
                        {lang === 'ar' ? pkg.nameAr : pkg.nameEn}
                      </option>
                    ))}
                  </select>
                  {assignment ? (
                    <div className="flex items-center gap-2">
                      <label className="flex-1 text-[10px] text-neutral-400">
                        <span className="block mb-0.5">
                          {t(lang, 'Starts', 'بتبدأ')}
                          <span className="text-neutral-600"> · {t(lang, 'from the calendar', 'من التقويم')}</span>
                        </span>
                        <input
                          type="date"
                          lang={lang}
                          data-testid={`member-${key}-starts`}
                          value={String(assignment.startsAt || '').slice(0, 10)}
                          onChange={(e) => setAssignmentDate(key, 'startsAt', e.target.value)}
                          className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white outline-none focus:border-amber-500/50"
                        />
                        {assignment.startsAt ? (
                          <span className="mt-0.5 block text-[10px] text-neutral-300" data-testid={`member-${key}-starts-text`}>
                            {readableDate(assignment.startsAt, lang)}
                          </span>
                        ) : null}
                      </label>
                      <label className="flex-1 text-[10px] text-neutral-400">
                        <span className="block mb-0.5">
                          {t(lang, 'Ends', 'بتنتهي')}
                          <span className="text-neutral-600"> · {t(lang, 'from the calendar', 'من التقويم')}</span>
                        </span>
                        <input
                          type="date"
                          lang={lang}
                          data-testid={`member-${key}-expires`}
                          value={String(assignment.expiresAt || '').slice(0, 10)}
                          onChange={(e) => setAssignmentDate(key, 'expiresAt', e.target.value)}
                          className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white outline-none focus:border-amber-500/50"
                        />
                        {assignment.expiresAt ? (
                          <span className="mt-0.5 block text-[10px] text-neutral-300" data-testid={`member-${key}-expires-text`}>
                            {readableDate(assignment.expiresAt, lang)}
                          </span>
                        ) : null}
                      </label>
                    </div>
                  ) : null}
                </div>

                {open && assignment && (
                  <div className="border-t border-white/10 px-3 py-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {/* The exception's own end date: the package is not touched, and the
                        member keeps it after the exception stops. */}
                    <div className="sm:col-span-2 flex items-end gap-2">
                      <label className="flex-1 text-[10px] text-neutral-400">
                        <span className="block mb-0.5">
                          {t(lang, 'Exception ends (optional)', 'الاستثناء ينتهي (اختياري)')}
                          <span className="text-neutral-600"> · {t(lang, 'from the calendar', 'من التقويم')}</span>
                        </span>
                        <input
                          type="date"
                          lang={lang}
                          data-testid={`member-${key}-exception-expires`}
                          value={String(overrides.expiresAt || '').slice(0, 10)}
                          onChange={(e) =>
                            setOverride(key, {
                              expiresAt: e.target.value ? `${e.target.value}T23:59:59.999Z` : undefined,
                            })
                          }
                          className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white outline-none focus:border-amber-500/50"
                        />
                      </label>
                      {overrides.expiresAt ? (
                        <button
                          type="button"
                          data-testid={`member-${key}-exception-expires-clear`}
                          onClick={() => setOverride(key, { expiresAt: undefined })}
                          className="rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[10px] text-neutral-300 cursor-pointer hover:text-white"
                        >
                          {t(lang, 'Clear', 'مسح')}
                        </button>
                      ) : null}
                    </div>
                    <div className="text-[10px] text-neutral-400 space-y-1">
                      <span className="block">{t(lang, 'Charts', 'الرسوم')}</span>
                      <div className="flex flex-wrap gap-1.5">
                        {CHART_IDS.map((chart) => {
                          const list = Array.isArray(overrides.charts)
                            ? overrides.charts
                            : draft.packages.find((x) => x.id === assignment.packageId)?.charts.allowed || [];
                          const on = list.includes(chart);
                          return (
                            <button
                              key={chart}
                              type="button"
                              onClick={() =>
                                setOverride(key, {
                                  charts: on ? list.filter((c) => c !== chart) : [...list, chart],
                                })
                              }
                              className={`rounded-lg border px-2 py-1 text-[10px] cursor-pointer ${
                                on
                                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                                  : 'border-white/10 bg-neutral-900 text-neutral-500'
                              }`}
                            >
                              {CHART_LABELS[chart][lang]}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <label className="text-[10px] text-neutral-400 space-y-1 block">
                      <span className="block">{t(lang, 'Bot detail', 'تفاصيل البوت')}</span>
                      <select
                        value={overrides.botDataScope || 'inherit'}
                        onChange={(e) =>
                          setOverride(key, {
                            botDataScope:
                              e.target.value === 'inherit'
                                ? undefined
                                : (e.target.value as 'full' | 'summary'),
                          })
                        }
                        className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white"
                      >
                        <option value="inherit">{t(lang, 'Follow package', 'زي الباقة')}</option>
                        <option value="full">{t(lang, 'Full detail', 'تفاصيل كاملة')}</option>
                        <option value="summary">{t(lang, 'Counts only', 'أرقام بس')}</option>
                      </select>
                    </label>
                    <label className="text-[10px] text-neutral-400 space-y-1 block">
                      <span className="block">{t(lang, 'Bot commands', 'أوامر البوت')}</span>
                      <select
                        value={Array.isArray(overrides.botCommands) ? 'custom' : 'inherit'}
                        onChange={(e) =>
                          setOverride(key, {
                            botCommands: e.target.value === 'inherit' ? undefined : [],
                          })
                        }
                        className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white"
                      >
                        <option value="inherit">{t(lang, 'Follow package', 'زي الباقة')}</option>
                        <option value="custom">{t(lang, 'Custom list', 'قائمة مخصصة')}</option>
                      </select>
                    </label>
                    {Array.isArray(overrides.botCommands) && (
                      <div className="flex flex-wrap gap-1.5 items-center">
                        {GATED_BOT_COMMANDS.map((cmd) => {
                          const on = (overrides.botCommands || []).includes(cmd);
                          return (
                            <button
                              key={cmd}
                              type="button"
                              onClick={() =>
                                setOverride(key, {
                                  botCommands: on
                                    ? (overrides.botCommands || []).filter((c) => c !== cmd)
                                    : [...(overrides.botCommands || []), cmd],
                                })
                              }
                              dir="ltr"
                              className={`rounded-lg border px-2 py-1 text-[10px] font-mono cursor-pointer ${
                                on
                                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                                  : 'border-white/10 bg-neutral-900 text-neutral-500'
                              }`}
                            >
                              <bdi dir="ltr">{COMMAND_LABELS[cmd][lang]}</bdi>
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <label className="text-[10px] text-neutral-400 space-y-1 block">
                      <span className="block">{t(lang, 'Body map', 'خريطة الجسم')}</span>
                      <select
                        value={
                          typeof overrides.anatomyEnabled === 'boolean'
                            ? overrides.anatomyEnabled
                              ? 'on'
                              : 'off'
                            : 'inherit'
                        }
                        onChange={(e) =>
                          setOverride(key, {
                            anatomyEnabled:
                              e.target.value === 'inherit' ? undefined : e.target.value === 'on',
                          })
                        }
                        className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white"
                      >
                        <option value="inherit">{t(lang, 'Follow package', 'زي الباقة')}</option>
                        <option value="on">{t(lang, 'On', 'مفتوح')}</option>
                        <option value="off">{t(lang, 'Off', 'مقفول')}</option>
                      </select>
                      <CapInput
                  lang={lang}
                        label={t(lang, 'Regions', 'المناطق')}
                        value={typeof overrides.anatomyMaxRegions === 'undefined' ? null : overrides.anatomyMaxRegions}
                        placeholder={t(lang, 'Follow package', 'زي الباقة')}
                        onChange={(next) => setOverride(key, { anatomyMaxRegions: next === null ? undefined : next })}
                      />
                    </label>
                    <label className="text-[10px] text-neutral-400 space-y-1 block">
                      <span className="block">{t(lang, 'Exercise reference', 'مرجع التمارين')}</span>
                      <select
                        value={
                          typeof overrides.referenceEnabled === 'boolean'
                            ? overrides.referenceEnabled
                              ? 'on'
                              : 'off'
                            : 'inherit'
                        }
                        onChange={(e) =>
                          setOverride(key, {
                            referenceEnabled:
                              e.target.value === 'inherit' ? undefined : e.target.value === 'on',
                          })
                        }
                        className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white"
                      >
                        <option value="inherit">{t(lang, 'Follow package', 'زي الباقة')}</option>
                        <option value="on">{t(lang, 'On', 'مفتوح')}</option>
                        <option value="off">{t(lang, 'Off', 'مقفول')}</option>
                      </select>
                      <span className="grid grid-cols-3 gap-1.5">
                        <CapInput
                  lang={lang}
                          label={t(lang, 'Regions', 'المناطق')}
                          value={typeof overrides.referenceMaxRegions === 'undefined' ? null : overrides.referenceMaxRegions}
                          placeholder={t(lang, 'Follow package', 'زي الباقة')}
                          onChange={(next) => setOverride(key, { referenceMaxRegions: next === null ? undefined : next })}
                        />
                        <CapInput
                  lang={lang}
                          label={t(lang, 'Per muscle', 'لكل عضلة')}
                          value={typeof overrides.referenceMaxExercises === 'undefined' ? null : overrides.referenceMaxExercises}
                          placeholder={t(lang, 'Follow package', 'زي الباقة')}
                          onChange={(next) => setOverride(key, { referenceMaxExercises: next === null ? undefined : next })}
                        />
                        <CapInput
                  lang={lang}
                          label={t(lang, 'Videos', 'فيديوهات')}
                          value={typeof overrides.referenceMaxVideos === 'undefined' ? null : overrides.referenceMaxVideos}
                          placeholder={t(lang, 'Follow package', 'زي الباقة')}
                          onChange={(next) => setOverride(key, { referenceMaxVideos: next === null ? undefined : next })}
                        />
                      </span>
                    </label>
                    <label className="text-[10px] text-neutral-400 space-y-1 block">
                      <span className="block">{t(lang, 'App messages', 'رسائل التطبيق')}</span>
                      <select
                        value={
                          typeof overrides.botMemberSendEnabled === 'boolean'
                            ? overrides.botMemberSendEnabled
                              ? 'on'
                              : 'off'
                            : 'inherit'
                        }
                        onChange={(e) =>
                          setOverride(key, {
                            botMemberSendEnabled:
                              e.target.value === 'inherit' ? undefined : e.target.value === 'on',
                          })
                        }
                        className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white"
                      >
                        <option value="inherit">{t(lang, 'Follow package', 'زي الباقة')}</option>
                        <option value="on">{t(lang, 'On', 'مفتوح')}</option>
                        <option value="off">{t(lang, 'Off', 'مقفول')}</option>
                      </select>
                    </label>
                    <label className="text-[10px] text-neutral-400 space-y-1 block">
                      <span className="block" {...labelDir(lang)}>
                        {t(lang, 'Default / day', 'الافتراضي / يوم')}
                      </span>
                      <input
                        type="number"
                        min={0}
                        placeholder={t(lang, 'Follow package', 'زي الباقة')}
                        value={
                          typeof overrides.botDailyMessages === 'number'
                            ? overrides.botDailyMessages
                            : ''
                        }
                        onChange={(e) =>
                          setOverride(key, {
                            botDailyMessages:
                              e.target.value === ''
                                ? undefined
                                : Math.max(0, Number(e.target.value)),
                          })
                        }
                        className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white"
                      />
                    </label>
                    <label className="text-[10px] text-neutral-400 space-y-1 block">
                      <span className="block" {...labelDir(lang)}>
                        {t(lang, 'Overall cap / day', 'سقف كلي / يوم')}
                      </span>
                      <input
                        type="number"
                        min={0}
                        data-testid={`member-ceiling-${key}`}
                        placeholder={t(lang, 'Follow package', 'زي الباقة')}
                        value={
                          typeof overrides.botTotalCeiling === 'number' ? overrides.botTotalCeiling : ''
                        }
                        onChange={(e) =>
                          setOverride(key, {
                            botTotalCeiling:
                              e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)),
                          })
                        }
                        className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white"
                      />
                    </label>
                    {COMMAND_LIMIT_FIELDS.map((field) => (
                      <label key={field.command} className="text-[10px] text-neutral-400 space-y-1 block">
                        <span className="block" {...labelDir(lang)}>
                          {t(lang, field.en, field.ar)}
                        </span>
                        <input
                          type="number"
                          min={0}
                          data-testid={`member-cap-${field.command}-${key}`}
                          placeholder={t(lang, 'Follow package', 'زي الباقة')}
                          value={
                            typeof overrides.botPerCommand?.[field.command] === 'number'
                              ? (overrides.botPerCommand[field.command] as number)
                              : ''
                          }
                          onChange={(e) =>
                            setOverride(key, {
                              botPerCommand: {
                                ...(overrides.botPerCommand || {}),
                                [field.command]:
                                  e.target.value === ''
                                    ? undefined
                                    : Math.max(0, Number(e.target.value)),
                              },
                            })
                          }
                          className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white"
                        />
                      </label>
                    ))}
                    {/* The chat's logging budget is its own number: it does not count
                        against the reply limits, so it sits on its own row. */}
                    <div className="w-full pt-1 mt-1 border-t border-white/10">
                      <label className="text-[10px] text-neutral-400 space-y-1 block max-w-[180px]">
                        <span className="block" {...labelDir(lang)}>
                          {t(lang, 'Chat logging / day', 'تسجيل الشات / يوم')}
                        </span>
                        <input
                          type="number"
                          min={0}
                          data-testid={`member-log-writes-${key}`}
                          placeholder={t(lang, 'Follow package', 'زي الباقة')}
                          value={
                            typeof overrides.botLogWritesPerDay === 'number'
                              ? overrides.botLogWritesPerDay
                              : ''
                          }
                          onChange={(e) =>
                            setOverride(key, {
                              botLogWritesPerDay:
                                e.target.value === ''
                                  ? undefined
                                  : Math.max(0, Number(e.target.value)),
                            })
                          }
                          className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white"
                        />
                      </label>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {filteredMembers.length === 0 && (
            <p className="text-[11px] text-neutral-500 text-center py-3">
              {t(
                lang,
                'No member matches that search. Try part of the name, or clear the box.',
                'مفيش عضو بالاسم ده. جرّب جزء من الاسم أو سيب الخانة فاضية.'
              )}
            </p>
          )}
        </div>
      </div>

      {/* Everyone: the global switches sit last, after packages and members, because they
          override both. Red on purpose: this is the only block that can close something
          for the whole app. */}
      <div className="gym-card rounded-2xl border border-red-500/25 bg-red-500/5 p-4 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <ShieldOff className="w-4 h-4 text-red-300" />
          <h3 className="text-[12px] font-bold text-red-200">
            {t(lang, 'Applies to everyone', 'بيتطبق على الكل')}
          </h3>
          <span className="rounded-full border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-red-300">
            {t(lang, 'Everyone', 'الكل')}
          </span>
        </div>
        <p className="text-[10px] text-neutral-400 leading-relaxed">
          {t(
            lang,
            'A switch turned on here is closed for every member, whatever their package or their own exceptions say. Packages can narrow what one member gets; only this can close something for the whole app.',
            'أي مفتاح يتفتح هنا بيبقى مقفول على كل الأعضاء، مهما كانت الباقة أو الاستثناءات بتاعتهم. الباقات تقدر تضيّق على عضو واحد؛ ده بس اللي يقفل حاجة في التطبيق كله.'
          )}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {(Object.keys(FEATURE_LABELS) as EntitlementFeature[]).map((feature) => (
            <Toggle
              key={feature}
              testId={`global-${feature}`}
              on={globalSet.has(feature)}
              label={t(lang, FEATURE_LABELS[feature].en, FEATURE_LABELS[feature].ar)}
              hint={t(lang, FEATURE_HINTS[feature].en, FEATURE_HINTS[feature].ar)}
              onChange={(next) => {
                const list = new Set(draft.globalDisabled);
                if (next) list.add(feature);
                else list.delete(feature);
                update({ globalDisabled: [...list] });
              }}
            />
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="save-entitlements"
          disabled={!dirty || saving}
          onClick={() => onSave({ ...draft, version: (draft.version || 0) + 1 })}
          className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-[12px] font-bold text-black hover:bg-amber-400 disabled:opacity-40 cursor-pointer"
        >
          <Check className="w-4 h-4" />
          {saving
            ? t(lang, 'Saving…', 'بيتحفظ…')
            : t(lang, 'Save packages', 'احفظ الباقات')}
        </button>
        <button
          type="button"
          disabled={!dirty || saving}
          onClick={() => {
            setDraft(config);
            setDirty(false);
          }}
          className="rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-[12px] font-semibold text-neutral-200 disabled:opacity-40 cursor-pointer"
        >
          {t(lang, 'Discard changes', 'الغي التعديلات')}
        </button>
        <span className="text-[10px] text-neutral-500">
          {dirty ? t(lang, 'Unsaved changes', 'تعديلات مش متحفظة') : t(lang, 'Saved', 'متحفظ')}
        </span>
      </div>

      {status && (
        <div
          data-testid="entitlements-status"
          className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-[11px] ${
            status.kind === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-red-500/30 bg-red-500/10 text-red-200'
          }`}
        >
          <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <span>{status.text}</span>
        </div>
      )}
    </div>
  );
};

export default EntitlementPackagesPanel;
export { emptyEntitlementConfig };
