# Gym Workout

A single-page gym console for one coach and their members: workout plans, sheet
import, set logging, body-weight and water tracking, Telegram notifications, and an
admin panel for accounts, database copy and security.

Live: https://e-gymworkout.vercel.app

## Stack

- React 19 + TypeScript + Vite, Tailwind, motion, lucide icons.
- `server.ts` (Express) serves the built app and the API; Vercel routes `/api/*` to
  the functions in `api/` and everything else to `api/seo.ts`, which renders the
  HTML shell with the SEO settings written in.
- Firebase: Firestore is the primary store, Firebase custom tokens carry
  `{ u: username, role }` claims for the server.
- Supabase: a mirror of the same five tables, used for SQL queries, the admin copy
  panel and the test target.
- Telegram bot: rest-timer and water reminders, PDF/XLSX delivery, admin diagnostics.

## Data model

Firestore collections and their Supabase mirrors (`supabase_schema.sql`):

| Table | Holds |
| --- | --- |
| `user_accounts` / `userAccounts` | Member accounts: username, password hash, role, gender, weight unit, 2FA, Telegram fields, water and body-weight history, rest-timer prefs, visible tabs, this member's website background (`websiteBackground`: compressed data URL plus dim percent), this member's own theme (`theme`) |
| `profiles` | Display name per username, written by a trigger from `user_accounts` |
| `admin_settings` / `adminSettings` | Panel password, security config (max attempts, lockout seconds, login lockout seconds), SEO settings, copy-target records, snapshot and run records |
| `workout_plans` / `workoutPlans` | One plan per member: exercises with sets, reps, RPE/RIR, weight unit, week notes, logs, owner username |
| `activity_logs` / `activityLogs` | Audit trail of logins, admin changes, security events |
| `test_cases` / `testCases` | The admin panel's test-case checklist: area, title, steps, expected result, priority, status, note, who marked it and when. Firestore primary; Firebase copy targets use the same collection. Before copying to Supabase, apply `supabase_test_cases_migration.sql` on the destination |
| `user_secrets` (Supabase only) | Password hashes and 2FA material, read and written through the service role. Copied to a Supabase target's table or, for a Firebase target, to a top-level `user_secrets` collection written with the admin SDK; a secret value never reaches a page |
| `publicSettings/app` | The member-safe slice of settings (favicon, image, dim percent, auto-logout, Telegram flags, the gym's default member theme `defaultTheme`) |

Rules: `firestore.rules` is the ruleset to publish, `firestore.rules.phase2` is the
same ruleset kept as the phase-2 record.

## API

- `POST /api/auth/{login,verify-2fa,2fa-setup,change-password,logout-all,password-reset-request}`, `GET|POST /api/auth/session`
- `/api/supabase` read and write proxy (server holds the service key). An anonymous
  `GET ?action=status` answers `{ configured: boolean }` only; every other call needs a
  signed-in token
- `/api/admin/{account-save,account-delete,account-list,settings/save,settings/delete}` (a member may only call `account-save` for their own document, and only with the member-writable fields: profile, Telegram, water, body weight, rest timer, background, visible tabs, theme)
- `/api/telegram/*` send, test, senders, webhook set/info/delete, commands sync
- `/api/rest-timer/{schedule,cancel}`
- `/api/seo` SEO settings plus the HTML shell, and the admin/member actions behind
  `?action=`: `activity-log-create` (a member may only append entries under their own
  username), `activity-log-list` (admin), `test-case-list`, `test-case-save`,
  `test-case-delete`, `test-case-quick-check`, `test-case-suggestions` and
  `test-case-approve-suggestion` (all admin only), plus the existing
  account and settings actions
- `/api/health`

Removed: `/api/water-intake/{sync,mark-sent}`, `/api/upload-audio` and
`/api/profile/background`. Nothing in the app called them; water intake is saved
through the account document and the background image through `/api/admin/account-save`.

## Screens

- **Login**: username/password, optional TOTP or backup code, forgot-password request.
- **Member app**: dashboard (plan, adherence, water), workouts with set logging and
  rest timer, body-weight tracker, sheet upload, progress trends and session history,
  profile.
- **Admin panel**: member accounts, plan editor and sheet assignment, coach adherence,
  Telegram hub, database diagnostics, Supabase/SQL schema script, database copy panel
  (targets, dry run, copy, snapshots, runs, and a `?` hint on each card that explains the
  controls in Arabic and English), test cases, SEO settings, security logs.
- **Phone admin navigation**: the Sections button lives in the header next to the
  other controls, not over the scrolling page. It opens the section drawer and
  leaves the case actions and expanded text clear at 348px and 390px.
- **Test cases**: one admin-only panel section for the bilingual manual checklist,
  suggested cases and automated report. `server/testCaseSeeds.json` contains the
  127 bilingual starter cases; all begin untested. The separate browser-checked tag denotes
  specific flows observed in the earlier audit, not a current pass. Seed setup
  runs once and does not recreate cases an admin deletes. Deletion requires a
  second in-panel confirmation. The browser does not
  persist case data locally. Exercise destructive scenarios only in staging
  with disposable data. See [QA coverage and release notes](docs/qa-coverage.md)
  for the member-screen, endpoint-role, storage and snapshot test matrices.
- **Suggested cases**: exact matching of supported action keys against case
  coverage, one suggestion per unmatched key in the latest 200 activity entries.
  The admin sees the action, most recent time and audit actor label, never the
  free-text activity details. The queue cannot discover actions the app does
  not log. Review only opens a draft; the admin must supply steps and an expected
  result, then explicitly approve it before the server inserts a case.
- **Quick check**: a single timed report with Pass, Warning and Fail, plus text
  download. The browser checks the current viewport and fixed header, data shape,
  a file read and TOTP fixture. It does not send notifications or claim delivery.
  The server checks a disposable Firestore record, required Supabase tables,
  a disposable activity entry, synthetic session signing, Telegram configuration,
  and the production entry asset. It does not check real member login, exercise
  an attack, or send a Telegram message.
- **Language**: Arabic and English throughout, `src/lib/i18n.ts`, Arabic is RTL.
- **Phone keyboard**: `src/hooks/useMobileKeyboard.ts` publishes the keyboard height as
  `--kb-inset` and scrolls the focused field above it, clear of the sticky header and the
  bottom nav (`data-kb-occluder`). The member shell shortens by that inset; the login page
  reserves it as bottom padding. Works the same in Arabic RTL.
- **Dashboard hero**: opens on the week the member last trained in (highest week
  with a completed exercise, a logged set or a session; week 1 for a fresh plan) and
  selects the day the plan's own order puts next after the last day he finished, so
  finishing Torso A lands on Limbs A. A day that is only half done comes back as
  itself; a finished last day moves to the next week's first day. The week comes from
  `lastUsedWeekOf()`, the day from `nextDayOf()` in `src/components/gym/GymApp.tsx`.
  That day is the app's `selectedDayFilter`, not just a label: the hero's day chips,
  the workouts tab and "Start today's workout" all read it. "All Days" stays a real
  choice in the picker (the hero then shows the plan title and every exercise), and
  Start from there still binds to the next day.
- **Session list on Progress**: `src/components/gym/SessionList.tsx` reads `plan.sessions`
  newest first and shows each session's date, duration, day and week, plus the plan's
  session count and total finished minutes. A session still running shows its live
  duration and `In progress`. Sessions saved before the day was recorded show their week
  and date with `Day not recorded` and a note under the list; nothing is back-filled.
  `startSession(week, day)` in `GymApp.tsx` is what writes `day`; a start with no day
  chosen (the workouts tab while All Days is picked) writes an empty string. Each row has
  an edit control (date and duration, written back through `patchWorkoutPlanFields`; the
  day is never touched) and a delete control that asks in the row before it removes the
  session from the plan.
- **Set logging card on a phone**: the card runs the full width of the screen and its
  expanded body starts at the card's own padding instead of beside the done-checkbox,
  so the set row has the width it needs. The per-set RIR column only appears when the
  sheet carries a different RIR per set; when it only repeats the exercise target, the
  `RIR` chip in the card head says it and the column stays out of the row.
- **Set logging**: weight and reps of a set are written together by
  `src/lib/setSaveQueue.ts`: one debounced write per exercise, flushed on blur, on leaving
  the exercise/tab/week and when the app is hidden. The exercise card shows Not saved yet /
  Saving / Saved. Proof: `npx tsx scripts/autosave-proof.ts`.

## Development

```bash
npm install
npm run dev      # tsx server.ts
npm run lint     # tsc --noEmit
npm run build    # vite build + esbuild server bundle
npm start        # node dist/server.cjs
```

Server environment: Firebase service account, `SESSION_SECRET`, `SUPABASE_URL`,
Supabase service key, Telegram bot token, and `DB_COPY_KEY` for the copy panel.

## Conventions

- Every string shown to a person goes through `t()` in `src/lib/i18n.ts` with an
  English and an Arabic entry.
- Writes go through the server routes, never straight from the browser to a
  privileged key.
- `window.confirm` is blocked for synthetic clicks in this panel; use the in-panel
  two-step confirmations.

## Themes

Members pick one of five looks in Profile; the admin panel sets the default for
new members. The default is `volt`.

| Theme | Look |
| --- | --- |
| `current` | The original console look, kept as the structural baseline |
| `volt` | Near-black grey, lime accent, Kufi headings, condensed numbers, colour strip on each card |
| `calm` | Light blue-grey gradient, translucent cards, indigo and mint, pill buttons, floating nav |
| `scoreboard` | White paper, 2px ink rules, hard offset shadows, no radius, one orange accent |
| `poster` | Full-bleed flat bands (yellow, blue, pink, ink), no cards, poster-scale numbers |

How it works:

- `src/lib/theme.tsx` decides the active theme and puts `data-theme` on `<html>`.
  Resolution order: the theme saved on this device for that account
  (`localStorage`, key `gym_theme_v1:<username>`), then `theme` on the member's own
  account document (the only document a member may write), then the gym default.
  The gym default is `defaultTheme` on `adminSettings/appTheme`, which a member may not
  read, so the server mirrors it into the member-readable `publicSettings/app`
  document, and that mirror is the settings array a member's shell receives. Saving the
  setting in the admin panel rewrites the mirror, and the app shell path re-mirrors a
  default that was chosen before the mirror carried the key.
- `src/styles/themes.css` paints every theme by redefining the Tailwind theme
  variables (`--color-*`, `--radius-*`, fonts) scoped to `[data-theme='...']`, plus
  a small set of component rules for what variables cannot express (scoreboard's
  hard shadows, calm's floating nav, poster's bands). Markup is not duplicated per
  theme; `current` defines no colours, so it cannot drift from the original.
- Fonts are self-hosted woff2 in `public/fonts` (Arabic and Latin subsets, OFL
  licence next to each family), declared in `src/styles/fonts.css`, preloaded for
  the primary Arabic family. No Google Fonts request at runtime.
- `data-primary="true"` marks the one primary action on a screen. Scoreboard paints
  only that control and the live number in orange; poster keeps one accent per band.
- `scripts/theme-preview/` is a dev-only screenshot harness: it mounts the member
  screens against stub services so a theme can be shot in Arabic and English at
  phone and desktop widths without a backend.

## Security

- **Sessions.** The token carries the account's token version (`tv`) next to
  `{ u, role }`. Every authenticated request compares it with the stored version
  (`server/accountStore.ts` → `readAccountSecurity`, cached 20s). Changing a password,
  an admin disabling an account, or "sign out everywhere" (`/api/auth/logout-all`)
  bumps the version, so tokens issued before it stop working immediately. The 7-day
  renewal window is unchanged.
- **Login throttling.** Failed attempts are counted in the database
  (`server/loginThrottle.ts`), keyed by normalized username and by client IP over a
  sliding 15-minute window, so a restart no longer clears them. The Telegram
  wrong-password alert still fires, at most once per account per 15 minutes.
- **Secrets.** 2FA secrets, backup-code hashes and the password hash live in the
  `user_secrets` table (see `supabase_rls_migration.sql`) once that migration has been
  applied; until then `server/secretStore.ts` reads and writes the legacy
  `user_accounts` fields. The server never returns a secret to the browser, and never
  writes one into the member-readable account document.
- **Activity log.** Written and read only through the server (`server/activityLog.ts`
  over Supabase, with the Firestore mirror), so entries can't be forged from the
  browser: `firestore.rules` sets `activityLogs` create to false.
- **Telegram chat.** `server/telegramChat.ts` resolves the chat from the caller's own
  linked account for members; a `chatId` in the request body is honoured only for an
  admin, and an empty allowlist denies everyone.
- **Rate limits.** `server/apiRateLimit.ts` keeps one limiter with buckets: auth 30 per
  5 min per identity, data 240, Telegram 90, admin 120.
- **Usernames.** Compared by equality on a normalized column; `%` and `_` are escaped
  before any `ilike`.
- The captured Telegram sender cache is written to `.data/telegram_senders.json`
  (gitignored), not into `public/`.
