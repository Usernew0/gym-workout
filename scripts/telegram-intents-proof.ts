/**
 * Proof for the bot's intent layer.
 *
 * Every message a member can send lands on exactly one intent; anything that does
 * not parse is a menu, never a guess. Run: npx tsx scripts/telegram-intents-proof.ts
 */
import { buildMenuHint, buildReplyKeyboard, parseBotIntent } from '../server/telegramIntents.js';

const cases: { text: string; expect: string }[] = [
  // Buttons, in Arabic and with the letters people actually type
  { text: 'جلسة النهاردة', expect: 'question:today' },
  { text: 'تقدم الأسبوع', expect: 'question:week' },
  { text: 'آخر وزن', expect: 'question:weight' },
  { text: 'ناقص إيه', expect: 'question:remaining' },
  { text: 'ملخص الشهر', expect: 'question:month' },
  { text: 'آخر مرة تمرين', expect: 'question:lastExercise' },
  { text: 'آخر مرة بنش', expect: 'question:lastExercise:بنش' },
  { text: 'آخر مرة في البنش', expect: 'question:lastExercise:البنش' },
  { text: "Today's session", expect: 'question:today' },
  // Old commands keep working, and their buttons are the same commands
  { text: '/workout', expect: 'command:workout' },
  { text: '/pdf 2', expect: 'command:pdf:2' },
  { text: 'PDF', expect: 'command:pdf' },
  { text: 'المية', expect: 'command:water' },
  { text: 'المساعدة', expect: 'command:help' },
  // Logging, the shapes people actually type
  { text: 'بنش 60×8', expect: 'set:بنش:60:8' },
  { text: 'بنش 60 x 8', expect: 'set:بنش:60:8' },
  { text: 'بنش ٦٠×٨', expect: 'set:بنش:60:8' },
  { text: 'بنش 60 كجم × 8', expect: 'set:بنش:60:8:kg' },
  { text: 'incline press 45° 40×10', expect: 'set:incline press 45°:40:10' },
  { text: 'بنش 60 في 8', expect: 'set:بنش:60:8' },
  { text: 'سكوات 100×5 lbs', expect: 'set:سكوات:100:5:lbs' },
  { text: 'ماء 3', expect: 'water:glasses:3' },
  { text: 'ماء 3 لتر', expect: 'water:liters:3' },
  { text: 'مية ٤', expect: 'water:glasses:4' },
  { text: 'وزن 80.5', expect: 'weight:80.5' },
  { text: 'وزن 176 lbs', expect: 'weight:176:lbs' },
  // Nothing it can act on is a menu, never a guess
  { text: 'ازيك', expect: 'menu:unrecognised' },
  { text: 'بنش', expect: 'menu:unrecognised' },
  { text: '', expect: 'menu:empty' },
  { text: '60×8', expect: 'menu:unrecognised' },
];

const describe = (intent: ReturnType<typeof parseBotIntent>): string => {
  switch (intent.kind) {
    case 'question':
      return `question:${intent.id}${intent.exercise ? `:${intent.exercise}` : ''}`;
    case 'command':
      return `command:${intent.command}${intent.args ? `:${intent.args}` : ''}`;
    case 'logSet':
      return `set:${intent.exercise}:${intent.weight}:${intent.reps}${intent.unit ? `:${intent.unit}` : ''}`;
    case 'logWater':
      return intent.liters !== undefined
        ? `water:liters:${intent.liters}`
        : `water:glasses:${intent.glasses}`;
    case 'logWeight':
      return `weight:${intent.value}${intent.unit ? `:${intent.unit}` : ''}`;
    default:
      return `menu:${(intent as any).reason}`;
  }
};

let failures = 0;
for (const c of cases) {
  const got = describe(parseBotIntent(c.text));
  const ok = got === c.expect;
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${JSON.stringify(c.text)} → ${got}${ok ? '' : `   (expected ${c.expect})`}`);
}

const keyboard = buildReplyKeyboard('ar');
console.log('\nkeyboard rows:', keyboard.keyboard.map((r) => r.map((b) => b.text).join(' | ')).join('  /  '));
console.log('menu hint:', buildMenuHint('ar').split('\n')[0]);

console.log(`\n${cases.length - failures}/${cases.length} intents as specified`);
process.exit(failures === 0 ? 0 : 1);
