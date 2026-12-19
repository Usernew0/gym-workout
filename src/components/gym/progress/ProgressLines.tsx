/**
 * The three lines under the body map: what improved, what was neglected, what to focus on
 * next week. Three separate cards, always in that order, from `buildProgressHeadlines`.
 *
 * Each card has its state icon in a tile, the label as a chip, then the muscle and its number
 * as the headline (the number in the state's colour, the muscle in white), one short
 * supporting line, and a soft gradient tinted by the state. That is the whole hierarchy:
 * what, how much, one line of context. Nothing is a paragraph, and the caveat is printed once
 * at the bottom instead of on every card.
 *
 * Three cards, never two: a line with nothing to report says so instead of disappearing.
 */
import { AlertTriangle, ArrowUpRight, CheckCircle2, Minus, Target } from 'lucide-react';
import { useLang } from '../../../lib/lang';
import { isolateNumbers } from '../../../lib/i18n';
import { MUSCLE_BY_ID } from '../../../lib/exerciseCatalog/taxonomy';
import type { ProgressHeadline, ProgressItemId } from '../../../lib/exerciseCatalog/focus';
import { daysUnit, setsUnit } from '../anatomy/FocusPanel';

/** The sentence for a row that has nothing to report. Short on purpose. */
const LINE_COPY: Record<ProgressItemId, string> = {
  improved: 'progress.line.improved',
  'improved-none': 'progress.line.improvedNone',
  'improved-nobaseline': 'progress.line.improvedNoBaseline',
  neglected: 'progress.line.neglected',
  'neglected-none': 'progress.line.neglectedNone',
  'neglected-nodata': 'progress.line.neglectedNoData',
  'neglected-thin': 'progress.line.neglectedThin',
  'focus-next': 'progress.line.focusNext',
  'focus-next-early': 'progress.line.focusNextEarly',
  'focus-next-none': 'progress.line.focusNextNone',
  'focus-next-thin': 'progress.line.focusNextThin',
};

/** The row's headline: the muscle and the one number that carries the row. */
const HEAD_COPY: Partial<Record<ProgressItemId, string>> = {
  improved: 'progress.head.improved',
  neglected: 'progress.head.neglected',
  'focus-next': 'progress.head.focusNext',
  'focus-next-early': 'progress.head.focusNext',
};

const LABEL_COPY: Record<ProgressHeadline['label'], string> = {
  improved: 'progress.label.improved',
  neglected: 'progress.label.neglected',
  focusNext: 'progress.label.focusNext',
  notYet: 'progress.label.notYet',
  held: 'progress.label.held',
};

/** One short supporting line. A fact about the row, never a second opinion. */
const SUPPORT_COPY: Record<ProgressHeadline['label'], string> = {
  improved: 'progress.support.improved',
  neglected: 'progress.support.neglected',
  focusNext: 'progress.support.focusNext',
  notYet: '',
  held: '',
};

/** The icon says which row this is; the colour says what state it is in. */
const ICON: Record<ProgressHeadline['label'], typeof Target> = {
  improved: ArrowUpRight,
  neglected: AlertTriangle,
  focusNext: Target,
  notYet: CheckCircle2,
  held: Minus,
};

const TONE: Record<ProgressHeadline['tone'], {
  text: string; chip: string; card: string; glow: string; bar: string;
}> = {
  good: {
    text: 'text-emerald-300',
    chip: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
    card: 'border-emerald-500/25',
    glow: 'from-emerald-500/12',
    bar: 'bg-emerald-400',
  },
  watch: {
    text: 'text-amber-300',
    chip: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
    card: 'border-amber-500/25',
    glow: 'from-amber-500/12',
    bar: 'bg-amber-400',
  },
  neutral: {
    text: 'text-white',
    chip: 'border-white/15 bg-white/5 text-neutral-300',
    card: 'border-white/10',
    glow: 'from-white/[0.04]',
    bar: 'bg-neutral-600',
  },
};

/**
 * The row's state. A row that names a muscle carries its colour; a row that reports nothing
 * is neutral and calm, with a tick rather than a warning: an amber triangle over "nothing was
 * left out" contradicts the sentence it sits on.
 */
const rowState = (headline: ProgressHeadline, named: boolean): {
  tone: ProgressHeadline['tone'];
  icon: typeof Target;
} => (named
  ? { tone: rowTone(headline), icon: ICON[headline.label] }
  : { tone: 'neutral', icon: CheckCircle2 });

/** The third row is the one to act on, so it carries the action colour. */
const rowTone = (headline: ProgressHeadline): ProgressHeadline['tone'] => (
  headline.label === 'focusNext' && headline.tone !== 'neutral' ? 'watch' : headline.tone
);

/** The numerals inside a headline, so the number can carry the state colour. */
const NUMBER = /([+-]?\d[\d.,]*|[+-]?[٠-٩][٠-٩.,]*)/g;

