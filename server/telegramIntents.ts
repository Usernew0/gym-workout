/**
 * What a member meant by the message they sent the bot.
 *
 * The chat has two halves: buttons answer questions, free text logs. Every message
 * lands on exactly one intent, and anything that does not parse cleanly becomes
 * `menu` — the bot answers with the buttons rather than guessing, because a wrong
 * number in a training log is worse than no number.
 *
 * Pure on purpose: no Firestore, no network, so the rules can be proved without a
 * bot token.
 */

export type QuestionId = 'today' | 'week' | 'weight' | 'lastExercise' | 'remaining' | 'month';

export type BotIntent =
  | { kind: 'question'; id: QuestionId; exercise?: string }
  | { kind: 'command'; command: string; args: string }
  | { kind: 'logSet'; exercise: string; weight: number; reps: number; unit?: 'kg' | 'lbs' }
  | { kind: 'logWater'; glasses?: number; liters?: number }
  | { kind: 'logWeight'; value: number; unit?: 'kg' | 'lbs' }
  | { kind: 'menu'; reason: 'empty' | 'unrecognised' };

export interface QuestionSpec {
  id: QuestionId;
  /** What the button says. Arabic first: this is the language the member writes in. */
  ar: string;
  en: string;
}

export const QUESTIONS: QuestionSpec[] = [
  { id: 'today', ar: 'جلسة النهاردة', en: "Today's session" },
  { id: 'week', ar: 'تقدم الأسبوع', en: "This week's progress" },
  { id: 'weight', ar: 'آخر وزن', en: 'Latest weight' },
  { id: 'lastExercise', ar: 'آخر مرة تمرين', en: 'Last time for an exercise' },
  { id: 'remaining', ar: 'ناقص إيه', en: 'What is left this week' },
  { id: 'month', ar: 'ملخص الشهر', en: 'Month summary' },
];

/** The commands that keep working exactly as they did, in the same menu. */
export const MENU_COMMANDS: { command: string; ar: string; en: string }[] = [
  { command: 'workout', ar: 'التمرين', en: 'Workout' },
  { command: 'progress', ar: 'التقدم', en: 'Progress' },
  { command: 'water', ar: 'المية', en: 'Water' },
  { command: 'pdf', ar: 'PDF', en: 'PDF' },
  { command: 'excel', ar: 'Excel', en: 'Excel' },
  { command: 'help', ar: 'المساعدة', en: 'Help' },
];

/**
 * One normal form for every comparison: Arabic-Indic digits to Latin, the letters
 * people actually type, no tatweel, single spaces. A label and a typed phrase that
 * differ only in those ways are the same phrase.
 */
