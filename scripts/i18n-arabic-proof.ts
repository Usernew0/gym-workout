/**
 * Arabic spellings that a quick reader cannot catch.
 *
 * A hamza on the wrong letter turns a word into a different word: الإيحاء means "the suggestion",
 * الإحماء means "the warm-up". Both look plausible on screen, and neither is caught by a compiler or
 * by anyone reading fast. This proof sweeps every Arabic string in the app for the class, and pins
 * the vocabulary where it has bitten before.
 */
import { strings } from '../src/lib/i18n';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) { passed += 1; return; }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};

const arabicTokens = (value: string): string[] => value.match(/[\u0600-\u06FF]+/g) || [];
const allArabic = Object.entries(strings).map(([key, entry]) => ({ key, value: entry.ar || '' }));

// ---------------------------------------------------------------- warm-up, everywhere
const warmupTokens = allArabic.flatMap(({ key, value }) =>
  arabicTokens(value).filter((token) => token.includes('حماء')).map((token) => ({ key, token })));
const ALLOWED_WARMUP = ['إحماء', 'الإحماء', 'والإحماء', 'بإحماء'];
const badWarmup = warmupTokens
  .filter(({ token }) => !ALLOWED_WARMUP.includes(token))
  .map(({ key, token }) => `src/lib/i18n.ts: ${key} reads "${token}"`);
check('the app says الإحماء or إحماء, and never الإيحاء', badWarmup.length === 0, badWarmup);
check('and the sweep actually found the warm-up strings, so a silent empty list cannot pass this',
  warmupTokens.length >= 3, warmupTokens.length);
check('no Arabic string contains the wrong word', allArabic.every(({ value }) => !value.includes('الإيحاء')),
  allArabic.filter(({ value }) => value.includes('الإيحاء'))
    .map(({ key, value }) => `src/lib/i18n.ts: ${key} reads "${value}"`));

// ---------------------------------------------------------------- words whose first letter takes a hamza
const HAMZA_WORDS = [
  'إحماء', 'الإحماء', 'أسبوع', 'أيام', 'أول', 'آخر', 'أكثر', 'أقل', 'أكبر', 'أصغر',
  'إنشاء', 'أداء', 'إرسال', 'إدخال', 'أفضل', 'الآن', 'أثناء', 'أرقام', 'أوزان', 'أهداف', 'إعدادات',
];
/** The same word written with a bare alef, which is the mistake this catches. */
const BARE = (word: string): string => word.replace('أ', 'ا').replace('إ', 'ا').replace('آ', 'ا');
const offenders: string[] = [];
for (const { key, value } of allArabic) {
  for (const token of arabicTokens(value)) {
    const bare = BARE(token);
    for (const correct of HAMZA_WORDS) {
      if (token !== correct && bare === BARE(correct)) {
        offenders.push(`src/lib/i18n.ts: ${key} reads "${token}", which should be "${correct}"`);
      }
    }
  }
}
check('no Arabic string spells a hamza word with a bare alef', offenders.length === 0, offenders);

// ---------------------------------------------------------------- the counts line in particular
const summary = strings['free.summary']?.ar || '';
check('the free-session counts line names the warm-up correctly', summary.includes('الإحماء'), summary);
check('and the streak card does too',
  (strings['streak.warmupsLeftOut']?.ar || '').includes('إحماء'), strings['streak.warmupsLeftOut']?.ar);

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
