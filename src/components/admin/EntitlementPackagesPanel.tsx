/**
 * Admin panel: packages.
 *
 * The screen answers one question a person can hold in their head: "what does a
 * package give, and who is on it?" The explainer at the top states the precedence
 * order instead of describing it in prose, every package card lists the five surfaces
 * it opens as plain rows, and the editor shows the member's own view of the package
 * while it is being edited.
 *
 * Two rules keep the screen honest:
 *   - every value it shows comes from `resolveEntitlements`, the same resolver the
 *     member's screens and the bot use, so the card cannot claim something the app
 *     does not do;
 *   - the component is props-driven and does no data access of its own. The server
 *     owns validation, and an error from the API is shown instead of swallowed.
 */
import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Crown,
  Info,
  Plus,
  Search,
  ShieldOff,
  Trash2,
  Users,
} from 'lucide-react';
import { Dialog } from './Dialog';
import { toneFor } from './packageTones';
import { RowMenu } from './RowMenu';
import { useEntitlementStore } from './entitlementStore';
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
  ResolvedEntitlements,
  emptyEntitlementConfig,
  overrideFieldKeys,
  resolveEntitlements,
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

const t = (lang: EntitlementsLang, en: string, ar: string) => (lang === 'ar' ? ar : en);

/* Keyed by ThemeId, not by string: a new theme that is not named here used to
   crash this screen on open (the label lookup returned undefined), so the type
   now refuses to compile until every theme has a name. */
const THEME_LABELS: Record<ThemeId, { en: string; ar: string }> = {
  volt: { en: 'Volt', ar: 'فولت' },
  calm: { en: 'Calm', ar: 'هدوء' },
  scoreboard: { en: 'Scoreboard', ar: 'سكوربورد' },
  current: { en: 'Classic', ar: 'الحالي' },
  cards: { en: 'Cards', ar: 'الكروت' },
};

export const CHART_LABELS: Record<ChartId, { en: string; ar: string }> = {
  volume: { en: 'Weekly volume', ar: 'الحجم الأسبوعي' },
  topSet: { en: 'Top set per week', ar: 'أعلى وزن أسبوعي' },
};

/** The command as the member types it, with a plain name beside it. */
export const COMMAND_LABELS: Record<string, { en: string; ar: string }> = {
  workout: { en: '/workout', ar: '/workout' },
  progress: { en: '/progress', ar: '/progress' },
  pdf: { en: '/pdf', ar: '/pdf' },
  excel: { en: '/excel', ar: '/excel' },
  water: { en: '/water', ar: '/water' },
};

const COMMAND_NAMES: Record<string, { en: string; ar: string }> = {
  workout: { en: 'Today’s workout', ar: 'تمرين النهارده' },
  progress: { en: 'Progress summary', ar: 'ملخص التقدم' },
  pdf: { en: 'PDF file', ar: 'ملف PDF' },
  excel: { en: 'Excel file', ar: 'ملف Excel' },
  water: { en: 'Water log', ar: 'تسجيل المية' },
};

/** The four metered commands with a ceiling of their own, in the order the panel shows them. */
export const COMMAND_LIMIT_FIELDS: { command: 'pdf' | 'excel' | 'progress' | 'workout'; en: string; ar: string }[] = [
  { command: 'pdf', en: 'PDF / day', ar: 'PDF في اليوم' },
  { command: 'excel', en: 'Excel / day', ar: 'Excel في اليوم' },
  { command: 'progress', en: 'Progress / day', ar: 'التقدم في اليوم' },
  { command: 'workout', en: 'Workout / day', ar: 'التمرين في اليوم' },
];

const FEATURE_LABELS: Record<EntitlementFeature, { en: string; ar: string }> = {
  charts: { en: 'Progress charts', ar: 'رسوم التقدم' },
  themes: { en: 'Theme choice', ar: 'اختيار الشكل' },
  bot: { en: 'Telegram bot', ar: 'بوت تليجرام' },
  anatomy: { en: 'Body map', ar: 'خريطة الجسم' },
  reference: { en: 'Exercise reference', ar: 'مرجع التمارين' },
};

/** What each global switch actually closes, in the member's own terms. */
const FEATURE_HINTS: Record<EntitlementFeature, { en: string; ar: string }> = {
  charts: { en: 'The progress charts on the member screen', ar: 'رسوم التقدم في شاشة العضو' },
  themes: { en: 'Choosing a colour theme', ar: 'اختيار شكل الألوان' },
  bot: { en: 'The Telegram bot and its commands', ar: 'بوت تليجرام وأوامره' },
  anatomy: { en: 'The body map of the muscles a session worked', ar: 'خريطة الجسم للعضلات اللي اشتغلت' },
  reference: { en: 'The exercise reference: muscles, exercises, videos', ar: 'مرجع التمارين: العضلات والتمارين والفيديوهات' },
};

/** The five surfaces a package controls, in the order the member meets them. */
const SURFACE_ORDER: EntitlementFeature[] = ['charts', 'themes', 'bot', 'anatomy', 'reference'];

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
      perCommand: { workout: null, progress: null, pdf: null, excel: null, water: null },
      totalCeiling: null,
      logWritesPerDay: 60,
      chatSurface: false,
      dataScope: 'summary',
      memberSend: { enabled: false, perDay: null },
      notifications: { water: false, workout: false },
    },
    anatomy: { enabled: false, maxRegions: null },
    reference: { enabled: false, maxRegions: null, maxExercisesPerMuscle: null, maxVideosPerExercise: null },
  };
}

/**
 * One package resolved by the member resolver itself.
 *
 * The card and the editor preview must not describe the package in their own words:
 * they ask the same function the member's screens and the bot ask, with the package
 * standing in as the fallback and no assignments, so what the admin reads is what the
 * app will answer. The global veto is deliberately left out: it has its own block.
 */
function resolvePreview(config: EntitlementConfig, packageId: string): ResolvedEntitlements {
  return resolveEntitlements(
    { ...config, defaultPackageId: packageId, assignments: {}, globalDisabled: [] },
    '__preview__'
  );
}

export interface SurfaceFact {
  key: EntitlementFeature;
  label: string;
  value: string;
  open: boolean;
}

const listNames = <T extends string>(
  ids: T[],
  labels: Record<T, { en: string; ar: string }>,
  lang: EntitlementsLang
) => ids.map((id) => labels[id][lang]).join(lang === 'ar' ? '، ' : ', ');

/** What a package opens, surface by surface, in the member's own terms. */
export function packageFacts(e: ResolvedEntitlements, lang: EntitlementsLang): SurfaceFact[] {
  const closed = t(lang, 'Closed', 'مقفول');
  const charts = e.charts.enabled
    ? e.charts.allowed.length >= CHART_IDS.length
      ? t(lang, `All ${CHART_IDS.length} charts`, `كل الرسوم (${CHART_IDS.length})`)
      : listNames(e.charts.allowed, CHART_LABELS, lang)
    : closed;
  const themes = e.themes.choiceOpen
    ? e.themes.allowed.length >= ALL_THEMES.length
      ? t(lang, `All ${ALL_THEMES.length} themes`, `كل الثيمات (${ALL_THEMES.length})`)
      : `${e.themes.allowed.length} ${t(lang, 'of', 'من')} ${ALL_THEMES.length}: ${listNames(e.themes.allowed, THEME_LABELS, lang)}`
    : t(lang, 'Closed, the gym theme applies', 'مقفول، بيمشي على شكل الجيم');
  const botParts: string[] = [];
  if (e.bot.enabled) {
    botParts.push(`${e.bot.commands.length} ${t(lang, 'commands', 'أوامر')}`);
    botParts.push(
      e.bot.dailyMessages === null
        ? t(lang, 'no daily cap', 'من غير حد يومي')
        : `${e.bot.dailyMessages} ${t(lang, 'replies a day', 'رد في اليوم')}`
    );
    if (e.bot.chatSurface) botParts.push(t(lang, 'chat open', 'الشات مفتوح'));
  }
  const anatomy = e.anatomy.enabled
    ? e.anatomy.maxRegions === null
      ? t(lang, 'All regions', 'كل المناطق')
      : `${e.anatomy.maxRegions} ${t(lang, 'regions', 'مناطق')}`
    : closed;
  const reference = e.reference.enabled
    ? e.reference.maxRegions === null &&
      e.reference.maxExercisesPerMuscle === null &&
      e.reference.maxVideosPerExercise === null
      ? t(lang, 'Everything open', 'كله مفتوح')
      : [
          e.reference.maxRegions === null
            ? t(lang, 'all regions', 'كل المناطق')
            : `${e.reference.maxRegions} ${t(lang, 'regions', 'مناطق')}`,
          e.reference.maxExercisesPerMuscle === null
            ? t(lang, 'all exercises', 'كل التمارين')
            : `${e.reference.maxExercisesPerMuscle} ${t(lang, 'exercises a muscle', 'تمرين لكل عضلة')}`,
          e.reference.maxVideosPerExercise === null
            ? t(lang, 'all videos', 'كل الفيديوهات')
            : `${e.reference.maxVideosPerExercise} ${t(lang, 'videos', 'فيديو')}`,
        ].join(' · ')
    : closed;
  const values: Record<EntitlementFeature, { value: string; open: boolean }> = {
    charts: { value: charts, open: e.charts.enabled },
    themes: { value: themes, open: e.themes.choiceOpen },
    bot: {
      value: e.bot.enabled ? botParts.join(' · ') : closed,
      open: e.bot.enabled,
    },
    anatomy: { value: anatomy, open: e.anatomy.enabled },
    reference: { value: reference, open: e.reference.enabled },
  };
  return SURFACE_ORDER.map((key) => ({
    key,
    label: FEATURE_LABELS[key][lang],
    value: values[key].value,
    open: values[key].open,
  }));
}