export function normalizeIntentText(input: string): string {
  return String(input || '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\u0640/g, '')
    .replace(/[\u0623\u0625\u0622]/g, '\u0627')
    .replace(/\u0649/g, '\u064a')
    .replace(/\u0629/g, '\u0647')
    .replace(/[\u064B-\u0652\u0670]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const WATER_WORDS = ['ماء', 'مياه', 'ميه', 'ميه', 'مية', 'مايه', 'water'];
const WEIGHT_WORDS = ['وزن', 'الوزن', 'وزنى', 'weight'];
const LITER_WORDS = ['لتر', 'لترات', 'لترين', 'l', 'liter', 'liters', 'litre', 'litres'];
const GLASS_WORDS = ['كوب', 'كبايه', 'كبايات', 'اكواب', 'أكواب', 'glass', 'glasses'];
const KG_WORDS = ['كجم', 'كج', 'كيلو', 'kg', 'kgs', 'kilogram', 'kilograms'];
const LB_WORDS = ['رطل', 'lbs', 'lb', 'pound', 'pounds'];

const hasWord = (text: string, words: string[]) => {
  const parts = text.split(/[\s،,]+/);
  return parts.some((p) => words.includes(p));
};

const unitOf = (token: string | undefined): 'kg' | 'lbs' | undefined => {
  if (!token) return undefined;
  const t = normalizeIntentText(token);
  if (KG_WORDS.includes(t)) return 'kg';
  if (LB_WORDS.includes(t)) return 'lbs';
  return undefined;
};

/** The unit word inside a phrase, whichever side of the number it sits on. */
function findUnit(text: string): 'kg' | 'lbs' | undefined {
  for (const part of text.split(/[\s،,]+/)) {
    const unit = unitOf(part);
    if (unit) return unit;
  }
  return undefined;
}

function stripUnitWords(text: string): string {
  return text
    .split(/[\s،,]+/)
    .filter((p) => !KG_WORDS.includes(p) && !LB_WORDS.includes(p))
    .join(' ')
    .trim();
}

const NUM = '(\\d+(?:[.,]\\d+)?)';
const toNumber = (raw: string) => Number(String(raw).replace(',', '.'));

/** «بنش 60×8», «بنش 60 كجم × 8», «incline press 45 60 x 8», «بنش 60 في 8». */
function parseSet(text: string): BotIntent | null {
  const re = new RegExp(`^(.+?)\\s*${NUM}\\s*(?:كجم|كج|كيلو|kg|kgs|lbs|lb|رطل)?\\s*(?:[×xX*]|في|ف)\\s*${NUM}\\s*(?:كجم|كج|كيلو|kg|kgs|lbs|lb|رطل)?$`);
  const m = text.match(re);
  if (!m) return null;
  const exercise = stripUnitWords(m[1].trim());
  // A name, not a fragment of the numbers: «60×8» alone is not a set.
  if (!exercise || !/[\p{L}]/u.test(exercise)) return null;
  const weight = toNumber(m[2]);
  const reps = toNumber(m[3]);
  if (!Number.isFinite(weight) || !Number.isFinite(reps) || reps <= 0) return null;
  return { kind: 'logSet', exercise, weight, reps, unit: findUnit(text) };
}

/** «ماء 3» is three glasses; «ماء 3 لتر» is three litres. */
function parseWater(text: string): BotIntent | null {
  const first = text.split(' ')[0];
  if (!WATER_WORDS.includes(first)) return null;
  const m = text.match(new RegExp(`${NUM}`));
  if (!m) return { kind: 'logWater' };
  const value = toNumber(m[1]);
  if (!Number.isFinite(value) || value < 0) return null;
  const liters = hasWord(text, LITER_WORDS);
  const glasses = hasWord(text, GLASS_WORDS);
  if (liters) return { kind: 'logWater', liters: value };
  if (glasses) return { kind: 'logWater', glasses: value };
  return { kind: 'logWater', glasses: value };
}

/** «وزن 80.5», «وزن 80.5 كجم», «weight 176 lbs». */
function parseWeight(text: string): BotIntent | null {
  const first = text.split(' ')[0];
  if (!WEIGHT_WORDS.includes(first)) return null;
  const m = text.match(new RegExp(`${NUM}`));
  if (!m) return null;
  const value = toNumber(m[1]);
  if (!Number.isFinite(value) || value <= 0) return null;
  return { kind: 'logWeight', value, unit: findUnit(text) };
}

function matchQuestion(text: string): QuestionId | null {
  for (const q of QUESTIONS) {
    if (normalizeIntentText(q.ar) === text || normalizeIntentText(q.en) === text) return q.id;
  }
  // «آخر مرة بنش» and «آخر مرة في البنش»: the button plus the exercise it is about.
  const lastPrefix = normalizeIntentText('آخر مرة');
  if (text.startsWith(lastPrefix) && text.length > lastPrefix.length) {
    return 'lastExercise';
  }
  return null;
}

const GENERIC_EXERCISE_WORDS = ['تمرين', 'التمرين', 'تمارين', 'exercise', 'exercises', 'movement'];

function exerciseAfterLastPrefix(text: string): string | undefined {
  const prefix = normalizeIntentText('آخر مرة');
  if (!text.startsWith(prefix)) return undefined;
  const rest = text
    .slice(prefix.length)
    .trim()
    .replace(/^(في|عن|ل)\s+/, '')
    .trim();
  // «آخر مرة تمرين» is the button on its own: ask which exercise, do not take the word.
  if (!rest || GENERIC_EXERCISE_WORDS.includes(rest)) return undefined;
  return rest;
}

function matchCommand(text: string): BotIntent | null {
  if (!text.startsWith('/')) return null;
  const [first, ...rest] = text.split(' ');
  const command = first.replace(/^\/+/, '').split('@')[0].trim();
  if (!command) return null;
  return { kind: 'command', command, args: rest.join(' ').trim() };
}

function matchMenuCommand(text: string): BotIntent | null {
  for (const entry of MENU_COMMANDS) {
    const labels = [normalizeIntentText(entry.ar), normalizeIntentText(entry.en)];
    if (labels.includes(text)) return { kind: 'command', command: entry.command, args: '' };
  }
  return null;
}

/**
 * The one entry point. Order matters: an explicit command wins, then a button, then
 * a log, then nothing — and "nothing" is a menu, never a guess.
 */
export function parseBotIntent(rawText: string): BotIntent {
  const text = normalizeIntentText(rawText);
  if (!text) return { kind: 'menu', reason: 'empty' };

  const command = matchCommand(text);
  if (command) return command;

  const menuCommand = matchMenuCommand(text);
  if (menuCommand) return menuCommand;

  const question = matchQuestion(text);
  if (question) {
    return question === 'lastExercise'
      ? { kind: 'question', id: 'lastExercise', exercise: exerciseAfterLastPrefix(text) }
      : { kind: 'question', id: question };
  }

  return parseSet(text) || parseWater(text) || parseWeight(text) || { kind: 'menu', reason: 'unrecognised' };
}

/** The keyboard Telegram shows under the chat: questions first, then the old commands. */
export function buildReplyKeyboard(lang: 'ar' | 'en' = 'ar'): {
  keyboard: { text: string }[][];
  resize_keyboard: boolean;
  is_persistent: boolean;
  input_field_placeholder?: string;
} {
  const row = (items: string[]) => items.map((text) => ({ text }));
  const q = (id: QuestionId) => {
    const spec = QUESTIONS.find((s) => s.id === id)!;
    return lang === 'ar' ? spec.ar : spec.en;
  };
  const c = (command: string) => {
    const spec = MENU_COMMANDS.find((m) => m.command === command)!;
    return lang === 'ar' ? spec.ar : spec.en;
  };
  return {
    keyboard: [
      row([q('today'), q('week')]),
      row([q('weight'), q('lastExercise')]),
      row([q('remaining'), q('month')]),
      row([c('workout'), c('progress'), c('water')]),
      row([c('pdf'), c('excel'), c('help')]),
    ],
    resize_keyboard: true,
    is_persistent: true,
    input_field_placeholder: lang === 'ar' ? 'اكتب مجموعة: بنش 60×8' : 'Log a set: bench 60x8',
  };
}

/** What the bot says when it does not understand: the menu, and how logging looks. */
export function buildMenuHint(lang: 'ar' | 'en' = 'ar'): string {
  return lang === 'ar'
    ? 'مش فاهم الرسالة دي. اختار من الأزرار تحت 👇\n\n' +
        'للتسجيل اكتب: <code>بنش 60×8</code> · <code>ماء 3</code> · <code>وزن 80.5</code>'
    : 'I did not understand that. Pick one of the buttons below 👇\n\n' +
        'To log: <code>bench 60x8</code> · <code>water 3</code> · <code>weight 80.5</code>';
}
