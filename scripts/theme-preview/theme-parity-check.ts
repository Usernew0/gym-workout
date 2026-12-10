/**
 * The theme travels through three lists that have to agree, and the bug this guards
 * against is exactly one of them falling behind:
 *   - the themes the member app knows (src/lib/theme.tsx THEME_IDS)
 *   - the themes the server accepts from a member (api/seo.ts MEMBER_THEME_IDS)
 *   - the settings keys mirrored to members (api/seo.ts and src/lib/firebaseService.ts)
 *
 * Usage: npx tsx scripts/theme-preview/theme-parity-check.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { THEME_IDS } from '../../src/lib/theme';
import { buildPublicSettings } from '../../api/seo';

const root = path.resolve(import.meta.dirname, '../..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

function listAfter(source: string, name: string): string[] {
  // Strip comments first: they contain apostrophes that would read as entries.
  const stripped = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
  const m = stripped.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\]`));
  if (!m) throw new Error(`${name} not found`);
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
}

const server = read('api/seo.ts');
const client = read('src/lib/firebaseService.ts');

const checks: { name: string; ok: boolean; detail: string }[] = [];

const serverThemes = listAfter(server, 'MEMBER_THEME_IDS');
checks.push({
  name: 'server accepts exactly the themes the app knows',
  ok: serverThemes.length === THEME_IDS.length && THEME_IDS.every((t) => serverThemes.includes(t)),
  detail: `app ${THEME_IDS.join(',')} | server ${serverThemes.join(',')}`,
});

const serverKeys = listAfter(server, 'PUBLIC_SETTING_KEYS');
const clientKeys = listAfter(client, 'PUBLIC_SETTING_KEYS');
checks.push({
  name: 'mirror key lists agree (server vs client)',
  ok: serverKeys.join(',') === clientKeys.join(','),
  detail: `server ${serverKeys.join(',')} | client ${clientKeys.join(',')}`,
});

checks.push({
  name: 'mirror carries the default theme',
  ok: serverKeys.includes('defaultTheme') && clientKeys.includes('defaultTheme'),
  detail: 'defaultTheme in both lists',
});

// The admin's theme save is what has to reach the mirror.
const themeMirror = buildPublicSettings({ id: 'appTheme', defaultTheme: 'poster' } as any);
checks.push({
  name: 'saving appTheme mirrors defaultTheme to members',
  ok: themeMirror.defaultTheme === 'poster',
  detail: JSON.stringify(themeMirror),
});

// A theme or SEO save must not speak for the Telegram bot.
checks.push({
  name: 'a theme save leaves the telegram flags alone',
  ok: !('telegramBotConfigured' in themeMirror) && !('telegramEnabled' in themeMirror),
  detail: JSON.stringify(themeMirror),
});

const botMirror = buildPublicSettings({
  id: 'app',
  telegramConfig: { botToken: 'x', enabled: true, notifyWater: false },
} as any);
checks.push({
  name: 'the bot settings document still sets the flags',
  ok: botMirror.telegramBotConfigured === true && botMirror.telegramEnabled === true && botMirror.telegramNotifyWater === false,
  detail: JSON.stringify(botMirror),
});

const bad = checks.filter((c) => !c.ok);
for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}\n      ${c.detail}`);
if (bad.length) {
  console.error(`\n${bad.length} check(s) failed`);
  process.exit(1);
}