/** The lines that say what a save would change, so the button is never a leap of faith. */
export function changeLines(
  base: EntitlementConfig,
  draft: EntitlementConfig,
  lang: EntitlementsLang
): string[] {
  const out: string[] = [];
  const nameOf = (pkg: PackageDefinition) => (lang === 'ar' ? pkg.nameAr : pkg.nameEn);
  const before = new Map(base.packages.map((pkg) => [pkg.id, pkg]));
  const after = new Map(draft.packages.map((pkg) => [pkg.id, pkg]));
  draft.packages.forEach((pkg) => {
    const previous = before.get(pkg.id);
    if (!previous) out.push(`${t(lang, 'New package', 'باقة جديدة')}: ${nameOf(pkg)}`);
    else if (JSON.stringify(previous) !== JSON.stringify(pkg))
      out.push(`${t(lang, 'Edited', 'تعديل')}: ${nameOf(pkg)}`);
  });
  base.packages.forEach((pkg) => {
    if (!after.has(pkg.id)) out.push(`${t(lang, 'Deleted', 'حذف')}: ${nameOf(pkg)}`);
  });
  if (base.defaultPackageId !== draft.defaultPackageId)
    out.push(t(lang, 'Fallback package changed', 'الباقة الاحتياطية اتغيرت'));
  const keys = new Set([...Object.keys(base.assignments), ...Object.keys(draft.assignments)]);
  let moved = 0;
  keys.forEach((key) => {
    if (JSON.stringify(base.assignments[key]) !== JSON.stringify(draft.assignments[key])) moved += 1;
  });
  if (moved > 0) out.push(`${moved} ${t(lang, 'members reassigned', 'عضو اتغير تعيينه')}`);
  if (JSON.stringify(base.globalDisabled) !== JSON.stringify(draft.globalDisabled))
    out.push(t(lang, 'App-wide closures changed', 'القفل العام اتغير'));
  return out;
}

export const labelDir = (lang: EntitlementsLang) => {
  const rtl = lang === 'ar';
  return {
    dir: rtl ? ('rtl' as const) : ('ltr' as const),
    style: { unicodeBidi: 'isolate' as const, textAlign: rtl ? ('right' as const) : ('left' as const) },
  };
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
    aria-pressed={on}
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
export const CapInput: React.FC<{
  label: string;
  value: number | null;
  onChange: (next: number | null) => void;
  lang: EntitlementsLang;
  testId?: string;
  placeholder?: string;
}> = ({ label, value, onChange, lang, testId, placeholder }) => (
  <label className="space-y-1 block">
    <span {...labelDir(lang)} className="text-[10px] text-neutral-400 block">
      {label}
    </span>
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

/** The five surfaces as rows. Used on the package card and inside the editor. */
const FactsGrid: React.FC<{ facts: SurfaceFact[]; testId?: string }> = ({ facts, testId }) => (
  <ul data-testid={testId} className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
    {facts.map((fact) => (
      <li
        key={fact.key}
        className="flex items-start gap-2 rounded-lg border border-white/[0.07] bg-black/20 px-2.5 py-1.5"
      >
        <span
          aria-hidden="true"
          className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
            fact.open ? 'bg-emerald-400' : 'bg-neutral-600'
          }`}
        />
        <span className="min-w-0">
          <span className="block text-[10px] text-neutral-500">{fact.label}</span>
          <span
            className={`block text-[11px] font-semibold leading-snug ${
              fact.open ? 'text-neutral-100' : 'text-neutral-500'
            }`}
          >
            {fact.value}
          </span>
        </span>
      </li>
    ))}
  </ul>
);

/** Two choices where one of them is "everything": a switch, not a list plus a count. */
const Seg: React.FC<{
  value: 'all' | 'list';
  onChange: (next: 'all' | 'list') => void;
  allLabel: string;
  listLabel: string;
  testId?: string;
}> = ({ value, onChange, allLabel, listLabel, testId }) => (
  <div data-testid={testId} className="inline-flex rounded-lg border border-white/10 bg-neutral-950/70 p-0.5">
    {(['all', 'list'] as const).map((option) => (
      <button
        key={option}
        type="button"
        aria-pressed={value === option}
        onClick={() => onChange(option)}
        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition-colors ${
          value === option ? 'bg-amber-500 text-black' : 'text-neutral-300 hover:text-white'
        }`}
      >
        {option === 'all' ? allLabel : listLabel}
      </button>
    ))}
  </div>
);

/** One group of the editor: a heading, one line of why, then the controls. */
const Group: React.FC<{
  title: string;
  hint: string;
  testId?: string;
  children: React.ReactNode;
}> = ({ title, hint, testId, children }) => (
  <section
    data-testid={testId}
    className="rounded-2xl border border-white/10 bg-neutral-950/50 p-3 space-y-2.5"
  >
    <header>
      <h3 className="text-[12px] font-bold text-white">{title}</h3>
      <p className="text-[10px] text-neutral-500 leading-relaxed mt-0.5">{hint}</p>
    </header>
    {children}
  </section>
);

/** A chip that is either on or off, for a chart, a theme or a command. */
const ChoiceChip: React.FC<{
  on: boolean;
  onClick: () => void;
  label: React.ReactNode;
  sub?: string;
  testId?: string;
  mono?: boolean;
}> = ({ on, onClick, label, sub, testId, mono }) => (
  <button
    type="button"
    data-testid={testId}
    aria-pressed={on}
    onClick={onClick}
    className={`rounded-lg border px-2 py-1 text-[11px] text-start cursor-pointer transition-colors ${
      on
        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-100'
        : 'border-white/10 bg-neutral-900 text-neutral-500 hover:text-neutral-300'
    }`}
  >
    <span className={`block ${mono ? 'font-mono' : 'font-semibold'}`} dir={mono ? 'ltr' : undefined}>
      {label}
    </span>
    {sub && <span className="block text-[9px] text-neutral-500">{sub}</span>}
  </button>
);

