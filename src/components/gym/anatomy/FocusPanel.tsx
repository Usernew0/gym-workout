/**
 * The focus panel: "what should I work on", beside the body map.
 *
 * Presentation only. Every line and every number comes from `buildFocus`; this file adds no
 * judgement of its own and never hides an item, so a line cannot appear on the screen
 * without the reason that put it there. The reason is printed under each line in smaller
 * text, not in a tooltip: it is the part the member is supposed to be able to argue with.
 *
 * The panel is honest about having nothing to say. A member with no logs gets coverage
 * guidance and a line saying why no muscle gets named; a member whose last four weeks are
 * empty gets told that instead of an empty chart.
 */
import { Compass, Info } from 'lucide-react';
import { useLang } from '../../../lib/lang';
import { isolateNumbers } from '../../../lib/i18n';
import type { Lang } from '../../../lib/i18n';
import { MUSCLE_BY_ID } from '../../../lib/exerciseCatalog/taxonomy';
import type { FocusItem, FocusItemId, FocusResult } from '../../../lib/exerciseCatalog/focus';

/** Each item's copy, and the clause that says why it is on the screen. */
export const COPY: Record<FocusItemId, { text: string; reason: string }> = {
  'no-logs': { text: 'focus.noLogs', reason: 'focus.noLogsWhy' },
  'short-history': { text: 'focus.shortHistory', reason: 'focus.shortHistoryWhy' },
  'no-recent-work': { text: 'focus.noRecent', reason: 'focus.noRecentWhy' },
  'estimate-note': { text: 'focus.estimateNote', reason: 'focus.estimateNoteWhy' },
  'coverage-full-body': { text: 'focus.coverage.fullBody', reason: 'focus.coverage.fullBodyWhy' },
  'coverage-hinge': { text: 'focus.coverage.hinge', reason: 'focus.coverage.hingeWhy' },
  'coverage-pull': { text: 'focus.coverage.pull', reason: 'focus.coverage.pullWhy' },
  'programme-keep': { text: 'focus.programmeKeep', reason: 'focus.programmeKeepWhy' },
  'no-programme-start': { text: 'focus.noProgramme', reason: 'focus.noProgrammeWhy' },
  'programme-adherence': { text: 'focus.programme.adherence', reason: 'focus.programme.adherenceWhy' },
  'programme-not-uploaded': { text: 'focus.programme.notUploaded', reason: 'focus.programme.notUploadedWhy' },
  'programme-covered': { text: 'focus.programme.covered', reason: 'focus.programme.coveredWhy' },
  'programme-missing': { text: 'focus.programme.missing', reason: 'focus.programme.missingWhy' },
  'programme-covers-all': { text: 'focus.programme.coversAll', reason: 'focus.programme.coversAllWhy' },
  'programme-unmapped': { text: 'focus.programme.unmapped', reason: 'focus.programme.unmappedWhy' },
  'programme-volume-later': { text: 'focus.programme.volumeLater', reason: 'focus.programme.volumeLaterWhy' },
  'weekly-total': { text: 'focus.weeklyTotal', reason: 'focus.weeklyTotalWhy' },
  'volume-low': { text: 'focus.volumeLow', reason: 'focus.volumeLowWhy' },
  'volume-high': { text: 'focus.volumeHigh', reason: 'focus.volumeHighWhy' },
  'push-pull': { text: 'focus.pushPull', reason: 'focus.pushPullWhy' },
  neglected: { text: 'focus.neglected', reason: 'focus.neglectedWhy' },
  'no-neglected': { text: 'focus.noNeglected', reason: 'focus.noNeglectedWhy' },
  strength: { text: 'focus.strength', reason: 'focus.strengthWhy' },
};

/**
 * The counted noun agrees with the number it follows, in both languages. Arabic picks the
 * singular, dual or plural form, and a fraction takes the singular: "7.5 مجموعة", not
 * "7.5 مجموعات".
 */
export function setsUnit(lang: Lang, count: number): string {
  if (lang === 'en') return count === 1 ? 'set' : 'sets';
  if (count === 1) return 'مجموعة';
  if (count === 2) return 'مجموعتين';
  const whole = Math.abs(count) % 100;
  return Number.isInteger(count) && whole >= 3 && whole <= 10 ? 'مجموعات' : 'مجموعة';
}