export interface ProgressLinesProps {
  headlines: ProgressHeadline[];
  className?: string;
}

export default function ProgressLines({ headlines, className }: ProgressLinesProps) {
  const { t, lang } = useLang();

  const fill = (key: string, values: Record<string, string | number>) =>
    t(key).replace(/\{(\w+)\}/g, (whole, name: string) => (
      name in values ? String(values[name]) : whole
    ));

  const valuesFor = (headline: ProgressHeadline): Record<string, string | number> => {
    const values: Record<string, string | number> = { ...headline.values };
    if (headline.muscle) values.muscle = MUSCLE_BY_ID[headline.muscle].label[lang];
    if (typeof values.sets === 'number') values.unit = setsUnit(lang, values.sets);
    if (typeof values.change === 'number') {
      values.change = `${values.change > 0 ? '+' : ''}${values.change}`;
    }
    if (typeof values.days === 'number') values.daysUnit = daysUnit(lang, values.days);
    return values;
  };

  /**
   * The muscle and its number when the row has one; otherwise the row's own sentence. The
   * supporting line belongs to a named muscle, so a row with nothing to report carries none:
   * "nothing was left out" under a caption about the least-worked group would read as a
   * contradiction.
   */
  const rowBody = (headline: ProgressHeadline) => {
    const values = valuesFor(headline);
    const headKey = HEAD_COPY[headline.id];
    const named = Boolean(headKey && headline.muscle);
    // A count of nothing is words, not a digit: Arabic-Indic zero is a dot on the line.
    // `values.sets` has already been formatted; the raw number is the one to test.
    const zeroKey =
      named && headline.values?.sets === 0
        ? headline.id === 'neglected'
          ? 'progress.head.neglectedZero'
          : 'progress.head.focusNextZero'
        : null;
    return {
      head: zeroKey
        ? fill(zeroKey, values)
        : named
          ? fill(headKey as string, values)
          : fill(LINE_COPY[headline.id], values),
      support: named ? t(SUPPORT_COPY[headline.label]) : '',
      named,
    };
  };

  const Chip = ({ headline, tone }: { headline: ProgressHeadline; tone: ProgressHeadline['tone'] }) => (
    <span className={`inline-flex items-center px-1.5 py-0.5 rounded-md border text-[11px] font-bold ${TONE[tone].chip}`}>
      {t(LABEL_COPY[headline.label])}
    </span>
  );

  /** The muscle in white, the number in the state's colour, so the figure reads first. */
  const Headline = ({ text, tone }: { text: string; tone: ProgressHeadline['tone'] }) => {
    const parts = text.split(NUMBER);
    // In Arabic the sentence is one run: isolating each numeral inside an RTL sentence is
    // what moved numbers away from the word they belong to. The colour stays.
    if (lang === 'ar') {
      return (
        <p className="mt-1 text-[15px] font-extrabold leading-tight text-white">
          <bdi>
            {parts.map((part, index) => (
              index % 2 === 1
                ? <span key={index} className={`${TONE[tone].text} tabular-nums`}>{part}</span>
                : <span key={index}>{part}</span>
            ))}
          </bdi>
        </p>
      );
    }
    return (
      <p className="mt-1 text-[15px] font-extrabold leading-tight text-white">
        {parts.map((part, index) => (
          index % 2 === 1
            ? <bdi key={index} dir="ltr" className={`${TONE[tone].text} tabular-nums px-0.5`}>{part}</bdi>
            : <span key={index}>{part}</span>
        ))}
      </p>
    );
  };

    return (
      <div className={`space-y-2 ${className || ''}`} data-testid="progress-lines" data-visible-rows={headlines.length}>
        {headlines.map((headline) => {
          const { head, support, named } = rowBody(headline);
          const { tone, icon: Icon } = rowState(headline, named);
          return (
            <div
              key={headline.label}
              data-testid={`progress-line-${headline.label}`}
              data-tone={tone}
              className={`relative overflow-hidden rounded-2xl border bg-neutral-900/70 ${TONE[tone].card}`}
            >
              <span className={`absolute inset-0 bg-gradient-to-l ${TONE[tone].glow} to-transparent pointer-events-none`} />
              <div className="relative flex items-start gap-2.5 p-3">
                <span className={`shrink-0 w-9 h-9 rounded-xl border border-white/10 bg-black/40 flex items-center justify-center ${TONE[tone].text}`}>
                  <Icon className="w-4 h-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <Chip headline={headline} tone={tone} />
                  <Headline text={head} tone={tone} />
                  {support && (
                    <p className="mt-1 text-[10px] text-neutral-400 leading-snug">{isolateNumbers(support)}</p>
                  )}
                </div>
              </div>
            </div>
          );
        })}
        <p className="text-[10px] text-neutral-500 px-1 leading-snug">{t('progress.linesNote')}</p>
      </div>
    );
}