export const EntitlementPackagesPanel: React.FC<EntitlementPackagesPanelProps> = ({
  config,
  members,
  lang,
  saving = false,
  status = null,
  onSave,
  compact = false,
}) => {
  // The draft lives in the shared store: User accounts edits the same document, and two
  // copies of it would mean the second save quietly undoing the first one's work.
  const { draft, setDraft, dirty, discard } = useEntitlementStore();
  /** Which package's editor is open. The editor writes, so it lives in a dialog. */
  const [editingPackage, setEditingPackage] = useState<string | null>(null);
  /** The package a delete is waiting on. Deleting is irreversible once saved. */
  const [deletingPackage, setDeletingPackage] = useState<string | null>(null);
  /** The new package being named. Adding one writes too, so it is a dialog as well. */
  const [adding, setAdding] = useState<{
    nameEn: string;
    nameAr: string;
    template: string;
    price: string;
    durationMonths: string;
    active: boolean;
  } | null>(null);
  /** Which row has its resolved facts open. One at a time keeps the table short. */
  const [openFacts, setOpenFacts] = useState<string | null>(null);
  /** The explanation of how a package reaches a member: one line until it is asked for. */
  const [explainerOpen, setExplainerOpen] = useState(false);
  /** The editor's "more control" panels, closed by default so the first look is short. */
  const [openAdvanced, setOpenAdvanced] = useState<{ bot: boolean; surfaces: boolean }>({
    bot: false,
    surfaces: false,
  });

  const update = (next: Partial<EntitlementConfig>) => {
    setDraft((prev) => ({ ...prev, ...next }));
  };

  const updatePackage = (id: string, patch: (pkg: PackageDefinition) => PackageDefinition) => {
    setDraft((prev) => ({
      ...prev,
      packages: prev.packages.map((pkg) => (pkg.id === id ? patch(pkg) : pkg)),
    }));
  };

  /**
   * Add one package from the dialog. The starting point is a decision, not a blank
   * page: a copy of the fallback package is the usual answer, and "empty" is there for
   * someone building a narrow package from nothing.
   */
  const createPackage = () => {
    if (!adding) return;
    const starter = blankPackage(draft.packages.length);
    const source =
      adding.template === 'fallback'
        ? draft.packages.find((p) => p.id === draft.defaultPackageId)
        : adding.template
          ? draft.packages.find((p) => p.id === adding.template)
          : null;
    const base: PackageDefinition = source
      ? (JSON.parse(JSON.stringify(source)) as PackageDefinition)
      : starter;
    const next: PackageDefinition = {
      ...base,
      id: starter.id,
      nameEn: adding.nameEn.trim() || starter.nameEn,
      nameAr: adding.nameAr.trim() || starter.nameAr,
      // What the dialog asked for is what the package starts with. An empty price stays
      // empty: unstated is not zero.
      price: adding.price.trim() === '' ? null : Number(adding.price),
      durationMonths: adding.durationMonths.trim() === '' ? null : Number(adding.durationMonths),
      active: adding.active,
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
    setDeletingPackage(null);
  };


  /**
   * How many members each package carries right now, resolved rather than counted from
   * the assignment keys: a member whose subscription ended is already back on the
   * fallback, so a card that counted the raw assignment would overstate itself.
   */
  const memberCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    members.forEach((member) => {
      const id = resolveEntitlements(draft, member.username).packageId;
      counts[id] = (counts[id] || 0) + 1;
    });
    return counts;
  }, [draft, members]);

  /**
   * The roster is the caller's read of the member accounts. When it comes back empty the
   * count is not "zero members", it is "not loaded", and saying zero would be a claim the
   * panel cannot support.
   */
  const rosterLoaded = members.length > 0;
  const assignedCount = Object.keys(draft.assignments).length;
  const offeredCount = draft.packages.filter((pkg) => pkg.active !== false).length;
  const unassignedCount = Math.max(0, members.length - assignedCount);
  const globalSet = new Set(draft.globalDisabled);
  const changes = dirty ? changeLines(config, draft, lang) : [];
  const editing = editingPackage ? draft.packages.find((p) => p.id === editingPackage) || null : null;
  const fallbackName = (() => {
    const pkg = draft.packages.find((p) => p.id === draft.defaultPackageId);
    return pkg ? (lang === 'ar' ? pkg.nameAr : pkg.nameEn) : t(lang, 'Full access (built in)', 'وصول كامل (المدمجة)');
  })();

  return (
    <div className="space-y-4" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      {!compact && (
        <div className="gym-card rounded-2xl border border-white/10 bg-neutral-900/70 px-3 py-2">
          {/* One line until it is asked for: the order matters, but it is not the thing an
              admin comes to this screen to do. */}
          <button
            type="button"
            data-testid="explainer-toggle"
            aria-expanded={explainerOpen}
            onClick={() => setExplainerOpen(!explainerOpen)}
            className="flex w-full items-center gap-2 text-start cursor-pointer"
          >
            <div className="p-1 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300">
              <Crown className="w-3 h-3" />
            </div>
            <span className="flex-1 text-[11px] font-bold text-neutral-200">
              {t(lang, 'How a package reaches a member', 'إزاي الباقة بتوصل للعضو')}
            </span>
            <span className="text-[10px] text-neutral-500">
              {explainerOpen ? t(lang, 'Hide', 'اخفي') : t(lang, 'The order, in four steps', 'الترتيب في أربع خطوات')}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 shrink-0 text-neutral-400 transition-transform ${explainerOpen ? 'rotate-180' : ''}`}
            />
          </button>

          {explainerOpen && (
          <div className="rounded-xl border border-white/10 bg-black/20 p-3 mt-2">
            <p className="text-[10px] font-bold text-neutral-300 mb-2">
              {t(lang, 'A member gets one answer, from the first line that applies:', 'العضو بياخد إجابة واحدة، من أول سطر ينطبق عليه:')}
            </p>
            <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {[
                {
                  n: 1,
                  title: t(lang, 'Their own exception', 'الاستثناء الشخصي'),
                  body: t(lang, 'If you gave this member one, it wins over everything except the global closure.', 'لو عملتله استثناء، هو اللي بيمشي، إلا لو فيه قفل عام.'),
                  tone: 'border-amber-500/30 bg-amber-500/10 text-amber-200',
                },
                {
                  n: 2,
                  title: t(lang, 'The package they are on', 'الباقة اللي هو عليها'),
                  body: t(lang, 'Their package as written, unless an exception above bends it.', 'الباقة زي ما هي مكتوبة، إلا لو الاستثناء فوق بيغيّر حاجة.'),
                  tone: 'border-sky-500/30 bg-sky-500/10 text-sky-200',
                },
                {
                  n: 3,
                  title: t(lang, `The fallback package (${fallbackName})`, `الباقة الاحتياطية (${fallbackName})`),
                  body: t(lang, 'For a member with no package, or whose package ended.', 'للعضو اللي من غير باقة، أو باقته خلصت.'),
                  tone: 'border-neutral-500/30 bg-white/5 text-neutral-200',
                },
                {
                  n: 4,
                  title: t(lang, 'The global closure', 'القفل العام'),
                  body: t(lang, 'Applied last. If it closes something, nothing above can open it.', 'بيتطبق في الآخر. لو قفل حاجة، مفيش حاجة فوق تفتحها.'),
                  tone: 'border-red-500/30 bg-red-500/10 text-red-200',
                },
              ].map((row) => (
                <li
                  key={row.n}
                  className="rounded-xl border border-white/10 bg-neutral-950/60 p-2.5 space-y-1"
                >
                  <span className="flex items-center gap-1.5">
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[9px] font-bold ${row.tone}`}
                    >
                      {row.n}
                    </span>
                    <span className="text-[11px] font-semibold text-neutral-100">{row.title}</span>
                  </span>
                  <span className="block text-[10px] text-neutral-500 leading-relaxed">{row.body}</span>
                </li>
              ))}
            </ol>
          </div>
          )}
        </div>
      )}

      {/* The summary: two lines of counts, no hero block. */}
      <div className="rounded-2xl border border-white/10 bg-neutral-950/60 px-3 py-2" data-testid="packages-summary">
        <p className="text-[11px] font-semibold text-neutral-100">
          {t(lang, `${draft.packages.length} packages`, `${draft.packages.length} باقات`)} ·{' '}
          {t(lang, `${offeredCount} offered`, `${offeredCount} شغالة`)} ·{' '}
          {t(lang, `${assignedCount} subscriptions`, `${assignedCount} اشتراك`)}
        </p>
        <p className="text-[10px] text-neutral-500">
          {t(lang, `Fallback: ${fallbackName}`, `الاحتياطية: ${fallbackName}`)}
        </p>
      </div>

      {/* Packages: one row per package. The row is the catalogue entry and the editor
          behind «تعديل» is the workbench, so the row carries only what you need to pick
          one: what it is called, what it costs, how long it runs, and whether it is on.
          The resolved facts stay one click away rather than in the row. */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[12px] font-bold text-neutral-200">
            {t(lang, 'Packages', 'الباقات')}{' '}
            <span className="text-neutral-500 font-normal">({draft.packages.length})</span>
          </h3>
          <button
            type="button"
            data-testid="add-package"
            onClick={() => setAdding({ nameEn: '', nameAr: '', template: 'fallback', price: '', durationMonths: '', active: true })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-neutral-200 hover:bg-white/10 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {t(lang, 'Add package', 'أضف باقة')}
          </button>
        </div>

        {draft.packages.length === 0 && (
          <div className="rounded-xl border border-dashed border-white/15 p-4 text-center space-y-1">
            <p className="text-[11px] text-neutral-300 font-semibold">
              {t(lang, 'No packages yet', 'مفيش باقات لسه')}
            </p>
            <p className="text-[10px] text-neutral-500 leading-relaxed">
              {t(
                lang,
                'Everyone is on full access until you add a package and put a member on it. Nothing changes by itself.',
                'الكل على الوصول الكامل لحد ما تضيف باقة وتحط عليها عضو. مفيش حاجة بتتغير لوحدها.'
              )}
            </p>
          </div>
        )}

        {draft.packages.length > 0 && (
          <>
            {/* Wide screens: the table. */}
            <div className="hidden sm:block overflow-x-auto rounded-2xl border border-white/10">
              <table className="w-full text-[11px]" data-testid="packages-table">
                <thead className="bg-white/5 text-neutral-400">
                  <tr>
                    <th scope="col" className="px-3 py-2 text-start font-semibold">{t(lang, 'Package', 'الباقة')}</th>
                    <th scope="col" className="px-3 py-2 text-start font-semibold">{t(lang, 'Price', 'السعر')}</th>
                    <th scope="col" className="px-3 py-2 text-start font-semibold">{t(lang, 'Duration', 'المدة')}</th>
                    <th scope="col" className="px-3 py-2 text-start font-semibold">{t(lang, 'Status', 'الحالة')}</th>
                    <th scope="col" className="px-3 py-2 text-start font-semibold">{t(lang, 'Actions', 'إجراءات')}</th>
                  </tr>
                </thead>
                <tbody>
                  {draft.packages.map((pkg, index) => {
                    const tone = toneFor(index);
                    const isFallback = draft.defaultPackageId === pkg.id;
                    const onIt = memberCounts[pkg.id] || 0;
                    const offered = pkg.active !== false;
                    const facts = packageFacts(resolvePreview(draft, pkg.id), lang);
                    const open = openFacts === pkg.id;
                    return (
                      <React.Fragment key={pkg.id}>
                        <tr className="border-t border-white/10" data-testid={`package-${pkg.id}`}>
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-2">
                              <span className={`inline-flex h-5 min-w-5 items-center justify-center rounded-md border px-1 text-[10px] font-bold ${tone.chip}`} data-testid={`package-colour-${pkg.id}`}>
                                {index + 1}
                              </span>
                              <span className="min-w-[90px] max-w-[220px] truncate text-[12px] font-bold text-white" dir="auto">
                                {lang === 'ar' ? pkg.nameAr : pkg.nameEn}
                              </span>
                              {isFallback && (
                                <span className="rounded-full border border-amber-500/50 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-200">
                                  {t(lang, 'Fallback', 'الاحتياطية')}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2 font-mono text-neutral-200">
                            {typeof pkg.price === 'number' ? `${pkg.price} ${t(lang, 'EGP', 'ج.م')}` : <span className="text-neutral-600">{t(lang, 'not set', 'مش محدد')}</span>}
                          </td>
                          <td className="px-3 py-2 font-mono text-neutral-200">
                            {typeof pkg.durationMonths === 'number'
                              ? t(lang, `${pkg.durationMonths} months`, `${pkg.durationMonths} شهر`)
                              : <span className="text-neutral-600">{t(lang, 'not set', 'مش محدد')}</span>}
                          </td>
                          <td className="px-3 py-2">
                            <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${offered ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200' : 'border-neutral-600/40 bg-white/5 text-neutral-400'}`}>
                              {offered ? t(lang, 'Offered', 'شغالة') : t(lang, 'Off', 'موقوفة')}
                            </span>
                            <span className="ms-1.5 text-[10px] text-neutral-500">
                              {rosterLoaded ? `${onIt} ${t(lang, 'members', 'أعضاء')}` : '—'}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setEditingPackage(pkg.id)}
                                data-testid={`edit-package-${pkg.id}`}
                                className="rounded-lg border border-white/15 px-2 py-1 text-[10px] font-bold text-neutral-200 hover:bg-white/5 cursor-pointer"
                              >
                                {t(lang, 'Edit', 'تعديل')}
                              </button>
                              <button
                                type="button"
                                data-testid={`make-default-${pkg.id}`}
                                disabled={isFallback}
                                aria-pressed={isFallback}
                                onClick={() => update({ defaultPackageId: pkg.id })}
                                className={`rounded-lg border px-2 py-1 text-[10px] font-bold ${isFallback ? 'border-amber-500/40 bg-amber-500/10 text-amber-200 cursor-default' : 'border-amber-500/30 text-amber-200 hover:bg-amber-500/10 cursor-pointer'}`}
                                title={t(lang, 'Members with no package, or whose package ended, fall back to this one. Press Save packages to apply.', 'العضو اللي من غير باقة، أو باقته خلصت، بيقع على دي. دوس «احفظ الباقات» عشان تتطبق.')}
                              >
                                {isFallback ? t(lang, 'Default ✓', 'هي الافتراضية ✓') : t(lang, 'Make default', 'خليها الافتراضية')}
                              </button>
                              <button
                                type="button"
                                data-testid={`toggle-active-${pkg.id}`}
                                aria-pressed={offered}
                                onClick={() => update({ packages: draft.packages.map((p) => (p.id === pkg.id ? { ...p, active: !offered } : p)) })}
                                className="rounded-lg border border-white/10 px-2 py-1 text-[10px] font-semibold text-neutral-300 hover:bg-white/5 cursor-pointer"
                                title={t(lang, 'A package that is off stays on the members already on it; it just cannot be picked for a new assignment.', 'الباقة الموقوفة بتفضل على الأعضاء اللي عليها؛ بس مش هتتقدر تختارها لعضو جديد.')}
                              >
                                {offered ? t(lang, 'Turn off', 'وقّفها') : t(lang, 'Turn on', 'شغّلها')}
                              </button>
                              <button
                                type="button"
                                data-testid={`facts-toggle-${pkg.id}`}
                                aria-expanded={open}
                                onClick={() => setOpenFacts(open ? null : pkg.id)}
                                className="rounded-lg border border-white/10 px-2 py-1 text-[10px] font-semibold text-neutral-300 hover:bg-white/5 cursor-pointer"
                              >
                                {open ? t(lang, 'Hide', 'اخفي') : t(lang, 'What it gives', 'بتدي إيه')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingPackage(pkg.id)}
                                className="p-1.5 rounded-lg text-neutral-500 hover:text-red-300 hover:bg-red-500/10 cursor-pointer"
                                aria-label={t(lang, 'Delete package', 'احذف الباقة')}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                        {open && (
                          <tr className="border-t border-white/5 bg-black/20">
                            <td colSpan={5} className="px-3 py-2">
                              <FactsGrid facts={facts} testId={`package-summary-${pkg.id}`} />
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Narrow screens: the same rows, stacked. A five-column table at 390px is a
                sideways scroll, so each package becomes its own small block. */}
            <div className="sm:hidden space-y-2">
              {draft.packages.map((pkg, index) => {
                const tone = toneFor(index);
                const isFallback = draft.defaultPackageId === pkg.id;
                const onIt = memberCounts[pkg.id] || 0;
                const offered = pkg.active !== false;
                const facts = packageFacts(resolvePreview(draft, pkg.id), lang);
                const open = openFacts === pkg.id;
                return (
                  <div key={pkg.id} className={`rounded-2xl border p-3 space-y-2 ${tone.card}`} data-testid={`package-${pkg.id}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`inline-flex h-5 min-w-5 items-center justify-center rounded-md border px-1 text-[10px] font-bold ${tone.chip}`} data-testid={`package-colour-${pkg.id}`}>
                        {index + 1}
                      </span>
                      <span className="flex-1 min-w-[90px] truncate text-[12px] font-bold text-white" dir="auto">
                        {lang === 'ar' ? pkg.nameAr : pkg.nameEn}
                      </span>
                      {isFallback && (
                        <span className="rounded-full border border-amber-500/50 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-200">
                          {t(lang, 'Fallback', 'الاحتياطية')}
                        </span>
                      )}
                    </div>
                    <dl className="grid grid-cols-3 gap-1 text-[10px]">
                      <div>
                        <dt className="text-neutral-500">{t(lang, 'Price', 'السعر')}</dt>
                        <dd className="font-mono text-neutral-200">{typeof pkg.price === 'number' ? `${pkg.price}` : '—'}</dd>
                      </div>
                      <div>
                        <dt className="text-neutral-500">{t(lang, 'Duration', 'المدة')}</dt>
                        <dd className="font-mono text-neutral-200">{typeof pkg.durationMonths === 'number' ? `${pkg.durationMonths} ${t(lang, 'mo', 'شهر')}` : '—'}</dd>
                      </div>
                      <div>
                        <dt className="text-neutral-500">{t(lang, 'Status', 'الحالة')}</dt>
                        <dd className={offered ? 'text-emerald-300' : 'text-neutral-400'}>
                          {offered ? t(lang, 'Offered', 'شغالة') : t(lang, 'Off', 'موقوفة')} · {rosterLoaded ? onIt : '—'}
                        </dd>
                      </div>
                    </dl>
                    {/* On a phone the row keeps one button and the rest live behind it:
                        four controls in a 390-wide card were a strip that ran off the edge. */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          data-testid={`facts-toggle-${pkg.id}`}
                          aria-expanded={open}
                          onClick={() => setOpenFacts(open ? null : pkg.id)}
                          className="rounded-lg border border-white/10 px-2 py-1 text-[10px] font-semibold text-neutral-300 cursor-pointer"
                        >
                          {open ? t(lang, 'Hide', 'اخفي') : t(lang, 'What it gives', 'بتدي إيه')}
                        </button>
                        <button
                          type="button"
                          data-testid={`make-default-${pkg.id}`}
                          disabled={isFallback}
                          aria-pressed={isFallback}
                          onClick={() => update({ defaultPackageId: pkg.id })}
                          className={`rounded-lg border px-2 py-1 text-[10px] font-bold ${isFallback ? 'border-amber-500/40 bg-amber-500/10 text-amber-200 cursor-default' : 'border-amber-500/30 text-amber-200 cursor-pointer'}`}
                        >
                          {isFallback ? t(lang, 'Default ✓', 'هي الافتراضية ✓') : t(lang, 'Make default', 'خليها الافتراضية')}
                        </button>
                      </div>
                      <RowMenu
                        lang={lang}
                        testId={`package-${pkg.id}-menu`}
                        actions={[
                          {
                            key: 'edit',
                            label: t(lang, 'Edit', 'تعديل'),
                            onSelect: () => setEditingPackage(pkg.id),
                          },
                          {
                            key: 'toggle',
                            label: offered ? t(lang, 'Turn off', 'وقّفها') : t(lang, 'Turn on', 'شغّلها'),
                            onSelect: () =>
                              update({
                                packages: draft.packages.map((p) =>
                                  p.id === pkg.id ? { ...p, active: !offered } : p
                                ),
                              }),
                          },
                          {
                            key: 'facts',
                            label: t(lang, 'What it gives', 'بتدي إيه'),
                            onSelect: () => setOpenFacts(open ? null : pkg.id),
                          },
                          {
                            key: 'delete',
                            label: t(lang, 'Delete package', 'احذف الباقة'),
                            icon: <Trash2 className="w-3.5 h-3.5" />,
                            tone: 'danger' as const,
                            // Same confirm as the desktop button: a dialog, not a delete.
                            onSelect: () => setDeletingPackage(pkg.id),
                          },
                        ]}
                      />
                    </div>
                    {open && <FactsGrid facts={facts} testId={`package-summary-${pkg.id}`} />}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* The editor. It writes to the draft, so the package card is the catalogue entry
          and this is the workbench: every group says what it opens, and the strip at the
          top is the member's own answer, resolved by the member resolver. */}
      {editing && (
        <Dialog
          size="lg"
          title={`${t(lang, 'Edit package', 'تعديل الباقة')} · ${lang === 'ar' ? editing.nameAr : editing.nameEn}`}
          subtitle={t(
            lang,
            'Everything here is saved by the Save button at the bottom of the section.',
            'كل اللي هنا بيتحفظ من زرار «احفظ الباقات» تحت في القسم.'
          )}
          onClose={() => setEditingPackage(null)}
          footer={
            <>
              <span className="me-auto text-[10px] text-neutral-500">
                {memberCounts[editing.id] || 0} {t(lang, 'members on this package', 'عضو على الباقة دي')}
              </span>
              <button
                type="button"
                onClick={() => setEditingPackage(null)}
                className="rounded-xl border border-white/15 px-3 py-1.5 text-[11px] font-bold text-neutral-200 hover:bg-white/5 cursor-pointer"
              >
                {t(lang, 'Done', 'تم')}
              </button>
            </>
          }
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="space-y-1 block">
              <span className="text-[10px] font-bold text-neutral-400 block">
                {t(lang, 'Name (Arabic)', 'الاسم بالعربي')}
              </span>
              <input
                value={editing.nameAr}
                data-testid={`package-name-ar-${editing.id}`}
                onChange={(e) => updatePackage(editing.id, (p) => ({ ...p, nameAr: e.target.value }))}
                className="w-full rounded-lg border border-white/10 bg-neutral-950/70 px-2.5 py-1.5 text-[12px] font-bold text-white outline-none focus:border-amber-500/50"
                dir="rtl"
              />
            </label>
            <label className="space-y-1 block">
              <span className="text-[10px] font-bold text-neutral-400 block">
                {t(lang, 'Name (English)', 'الاسم بالإنجليزي')}
              </span>
              <input
                value={editing.nameEn}
                data-testid={`package-name-en-${editing.id}`}
                onChange={(e) => updatePackage(editing.id, (p) => ({ ...p, nameEn: e.target.value }))}
                className="w-full rounded-lg border border-white/10 bg-neutral-950/70 px-2.5 py-1.5 text-[12px] font-bold text-white outline-none focus:border-amber-500/50"
                dir="ltr"
              />
            </label>
          </div>

          <div className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.06] p-3 space-y-2">
            <p className="text-[10px] font-bold text-amber-200">
              {t(lang, 'What a member on this package sees', 'العضو اللي على الباقة دي هيشوف إيه')}
            </p>
            <FactsGrid facts={packageFacts(resolvePreview(draft, editing.id), lang)} testId="package-live-preview" />
          </div>

          <Group
            title={t(lang, 'Progress charts', 'رسوم التقدم')}
            hint={t(
              lang,
              'Which charts the member can open in the Progress tab. The numbers beside them stay visible either way.',
              'أنهي رسوم العضو يقدر يفتحها في تاب التقدم. الأرقام اللي جنبها بتفضل ظاهرة في كل الحالات.'
            )}
            testId="group-charts"
          >
            <Seg
              testId="charts-mode"
              value={editing.charts.mode}
              allLabel={t(lang, 'All charts', 'كل الرسوم')}
              listLabel={t(lang, 'Chosen charts', 'رسوم معينة')}
              onChange={(mode) =>
                updatePackage(editing.id, (p) => ({
                  ...p,
                  charts: {
                    ...p.charts,
                    mode,
                    allowed: mode === 'all' ? [...CHART_IDS] : p.charts.allowed.length ? p.charts.allowed : [...CHART_IDS],
                  },
                }))
              }
            />
            {editing.charts.mode === 'list' && (
              <div className="flex flex-wrap gap-1.5">
                {CHART_IDS.map((chart) => {
                  const on = editing.charts.allowed.includes(chart);
                  return (
                    <ChoiceChip
                      key={chart}
                      testId={`chart-${editing.id}-${chart}`}
                      on={on}
                      label={CHART_LABELS[chart][lang]}
                      onClick={() =>
                        updatePackage(editing.id, (p) => ({
                          ...p,
                          charts: {
                            ...p.charts,
                            allowed: on
                              ? p.charts.allowed.filter((c) => c !== chart)
                              : [...p.charts.allowed, chart],
                          },
                        }))
                      }
                    />
                  );
                })}
              </div>
            )}
            {editing.charts.max !== null && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5">
                <span className="text-[10px] text-amber-100 leading-relaxed">
                  {t(
                    lang,
                    `A fixed count of ${editing.charts.max} is still set on this package: the member gets the first ${editing.charts.max} of the list above, in order.`,
                    `فيه عدد ثابت (${editing.charts.max}) لسه متسجل على الباقة: العضو بياخد أول ${editing.charts.max} من القايمة اللي فوق، بالترتيب.`
                  )}
                </span>
                <button
                  type="button"
                  data-testid={`clear-charts-max-${editing.id}`}
                  onClick={() =>
                    updatePackage(editing.id, (p) => ({ ...p, charts: { ...p.charts, max: null } }))
                  }
                  className="shrink-0 rounded-lg border border-amber-400/40 px-2 py-1 text-[10px] font-bold text-amber-100 hover:bg-amber-500/20 cursor-pointer"
                >
                  {t(lang, 'Remove the count', 'شيل العدد')}
                </button>
              </div>
            )}
          </Group>

          <Group
            title={t(lang, 'Colour themes', 'ثيمات الألوان')}
            hint={t(
              lang,
              'Themes the member can pick. Closed means they stay on the gym’s own theme.',
              'الثيمات اللي العضو يقدر يختار منها. مقفول يعني بيفضل على ثيم الجيم.'
            )}
            testId="group-themes"
          >
            <Seg
              testId="themes-mode"
              value={editing.themes.mode}
              allLabel={t(lang, 'All themes', 'كل الثيمات')}
              listLabel={t(lang, 'Chosen themes', 'ثيمات معينة')}
              onChange={(mode) =>
                updatePackage(editing.id, (p) => ({
                  ...p,
                  themes: {
                    ...p.themes,
                    mode,
                    allowed:
                      mode === 'all'
                        ? [...ALL_THEMES]
                        : p.themes.allowed.length
                          ? p.themes.allowed
                          : [...ALL_THEMES],
                  },
                }))
              }
            />
            {editing.themes.mode === 'list' && (
              <div className="flex flex-wrap gap-1.5">
                {ALL_THEMES.map((theme) => {
                  const on = editing.themes.allowed.includes(theme);
                  return (
                    <ChoiceChip
                      key={theme}
                      on={on}
                      label={THEME_LABELS[theme][lang]}
                      onClick={() =>
                        updatePackage(editing.id, (p) => ({
                          ...p,
                          themes: {
                            ...p.themes,
                            allowed: on
                              ? p.themes.allowed.filter((x) => x !== theme)
                              : [...p.themes.allowed, theme],
                          },
                        }))
                      }
                    />
                  );
                })}
              </div>
            )}
            {editing.themes.max !== null && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5">
                <span className="text-[10px] text-amber-100 leading-relaxed">
                  {t(
                    lang,
                    `A fixed count of ${editing.themes.max} is still set: the member gets the first ${editing.themes.max} of the list above, in order.`,
                    `فيه عدد ثابت (${editing.themes.max}) لسه متسجل: العضو بياخد أول ${editing.themes.max} من القايمة اللي فوق، بالترتيب.`
                  )}
                </span>
                <button
                  type="button"
                  data-testid={`clear-themes-max-${editing.id}`}
                  onClick={() =>
                    updatePackage(editing.id, (p) => ({ ...p, themes: { ...p.themes, max: null } }))
                  }
                  className="shrink-0 rounded-lg border border-amber-400/40 px-2 py-1 text-[10px] font-bold text-amber-100 hover:bg-amber-500/20 cursor-pointer"
                >
                  {t(lang, 'Remove the count', 'شيل العدد')}
                </button>
              </div>
            )}
          </Group>

          <Group
            title={t(lang, 'Telegram bot', 'بوت تليجرام')}
            hint={t(
              lang,
              'Closed, the bot answers only the free commands (/id, /status, /help, /confirm). Open, they also get the commands below and the daily number.',
              'مقفول، البوت بيرد بس على الأوامر المجانية (/id و/status و/help و/confirm). مفتوح، بياخد كمان الأوامر اللي تحت والعدد اليومي.'
            )}
            testId="group-bot"
          >
            <Toggle
              testId={`bot-${editing.id}`}
              on={editing.bot.enabled}
              label={t(lang, 'The bot works for this member', 'البوت شغال للعضو ده')}
              onChange={(next) =>
                updatePackage(editing.id, (p) => ({ ...p, bot: { ...p.bot, enabled: next } }))
              }
            />
            {editing.bot.enabled && (
              <>
                <div className="space-y-1.5">
                  <p className="text-[10px] text-neutral-400">
                    {t(lang, 'Commands they can use', 'الأوامر اللي يقدر يستخدمها')}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {GATED_BOT_COMMANDS.map((cmd) => {
                      const on = editing.bot.commands.includes(cmd);
                      return (
                        <ChoiceChip
                          key={cmd}
                          testId={`cmd-${editing.id}-${cmd}`}
                          on={on}
                          mono
                          label={COMMAND_LABELS[cmd][lang]}
                          sub={COMMAND_NAMES[cmd][lang]}
                          onClick={() =>
                            updatePackage(editing.id, (p) => ({
                              ...p,
                              bot: {
                                ...p.bot,
                                commands: on
                                  ? p.bot.commands.filter((c) => c !== cmd)
                                  : [...p.bot.commands, cmd],
                              },
                            }))
                          }
                        />
                      );
                    })}
                  </div>
                  <p className="text-[10px] text-neutral-500">
                    {t(
                      lang,
                      '/start, /id, /status, /help and /confirm are always available, whatever the package says, and are not counted here.',
                      '/start و/id و/status و/help و/confirm دايمًا متاحين مهما كانت الباقة، ومش محسوبين هنا.'
                    )}
                  </p>
                </div>
                <label className="space-y-1 block max-w-[220px]">
                  <span {...labelDir(lang)} className="text-[10px] text-neutral-400 block">
                    {t(lang, 'Replies a day', 'ردود في اليوم')}
                  </span>
                  <input
                    type="number"
                    min={0}
                    data-testid={`bot-daily-${editing.id}`}
                    placeholder={t(lang, 'No cap', 'من غير حد')}
                    value={editing.bot.dailyMessages === null ? '' : editing.bot.dailyMessages}
                    onChange={(e) =>
                      updatePackage(editing.id, (p) => ({
                        ...p,
                        bot: {
                          ...p.bot,
                          dailyMessages: e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                        },
                      }))
                    }
                    className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1.5 text-[12px] text-white outline-none focus:border-amber-500/50"
                  />
                  <span className="block text-[10px] text-neutral-500 leading-relaxed">
                    {t(
                      lang,
                      'Empty means no cap. This is the number each command gets, not a shared pool.',
                      'فاضي يعني من غير حد. الرقم ده لكل أمر لوحده، مش مجموع مشترك.'
                    )}
                  </span>
                </label>

                <button
                  type="button"
                  onClick={() => setOpenAdvanced((prev) => ({ ...prev, bot: !prev.bot }))}
                  className="inline-flex items-center gap-1 text-[10px] font-semibold text-neutral-300 hover:text-white cursor-pointer"
                >
                  <ChevronDown className={`w-3 h-3 transition-transform ${openAdvanced.bot ? 'rotate-180' : ''}`} />
                  {t(lang, 'A different number for one command', 'رقم مختلف لأمر معين')}
                </button>
                {openAdvanced.bot && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 rounded-xl border border-white/10 bg-black/20 p-2.5">
                    {COMMAND_LIMIT_FIELDS.map((field) => (
                      <label key={field.command} className="space-y-1 block">
                        <span {...labelDir(lang)} className="text-[10px] text-neutral-400 block">
                          {t(lang, field.en, field.ar)}
                        </span>
                        <input
                          type="number"
                          min={0}
                          data-testid={`bot-cap-${field.command}-${editing.id}`}
                          placeholder={t(lang, 'As above', 'زي اللي فوق')}
                          value={
                            typeof editing.bot.perCommand?.[field.command] === 'number'
                              ? (editing.bot.perCommand[field.command] as number)
                              : ''
                          }
                          onChange={(e) =>
                            updatePackage(editing.id, (p) => ({
                              ...p,
                              bot: {
                                ...p.bot,
                                perCommand: {
                                  ...p.bot.perCommand,
                                  [field.command]:
                                    e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                                },
                              },
                            }))
                          }
                          className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1.5 text-[12px] text-white outline-none focus:border-amber-500/50"
                        />
                      </label>
                    ))}
                    <label className="space-y-1 block">
                      <span {...labelDir(lang)} className="text-[10px] text-neutral-400 block">
                        {t(lang, 'All commands together', 'كل الأوامر مع بعض')}
                      </span>
                      <input
                        type="number"
                        min={0}
                        data-testid={`bot-ceiling-${editing.id}`}
                        placeholder={t(lang, 'No cap', 'من غير حد')}
                        value={editing.bot.totalCeiling === null ? '' : editing.bot.totalCeiling}
                        onChange={(e) =>
                          updatePackage(editing.id, (p) => ({
                            ...p,
                            bot: {
                              ...p.bot,
                              totalCeiling: e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                            },
                          }))
                        }
                        className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1.5 text-[12px] text-white outline-none focus:border-amber-500/50"
                      />
                    </label>
                    <label className="space-y-1 block">
                      <span {...labelDir(lang)} className="text-[10px] text-neutral-400 block">
                        {t(lang, 'Detail in answers', 'تفاصيل الردود')}
                      </span>
                      <select
                        value={editing.bot.dataScope}
                        onChange={(e) =>
                          updatePackage(editing.id, (p) => ({
                            ...p,
                            bot: { ...p.bot, dataScope: e.target.value as 'full' | 'summary' },
                          }))
                        }
                        className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1.5 text-[12px] text-white outline-none focus:border-amber-500/50"
                      >
                        <option value="full">{t(lang, 'Full detail', 'تفاصيل كاملة')}</option>
                        <option value="summary">{t(lang, 'Counts only', 'أرقام بس')}</option>
                      </select>
                    </label>
                    <p className="col-span-full text-[10px] text-neutral-500 leading-relaxed">
                      {t(
                        lang,
                        'Empty means the number above. A command’s own number may be higher than the default.',
                        'فاضي يعني زي الرقم اللي فوق. رقم الأمر يقدر يبقى أعلى من الافتراضي.'
                      )}
                    </p>
                  </div>
                )}
              </>
            )}
          </Group>

          <Group
            title={t(lang, 'Messages and notifications', 'رسائل وإشعارات')}
            hint={t(
              lang,
              'What the bot sends on its own, and what the member can send from the app. Account and security notices are always delivered.',
              'اللي البوت بيبعته لوحده، واللي العضو يقدر يبعته من التطبيق. رسائل الحساب والأمان بتوصل دايمًا.'
            )}
            testId="group-messages"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Toggle
                testId={`water-${editing.id}`}
                on={editing.bot.notifications.water}
                label={t(lang, 'Water reminders', 'تذكير المية')}
                onChange={(next) =>
                  updatePackage(editing.id, (p) => ({
                    ...p,
                    bot: { ...p.bot, notifications: { ...p.bot.notifications, water: next } },
                  }))
                }
              />
              <Toggle
                testId={`workout-${editing.id}`}
                on={editing.bot.notifications.workout}
                label={t(lang, 'Workout reminders', 'تذكير التمرين')}
                onChange={(next) =>
                  updatePackage(editing.id, (p) => ({
                    ...p,
                    bot: { ...p.bot, notifications: { ...p.bot.notifications, workout: next } },
                  }))
                }
              />
              <Toggle
                testId={`send-${editing.id}`}
                on={editing.bot.memberSend.enabled}
                label={t(lang, 'The member can send from the app', 'العضو يبعت من التطبيق')}
                hint={t(lang, 'A message to their own chat', 'رسالة لحسابه على تليجرام')}
                onChange={(next) =>
                  updatePackage(editing.id, (p) => ({
                    ...p,
                    bot: { ...p.bot, memberSend: { ...p.bot.memberSend, enabled: next } },
                  }))
                }
              />
              <label className="space-y-1 block">
                <span {...labelDir(lang)} className="text-[10px] text-neutral-400 block">
                  {t(lang, 'App messages a day', 'رسائل التطبيق في اليوم')}
                </span>
                <input
                  type="number"
                  min={0}
                  placeholder={t(lang, 'No cap', 'من غير حد')}
                  value={editing.bot.memberSend.perDay === null ? '' : editing.bot.memberSend.perDay}
                  onChange={(e) =>
                    updatePackage(editing.id, (p) => ({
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

            <button
              type="button"
              onClick={() => setOpenAdvanced((prev) => ({ ...prev, surfaces: !prev.surfaces }))}
              className="inline-flex items-center gap-1 text-[10px] font-semibold text-neutral-300 hover:text-white cursor-pointer"
            >
              <ChevronDown className={`w-3 h-3 transition-transform ${openAdvanced.surfaces ? 'rotate-180' : ''}`} />
              {t(lang, 'Logging from the chat', 'التسجيل من الشات')}
            </button>
            {openAdvanced.surfaces && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl border border-white/10 bg-black/20 p-2.5">
                <Toggle
                  testId={`bot-chat-surface-${editing.id}`}
                  on={editing.bot.chatSurface}
                  label={t(lang, 'Free text in the chat', 'كلام حر في الشات')}
                  hint={t(
                    lang,
                    'Off, the bot answers its commands only.',
                    'مقفول، البوت بيرد على أوامره بس.'
                  )}
                  onChange={(next) =>
                    updatePackage(editing.id, (p) => ({ ...p, bot: { ...p.bot, chatSurface: next } }))
                  }
                />
                <label className="space-y-1 block">
                  <span {...labelDir(lang)} className="text-[10px] text-neutral-400 block">
                    {t(lang, 'Writes from the chat a day', 'تسجيل من الشات في اليوم')}
                  </span>
                  <input
                    type="number"
                    min={0}
                    data-testid={`bot-log-writes-${editing.id}`}
                    placeholder="60"
                    value={editing.bot.logWritesPerDay === null ? '' : editing.bot.logWritesPerDay}
                    onChange={(e) =>
                      updatePackage(editing.id, (p) => ({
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
                  <span className="block text-[10px] text-neutral-500 leading-relaxed">
                    {t(
                      lang,
                      'A set, water or weight logged from the chat. It does not spend the reply budget.',
                      'سِت أو مية أو وزن بيتسجل من الشات. مش بياخد من ردود البوت.'
                    )}
                  </span>
                </label>
              </div>
            )}
          </Group>

          <Group
            title={t(lang, 'Body map and exercise reference', 'خريطة الجسم ومرجع التمارين')}
            hint={t(
              lang,
              'Two separate screens. A number here is how much of the list the member sees, never a daily meter.',
              'شاشتين منفصلتين. الرقم هنا قد إيه من القايمة العضو بيشوفه، مش عدّاد يومي.'
            )}
            testId="group-surfaces"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="rounded-xl border border-white/10 bg-neutral-950/60 px-3 py-2 space-y-1.5">
                <Toggle
                  testId={`anatomy-${editing.id}`}
                  on={editing.anatomy.enabled}
                  label={t(lang, 'Body map', 'خريطة الجسم')}
                  onChange={(next) =>
                    updatePackage(editing.id, (p) => ({ ...p, anatomy: { ...p.anatomy, enabled: next } }))
                  }
                />
                <CapInput
                  lang={lang}
                  testId={`anatomy-regions-${editing.id}`}
                  label={t(lang, 'Regions', 'المناطق')}
                  value={editing.anatomy.maxRegions}
                  onChange={(next) =>
                    updatePackage(editing.id, (p) => ({ ...p, anatomy: { ...p.anatomy, maxRegions: next } }))
                  }
                />
              </div>
              <div className="rounded-xl border border-white/10 bg-neutral-950/60 px-3 py-2 space-y-1.5">
                <Toggle
                  testId={`reference-${editing.id}`}
                  on={editing.reference.enabled}
                  label={t(lang, 'Exercise reference', 'مرجع التمارين')}
                  onChange={(next) =>
                    updatePackage(editing.id, (p) => ({ ...p, reference: { ...p.reference, enabled: next } }))
                  }
                />
                <div className="grid grid-cols-3 gap-1.5">
                  <CapInput
                    lang={lang}
                    testId={`reference-regions-${editing.id}`}
                    label={t(lang, 'Regions', 'المناطق')}
                    value={editing.reference.maxRegions}
                    onChange={(next) =>
                      updatePackage(editing.id, (p) => ({ ...p, reference: { ...p.reference, maxRegions: next } }))
                    }
                  />
                  <CapInput
                    lang={lang}
                    testId={`reference-exercises-${editing.id}`}
                    label={t(lang, 'Per muscle', 'لكل عضلة')}
                    value={editing.reference.maxExercisesPerMuscle}
                    onChange={(next) =>
                      updatePackage(editing.id, (p) => ({
                        ...p,
                        reference: { ...p.reference, maxExercisesPerMuscle: next },
                      }))
                    }
                  />
                  <CapInput
                    lang={lang}
                    testId={`reference-videos-${editing.id}`}
                    label={t(lang, 'Videos', 'فيديوهات')}
                    value={editing.reference.maxVideosPerExercise}
                    onChange={(next) =>
                      updatePackage(editing.id, (p) => ({
                        ...p,
                        reference: { ...p.reference, maxVideosPerExercise: next },
                      }))
                    }
                  />
                </div>
              </div>
            </div>
          </Group>
        </Dialog>
      )}
      {/* Deleting a package moves everyone on it back to the fallback. That is a
          consequence, so it is said before it happens, not discovered afterwards. */}
      {deletingPackage && (() => {
        const pkg = draft.packages.find((p) => p.id === deletingPackage);
        if (!pkg) return null;
        const onIt = memberCounts[pkg.id] || 0;
        const isFallback = draft.defaultPackageId === pkg.id;
        /* Where they actually go. Deleting the fallback used to promise "they move to the
           fallback (this one)": the sentence named the package being deleted. The panel's own
           rule is that the first remaining package becomes the fallback, so that is what the
           confirm has to name. */
        const nextFallback = draft.packages.find((candidate) => candidate.id !== pkg.id);
        const nextFallbackName = nextFallback
          ? (lang === 'ar' ? nextFallback.nameAr : nextFallback.nameEn)
          : t(lang, 'Full access (built in)', 'وصول كامل (المدمجة)');
        return (
          <Dialog
            title={`${t(lang, 'Delete package', 'حذف الباقة')} · ${lang === 'ar' ? pkg.nameAr : pkg.nameEn}`}
            subtitle={t(lang, 'It takes effect when you save.', 'بيتطبق لما تحفظ.')}
            onClose={() => setDeletingPackage(null)}
            footer={
              <>
                <button
                  type="button"
                  onClick={() => setDeletingPackage(null)}
                  className="rounded-xl border border-white/15 px-3 py-1.5 text-[11px] font-bold text-neutral-200 hover:bg-white/5 cursor-pointer"
                >
                  {t(lang, 'Keep it', 'سيبه')}
                </button>
                <button
                  type="button"
                  data-testid="delete-package-confirm"
                  onClick={() => removePackage(pkg.id)}
                  className="rounded-xl bg-red-500 px-3 py-1.5 text-[11px] font-bold text-black hover:bg-red-400 cursor-pointer"
                >
                  {t(lang, 'Delete it', 'احذفها')}
                </button>
              </>
            }
          >
            <ul className="space-y-1.5 text-[11px] text-neutral-300 leading-relaxed">
              <li>
                {onIt > 0
                  ? (isFallback
                      ? t(
                          lang,
                          `${onIt} members are on it and will move to ${nextFallbackName}, which becomes the fallback.`,
                          `${onIt} عضو عليها وهيرجعوا لـ ${nextFallbackName}، وهي اللي هتبقى الاحتياطية.`
                        )
                      : t(
                          lang,
                          `${onIt} members are on it and will move to the fallback package (${fallbackName}).`,
                          `${onIt} عضو عليها وهيرجعوا للباقة الاحتياطية (${fallbackName}).`
                        ))
                  : t(lang, 'No member is on it.', 'مفيش عضو عليها.')}
              </li>
              {isFallback && (
                <li className="text-amber-200">
                  {t(
                    lang,
                    'It is the fallback package, so the first remaining package becomes the fallback.',
                    'دي الباقة الاحتياطية، فأول باقة تفضل هي اللي هتبقى الاحتياطية.'
                  )}
                </li>
              )}
              <li className="text-neutral-500">
                {t(
                  lang,
                  'Nothing is deleted from a member’s history: they keep their sessions, and only what they can use changes.',
                  'مفيش حاجة بتتمسح من تاريخ العضو: تمارينه بتفضل زي ما هي، اللي بيتغير هو اللي يقدر يستخدمه.'
                )}
              </li>
            </ul>
          </Dialog>
        );
      })()}

      {/* Adding a package is a dialog like editing one: it writes, so it is a decision
          with a beginning and an end instead of a card that appears mid-list. */}
      {adding && (
        <Dialog
          title={t(lang, 'Add package', 'أضف باقة')}
          subtitle={t(lang, 'Name it, and pick where it starts from.', 'سمّيها، واختار تبدأ منين.')}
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="space-y-1 block">
              <span className="text-[10px] font-bold text-neutral-400 block">
                {t(lang, 'Name (Arabic)', 'الاسم بالعربي')}
              </span>
              <input
                value={adding.nameAr}
                data-testid="add-package-name-ar"
                onChange={(e) => setAdding({ ...adding, nameAr: e.target.value })}
                placeholder={`باقة ${draft.packages.length + 1}`}
                className="w-full rounded-lg border border-white/10 bg-neutral-950/70 px-2.5 py-1.5 text-[12px] text-white outline-none focus:border-amber-500/50"
                dir="rtl"
              />
            </label>
            <label className="space-y-1 block">
              <span className="text-[10px] font-bold text-neutral-400 block">
                {t(lang, 'Name (English)', 'الاسم بالإنجليزي')}
              </span>
              <input
                value={adding.nameEn}
                data-testid="add-package-name-en"
                onChange={(e) => setAdding({ ...adding, nameEn: e.target.value })}
                placeholder={`Package ${draft.packages.length + 1}`}
                className="w-full rounded-lg border border-white/10 bg-neutral-950/70 px-2.5 py-1.5 text-[12px] text-white outline-none focus:border-amber-500/50"
                dir="ltr"
              />
            </label>
          </div>
          <div className="space-y-1.5">
            <p className="text-[10px] font-bold text-neutral-400">
              {t(lang, 'Start from', 'تبدأ من')}
            </p>
            {[
              {
                value: 'fallback',
                label: t(lang, `A copy of the fallback (${fallbackName})`, `نسخة من الباقة الاحتياطية (${fallbackName})`),
                hint: t(lang, 'The usual choice: full access, then take away what this package should not have.', 'الاختيار المعتاد: وصول كامل، وبعدين شيل اللي مش عايزه.'),
              },
              ...draft.packages
                .filter((pkg) => pkg.id !== draft.defaultPackageId)
                .map((pkg) => ({
                  value: pkg.id,
                  label: `${t(lang, 'A copy of', 'نسخة من')} ${lang === 'ar' ? pkg.nameAr : pkg.nameEn}`,
                  hint: t(lang, 'Same switches, new name.', 'نفس المفاتيح، باسم جديد.'),
                })),
              {
                value: '',
                label: t(lang, 'Empty package', 'باقة فاضية'),
                hint: t(lang, 'Everything closed. You open what you want, one by one.', 'كل حاجة مقفولة. تفتح اللي عايزه واحدة واحدة.'),
              },
            ].map((option) => (
              <button
                key={option.value || 'empty'}
                type="button"
                data-testid={`add-package-template-${option.value || 'empty'}`}
                aria-pressed={adding.template === option.value}
                onClick={() => setAdding({ ...adding, template: option.value })}
                className={`w-full rounded-xl border px-3 py-2 text-start cursor-pointer transition-colors ${
                  adding.template === option.value
                    ? 'border-amber-500/50 bg-amber-500/10'
                    : 'border-white/10 bg-neutral-950/60 hover:border-white/20'
                }`}
              >
                <span className="block text-[11px] font-semibold text-neutral-100">{option.label}</span>
                <span className="block text-[10px] text-neutral-500 mt-0.5">{option.hint}</span>
              </button>
            ))}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
            <label className="space-y-1 block">
              <span className="text-[10px] font-bold text-neutral-400 block">
                {t(lang, 'Price (EGP)', 'السعر (ج.م)')}
              </span>
              <input
                value={adding.price}
                data-testid="add-package-price"
                inputMode="decimal"
                onChange={(e) => setAdding({ ...adding, price: e.target.value })}
                placeholder={t(lang, 'not set', 'مش محدد')}
                className="w-full rounded-lg border border-white/10 bg-neutral-950/70 px-2.5 py-1.5 text-[12px] text-white outline-none focus:border-amber-500/50"
                dir="ltr"
              />
            </label>
            <label className="space-y-1 block">
              <span className="text-[10px] font-bold text-neutral-400 block">
                {t(lang, 'Duration (months)', 'المدة (شهور)')}
              </span>
              <input
                value={adding.durationMonths}
                data-testid="add-package-duration"
                inputMode="numeric"
                onChange={(e) => setAdding({ ...adding, durationMonths: e.target.value })}
                placeholder={t(lang, 'not set', 'مش محدد')}
                className="w-full rounded-lg border border-white/10 bg-neutral-950/70 px-2.5 py-1.5 text-[12px] text-white outline-none focus:border-amber-500/50"
                dir="ltr"
              />
            </label>
            <label className="space-y-1 block">
              <span className="text-[10px] font-bold text-neutral-400 block">
                {t(lang, 'Offered from the start', 'تتاح من الأول')}
              </span>
              <button
                type="button"
                data-testid="add-package-active"
                aria-pressed={adding.active}
                onClick={() => setAdding({ ...adding, active: !adding.active })}
                className={`w-full rounded-lg border px-2.5 py-1.5 text-[11px] font-bold cursor-pointer ${
                  adding.active
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                    : 'border-white/10 bg-neutral-950/70 text-neutral-400'
                }`}
              >
                {adding.active ? t(lang, 'Offered', 'شغالة') : t(lang, 'Off', 'موقوفة')}
              </button>
            </label>
          </div>
          <p className="text-[10px] text-neutral-500 leading-relaxed">
            {t(
              lang,
              'Price and duration are what the list says about the package. Nothing charges the price, and an assignment carries its own dates: the duration is only the number the renew control starts from.',
              'السعر والمدة دول اللي القايمة بتقوله عن الباقة. مفيش حاجة بتتحصل بالسعر، والاشتراك ليه تواريخه: المدة مجرد رقم زرار التجديد بيبدأ منه.'
            )}
          </p>
        </Dialog>
      )}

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

      {/* The action bar is the last thing before the history, and it says what it will
          do before it does it: the lines above the button are the pending changes. */}
      <div
        data-testid="entitlements-save-bar"
        className="rounded-2xl border border-white/10 bg-neutral-900/80 p-3 space-y-2"
      >
        {dirty && changes.length > 0 && (
          <ul className="space-y-0.5">
            {changes.map((line) => (
              <li key={line} className="flex items-start gap-1.5 text-[10px] text-neutral-300">
                <Info className="w-3 h-3 mt-0.5 shrink-0 text-amber-300" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        )}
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
            onClick={() => discard()}
            className="rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-[12px] font-semibold text-neutral-200 disabled:opacity-40 cursor-pointer"
          >
            {t(lang, 'Discard changes', 'الغي التعديلات')}
          </button>
          <span className="text-[10px] text-neutral-500">
            {saving
              ? t(lang, 'Saving, the app picks it up as soon as it lands.', 'بيتحفظ، والتطبيق بياخده أول ما يوصل.')
              : dirty
                ? t(lang, 'Unsaved changes', 'تعديلات مش متحفظة')
                : t(lang, 'Everything here is saved', 'كله متحفظ')}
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
    </div>
  );
};

export default EntitlementPackagesPanel;
export { emptyEntitlementConfig };
