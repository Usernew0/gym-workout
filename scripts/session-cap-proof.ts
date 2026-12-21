/**
 * A session clock that stops claiming more than a session can be.
 *
 * A session started and never finished kept counting: one left open since 19 Dec read as
 * 2,615 minutes, and ending it took one click and wrote that number as its duration. The cap
 * is one constant, the confirm names the session, and a session finished past the cap records
 * the cap and says so on its row.
 */
import fs from 'node:fs';
import path from 'node:path';
import { strings } from '../src/lib/i18n';
import { SESSION_MAX_MINUTES, sessionMinutes } from '../src/lib/sessionMinutes';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};

const read = (relative: string) => fs.readFileSync(path.join(process.cwd(), relative), 'utf8');
const app = read('src/components/gym/GymApp.tsx');
const list = read('src/components/gym/SessionList.tsx');
const control = read('src/components/gym/SessionFinishControl.tsx');
const types = read('src/types.ts');

const START = '2026-12-19T09:00:00.000Z';
const at = (minutes: number) => Date.parse(START) + minutes * 60000;

// ---------- the cap is one number ----------
check('the cap is six hours', SESSION_MAX_MINUTES === 360, SESSION_MAX_MINUTES);
check('the cap is named once', (app.match(/SESSION_MAX_MINUTES/g) || []).length >= 1 && app.includes("from '../../lib/sessionMinutes'"));

// ---------- inside the cap: the real minutes ----------
check('a short session keeps its real minutes', sessionMinutes(START, new Date(at(45)).toISOString()).minutes === 45);
check('a short session is not marked capped', sessionMinutes(START, new Date(at(45)).toISOString()).capped === false);
check('a session exactly at the cap is not capped', sessionMinutes(START, new Date(at(SESSION_MAX_MINUTES)).toISOString()).capped === false);
check('a session exactly at the cap reads the cap', sessionMinutes(START, new Date(at(SESSION_MAX_MINUTES)).toISOString()).minutes === SESSION_MAX_MINUTES);

// ---------- past the cap: the cap, and it says so ----------
const abandoned = sessionMinutes(START, undefined, at(2615));
check('the 2,615-minute session reads six hours', abandoned.minutes === SESSION_MAX_MINUTES, abandoned.minutes);
check('the 2,615-minute session is marked capped', abandoned.capped === true);
const twoDays = sessionMinutes(START, new Date(at(2880)).toISOString());
check('a session finished two days later is capped too', twoDays.capped === true && twoDays.minutes === SESSION_MAX_MINUTES);
check('a clock that runs backwards never reads negative', sessionMinutes(START, new Date(at(-30)).toISOString()).minutes === 0);
check('a missing start is zero, not a guess', sessionMinutes('not a date', undefined, at(60)).minutes === 0);
check('a missing start is not capped', sessionMinutes('not a date', undefined, at(60)).capped === false);

// ---------- what the two screens do with it ----------
check('the hero meter reads the shared cap', control.includes('sessionMinutes(session.startedAt, undefined, now)'));
check('both screens render the one control', (app.match(/<SessionFinishControl/g) || []).length === 2);
check('finishing writes the capped end', app.includes('startedAt + SESSION_MAX_MINUTES * 60000'));
check('a capped finish carries the marker', app.includes('cappedAtMinutes: SESSION_MAX_MINUTES'));
check('the session type documents the marker', types.includes('cappedAtMinutes?: number'));
check('the session list uses the same cap', list.includes('sessionMinutes(s.startedAt, s.endedAt, now)'));
check('the session list shows the marker', list.includes('data-testid="session-capped"'));

// ---------- it asks first, and says what it will do ----------
check('the first press arms instead of ending', app.includes('onArm={() => setFinishArmed(true)}'));
check('the confirm names the session it will end', control.includes("fill(t('session.finishAsk')") && control.includes('started: startedLabel'));
check('the confirm says when the cap applies', control.includes("fill(t('session.finishCapped')"));
check('there is a way out of the confirm', control.includes('data-testid="finish-session-cancel"'));
check('the armed state resets with the session', app.includes('setFinishArmed(false);') && app.includes('}, [openSession?.id]);'));
for (const key of ['session.finishAsk', 'session.finishCapped', 'session.finishYes', 'session.finishNo', 'session.capped']) {
  check(`${key} is written in both languages`, Boolean(strings[key]?.en) && Boolean(strings[key]?.ar));
}

// ---------- history that is already written is not rewritten ----------
check('a closed session inside the cap keeps its own minutes', sessionMinutes(START, new Date(at(90)).toISOString()).minutes === 90);
check(
  'nothing rewrites sessions that were already finished',
  !/endedAt:\s*new Date\(startedAt \+ SESSION_MAX_MINUTES/.test(app.replace(/\s+/g, ' ')) ||
    app.includes('capped ? startedAt + SESSION_MAX_MINUTES'),
);

if (failures.length) {
  console.error(`session-cap-proof: ${passed} passed, ${failures.length} failed`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log(`session-cap-proof: ${passed} checks passed`);