/** Days, agreed the same way: "7 أيام", "28 يوم". */
export function daysUnit(lang: Lang, count: number): string {
  if (lang === 'en') return count === 1 ? 'day' : 'days';
  if (count === 1) return 'يوم';
  if (count === 2) return 'يومين';
  const whole = Math.abs(count) % 100;
  return Number.isInteger(count) && whole >= 3 && whole <= 10 ? 'أيام' : 'يوم';
}

/** Sessions, agreed the same way: "1 جلسة", "جلستين", "12 جلسة". */
export function sessionUnit(lang: Lang, count: number): string {
  if (lang === 'en') return count === 1 ? 'session' : 'sessions';
  if (count === 1) return 'جلسة';
  if (count === 2) return 'جلستين';
  const whole = Math.abs(count) % 100;
  return Number.isInteger(count) && whole >= 3 && whole <= 10 ? 'جلسات' : 'جلسة';
}

/** The whole phrase, so a sentence can end on a word rather than on a bare numeral:
 *  "أسبوع واحد", "أسبوعين", "5 أسابيع", "12 أسبوعًا". */
export function weeksPhrase(lang: Lang, count: number): string {
  if (lang === 'en') return `${count} ${count === 1 ? 'week' : 'weeks'}`;
  if (count === 1) return 'أسبوع واحد';
  if (count === 2) return 'أسبوعين';
  const whole = Math.abs(count) % 100;
  if (Number.isInteger(count) && whole >= 3 && whole <= 10) return `${count} أسابيع`;
  return `${count} أسبوعًا`;
}

/** The same agreement rule for weeks: "0 أسبوع", "أسبوعين", "5 أسابيع". */
export function weeksUnit(lang: Lang, count: number): string {
  if (lang === 'en') return count === 1 ? 'week' : 'weeks';
  if (count === 1) return 'أسبوع';
  if (count === 2) return 'أسبوعين';
  const whole = Math.abs(count) % 100;
  return Number.isInteger(count) && whole >= 3 && whole <= 10 ? 'أسابيع' : 'أسبوع';
}

export interface FocusPanelProps {
  focus: FocusResult;
  /** The window the body map beside it is showing, so a difference is stated, not implied. */
  mapPeriodDays?: 7 | 30;
  className?: string;
}

