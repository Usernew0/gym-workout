# Changelog

## Unreleased
- A session on Progress can be corrected or removed from the row itself. Edit opens the
  row's date and duration: the date keeps the clock time the session was started at, and
  the duration sets its end, so a session recorded on the wrong day or with a wrong length
  can be fixed. Delete asks inside the row first, with the plan's totals in the sentence,
  and only writes when the second button is pressed. Both write through
  `patchWorkoutPlanFields` to the same `workoutPlans` document the list reads, so the
  count, the finished total and the running session follow immediately, and a failed write
  keeps the row open with the reason instead of closing as if it had saved. An edit never
  touches `day`, so a session written before days were recorded still reads "Day not
  recorded"; a session still running has no duration field, only its date, and says why.
- Bottom nav labels fit at 348 and 390 in every theme. The shipped bar's labels were
  12px with letter-spacing in a six-column grid, so "My Workouts" and "Body Weight" ran
  into the tab next to them and were clipped; each theme's label now comes from
  `.th-nav-label`, which wraps inside its own cell (`display: block`, `max-width: 100%`,
  `min-width: 0` on the button) instead of overflowing it. The classic bar uses that
  label at 10px, scoreboard drops to 8px with tighter tracking, and calm, whose rail and
  floating pill inset its cells the most, uses 9px and gives its own margins back below
  380 so "Dashboard" stays on one line.
- The Progress screen lists the member's timed sessions: one row per session with its
  date, how long it ran, the day it trained and the week, newest first, under the plan's
  count and total finished time. Start now records the day on the session itself
  (`WorkoutSession.day`): the day the hero is pointing at, or the day picked on the
  Workouts tab, and an empty string when it was started on All Days. Sessions written
  before this keep their week and date and read "Day not recorded", with one line under
  the list saying so, instead of a guessed day. A session with no end yet shows how long
  it has been running and says it is in progress; the count ticks every 30 seconds while
  the screen is open. The date is split into day-month and year so the Arabic date keeps
  its gap (the RTL `unicode-bidi: plaintext` in `src/index.css` reversed a single mixed
  run), and the week label is its own element with the number as `bdi dir="ltr"`.
- Default member theme now reaches members. The admin panel saves it as
  `adminSettings/appTheme`, a collection members cannot read, and the member mirror
  (`publicSettings/app`) did not carry the value, so every member without their own pick
  fell back to the hardcoded `volt`. The mirror now carries `defaultTheme`, the hook reads
  it from the mirror, and it re-resolves when the settings arrive instead of keeping the
  first paint's fallback. The app shell path also re-mirrors a default chosen before the
  key existed, so no admin save is needed to make an existing pick take effect.
- A member's own theme pick now follows the account: it is written to `theme` on their
  own `userAccounts` document through `/api/admin/account-save` (previously it went to
  `adminSettings`, which answered a member with `Forbidden`, so only that one device
  remembered it). The profile line reports the real outcome: saved to the account, still
  saving, or this device only.
- A settings save no longer resets the member mirror's Telegram flags: only the document
  that carries `telegramConfig` speaks for them.
- Dashboard hero follows the member instead of the calendar: it opens on the week he
  last trained and points at the next day in the plan's own order (Torso A finished
  points at Limbs A), derived from progress, logs and sessions rather than a fixed slot.
  The resolved day is the app's selected day, so the hero's chips, the workouts tab and
  "Start today's workout" agree with it; All Days stays a choice in the picker.
- Picking a day in that row no longer closes it. Each chip click collapsed the row, so
  choosing All Days left the hero on the plan title with the picker gone; the row now
  stays open with the active day highlighted, and Change day still collapses it.
- The set-logging card is full width on a phone and its expanded body no longer sits
  beside the done-checkbox; the set row uses that width, and the per-set RIR column only
  renders when the sheet gives per-set values instead of repeating the exercise target.
- Per-user website background: the image is saved on the member's own `userAccounts` document (`websiteBackground`) instead of `adminSettings`, which is admin-only and answered a member's upload with `Forbidden`. The member branch of `/api/admin/account-save` validates the data URL, its size and the dim percent, and checks the target document belongs to the caller. The dim slider and Remove go through the same path, and the background hydrates from the account document on any device. The preview harness now mirrors the server's refusal (`scripts/theme-preview/mocks/syncService.ts`) and `scripts/theme-preview/bg-upload-proof.mjs` drives upload, dim and remove on the real Profile screen.
- Arabic pass over the member and admin surfaces: labels, tooltips, login errors, sheet column hints, server error messages.
- Sheet parser: Arabic plural headers (التمارين، التكرارات، الملاحظات) are recognized; an explicit Notes column now wins over a generic Rest/Tempo column.
- Export round-trip: the app's own analytics, set-by-set log, summary and template sheets are skipped on import, so re-importing an exported file no longer adds junk exercises.
- One shared column contract for exports (`src/lib/exportContract.ts`); the XLSX plan headers are built from it.
- Dev-only Firestore emulator hook plus an end-to-end import test that runs against it.

## Earlier
- Arabic console work across the admin panel, plan editor, member view and sheet uploader.
- Removal of the previous project's leftovers (couple-scoped columns, dead endpoints, dead i18n keys).
- Repo docs rewritten for this project.