export default function FocusPanel({ focus, mapPeriodDays, className }: FocusPanelProps) {
  const { t, lang } = useLang();

  /** `{name}` placeholders, so the copy stays in one place and the numbers come from data. */
  const fill = (key: string, values: Record<string, string | number>) =>
    t(key).replace(/\{(\w+)\}/g, (whole, name: string) => (
      name in values ? String(values[name]) : whole
    ));

  const lineFor = (item: FocusItem) => {
    const values: Record<string, string | number> = { ...item.values };
    // Muscle names come from the shared vocabulary, never from a translated half.
    if (item.muscle) values.muscle = MUSCLE_BY_ID[item.muscle].label[lang];
    // A line that names several muscles prints them in his language, never half-translated.
    if (item.muscles && item.muscles.length > 0) {
      values.muscles = item.muscles.map((muscle) => MUSCLE_BY_ID[muscle].label[lang]).join(lang === 'ar' ? '، ' : ', ');
    }
    if (item.id === 'strength') values.lift = t(`focus.lift.${String(item.values.lift)}`);
    if (typeof values.sets === 'number') values.unit = setsUnit(lang, values.sets);
    // Counts stay ASCII, as the member's own sheet writes them.
    for (const key of ['sets', 'trained', 'planned', 'pct', 'weeks', 'push', 'pull', 'count', 'unmapped', 'total', 'days']) {
      if (typeof values[key] === 'number') values[key] = String(values[key]);
    }
    // The volume gate ends its sentence on the count, so it takes the phrase, not the numeral.
    if (item.id === 'programme-volume-later' && typeof item.values.weeks === 'number') {
      values.weeks = weeksPhrase(lang, item.values.weeks);
    }
    return {
      text: isolateNumbers(fill(COPY[item.id].text, values)),
      reason: isolateNumbers(fill(COPY[item.id].reason, values)),
      tone: item.tone,
    };
  };

  // Consecutive items that share a reason are one block: two muscles under the same
  // landmark, or the three lifts that share one caveat, read as a list and say why once.
  const groups: { id: FocusItemId; tone: FocusItem['tone']; reason: string; texts: string[] }[] = [];
  for (const item of focus.items) {
    const line = lineFor(item);
    const last = groups[groups.length - 1];
    if (last && last.id === item.id && last.reason === line.reason) last.texts.push(line.text);
    else groups.push({ id: item.id, tone: line.tone, reason: line.reason, texts: [line.text] });
  }

  const toneDot = (tone: FocusItem['tone']) => (
    tone === 'watch' ? 'bg-amber-400' : tone === 'good' ? 'bg-emerald-400' : 'bg-neutral-500'
  );

  return (
    <section
      className={`gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-3 sm:p-4 space-y-2.5 ${className || ''}`}
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      data-testid="focus-panel"
      data-mode={focus.mode}
    >
      <header className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
            <Compass className="w-4 h-4 text-emerald-400" />
            {t('focus.title')}
          </h3>
          <p className="text-[11px] text-neutral-400 mt-0.5">{t('focus.sub')}</p>
        </div>
        <span className={`shrink-0 px-2 py-0.5 rounded-full border text-[10px] font-semibold ${
          focus.mode === 'programme'
            ? 'border-sky-500/30 bg-sky-500/10 text-sky-300'
            : focus.mode === 'volume'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-white/15 bg-white/5 text-neutral-300'
        }`}>
          {focus.mode === 'programme'
            ? t('focus.mode.programme')
            : focus.mode === 'volume'
              ? t('focus.mode.volume')
              : t('focus.mode.coverage')}
        </span>
      </header>

      <p className="text-[10px] text-neutral-500">
        {/* The window and the history span are different measures, so the header never
            puts a week count beside a day count: it states the window and how many
            sessions are inside it. */}
        {(focus.mode !== 'coverage' && focus.sessionsInWindow > 0
          ? t('focus.weeksLine')
            .replace('{sessions}', String(focus.sessionsInWindow))
            .replace('{sessionUnit}', sessionUnit(lang, focus.sessionsInWindow))
          : focus.mode !== 'coverage'
            ? t('focus.weeksLineOnly')
            : t('focus.weeksLineShort')
              .replace('{weeks}', String(focus.loggedWeeks))
              .replace('{weeksUnit}', weeksUnit(lang, focus.loggedWeeks)))
          .replace('{days}', String(focus.windowDays))
          .replace('{daysUnit}', daysUnit(lang, focus.windowDays))}
      </p>

      {focus.mode !== 'coverage' && mapPeriodDays && mapPeriodDays !== focus.windowDays && (
        <p className="text-[10px] text-amber-200/70 flex items-start gap-1.5" data-testid="focus-window-note">
          <Info className="w-3 h-3 mt-0.5 shrink-0" />
          <span>
            {t('focus.windowNote')
              // The switch above prints ٧ and ٣٠, so this sentence uses the same numerals.
              .replace('{mapDays}', String(mapPeriodDays))
              .replace('{mapDaysUnit}', daysUnit(lang, mapPeriodDays))
              .replace('{days}', String(focus.windowDays))
              .replace('{daysUnit}', daysUnit(lang, focus.windowDays))}
          </span>
        </p>
      )}

      <ul className="space-y-2">        {groups.map((group, position) => (
          <li
            key={`${group.id}-${position}`}
            className={`flex items-start gap-2 rounded-xl border p-2.5 ${
              group.tone === 'watch'
                ? 'border-amber-500/25 bg-amber-500/5'
                : group.tone === 'good'
                  ? 'border-emerald-500/20 bg-emerald-500/5'
                  : 'border-white/10 bg-black/25'
            }`}
            data-testid={`focus-item-${group.id}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full mt-1.5 shrink-0 ${toneDot(group.tone)}`} />
            <div className="min-w-0">
              {group.texts.map((text, index) => (
                <p key={index} className="text-[11px] text-neutral-100 leading-relaxed">{text}</p>
              ))}
              <p className="text-[10px] text-neutral-500 mt-0.5 leading-relaxed">
                <span className="text-neutral-600">{t('focus.why')} </span>
                {group.reason}
              </p>
            </div>
          </li>
        ))}
      </ul>

      <p className="text-[10px] text-neutral-500 flex items-start gap-1.5">
        <Info className="w-3 h-3 mt-0.5 shrink-0" />
        <span>{t('focus.footer')}</span>
      </p>
    </section>
  );
}
