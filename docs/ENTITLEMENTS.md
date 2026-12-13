# Packages & entitlements

What a member's package opens, and where that decision is enforced.

## The model

`src/lib/entitlements.ts` is pure (no Firebase, no DOM). Everything else calls it.

A package decides five things:

| Field | Meaning |
| --- | --- |
| `charts` | which charts: `volume` (weekly volume) and/or `topSet` (top set per week), plus an optional fixed count |
| `themes` | `all`, or a list of theme ids |
| `bot.enabled` | whether the bot sends this member any member data |
| `bot.commands` | which of `/workout /progress /pdf /excel /water` are allowed |
| `bot.dailyMessages` | replies per member per UTC day; `null` = no cap |
| `bot.dataScope` | `full`, or `summary` (counts and completion only) |
| `bot.memberSend` | whether the member may send a message from the app, and how many per day |
| `bot.notifications` | bot pushes: `water` reminders, `workout` reminders |
| `anatomy` | the body map: switch + a fixed cap on regions |
| `reference` | the exercise reference: switch + fixed caps on regions, exercises per muscle, videos per exercise |

Resolution order, highest first:

1. an individual exception on that member
2. the package the member is assigned
3. the default package

The **global hard disable** is not a layer in that order. It is applied after
resolution as a veto: if the admin closed a feature globally, no package and no
individual exception opens it.

A member with no assignment resolves to the built-in `legacy_full` package, which
grants exactly what the app did before packages existed. That is how existing
members keep their experience; it is also what the resolver returns if the config
document cannot be read.

## Where it is stored

| What | Where | Who writes |
| --- | --- | --- |
| packages, default, vetoes, assignments | `adminSettings/entitlements` | the server only (`/api/admin/entitlements`) |
| daily reply counter | `entitlementUsage/{username}_{YYYY-MM-DD}` | the server only |

The browser never reads the config and never writes it. A member editing their own
account document cannot open anything, because the resolver only reads the two
server-owned documents above.

## Enforcement

Server, always:

- `server/telegramBotEngine.ts` gates every command after the whitelist and account
  link, before any plan data is read into a reply. `/pdf` and `/excel` are refused
  before the file is built. `/id`, `/status`, `/help`, `/start` are free: they carry
  no member data.
- The daily counter is taken in the same call as the gate, inside one Firestore
  transaction (`reserveUsage`), so two commands arriving together cannot both pass
  the last slot and a retried Telegram update is not charged twice (updates are
  deduped by `update_id` before the engine runs).
- `GET /api/entitlements/me` returns the member's own resolved answer.
  `GET/POST /api/admin/entitlements` are admin-only.

Browser, presentation only:

- the Progress tab shows a locked card instead of the charts;
- the theme picker offers only the themes the package opens, and a theme the package
  does not include is clamped to the gym default **for display**; the member's saved
  pick stays on their account and comes back if the package changes;
- the Profile tab shows the member's package.

Hiding a control in the browser is convenience, never the lock. The theme is CSS, so
a theme is a presentation choice by nature: nothing server-side reads it.

## Read contract for the anatomy / reference workstream

`src/lib/entitlements.ts` is the only file to read. Do not edit it: the package side
owns it, and the resolver is shared with the bot and the admin panel.

```ts
// From useMemberEntitlements(username) in the browser, or
// resolveMemberEntitlements(username) on the server. Same object.
entitlements.anatomy: {
  enabled: boolean;            // independent switch, not tied to charts
  maxRegions: number | null;   // null = unlimited, 0 = none, n = that many regions
  source: 'default' | 'package' | 'override' | 'global';
}
entitlements.reference: {
  enabled: boolean;            // independent switch, not tied to anatomy or charts
  maxRegions: number | null;            // regions listed in the reference
  maxExercisesPerMuscle: number | null; // exercises listed per muscle
  maxVideosPerExercise: number | null;  // videos listed per exercise
  source: 'default' | 'package' | 'override' | 'global';
}
```

Semantics, agreed with the anatomy model:

- `null` = unlimited, `0` = none, a finite integer = a fixed subset of that size.
- These are counts of **what is listed**, not a meter. There is no view counter and
  nothing is spent by opening, refreshing or navigating. Do not add one.
- The subset is chosen by the consumer in its own stable order (for example the
  region order the anatomy model already has). The package side only supplies the
  count, so the same member always sees the same subset. Charts and themes apply
  their own fixed count in `CHART_IDS` / `ALL_THEMES` order, which is the same idea.
- `enabled: false` means the surface is closed: show the same kind of closed state
  the Progress tab uses for charts (`data-testid="charts-locked"`), not an empty map.
- Precedence is the same as every other feature: individual exception > package >
  default package, then the global hard disable as a veto. `source` tells you which
  one answered, which is useful for copy such as "ask your coach".
- Back-compatible defaults: a package saved before these fields existed normalizes
  to `anatomy.enabled = false` and `reference.enabled = false` (explicit opt-in), while
  a member with **no assignment** resolves to `legacy_full`, which opens both with no
  caps. So existing members keep full access and no package silently gains a surface.
- Nothing in this slice renders anatomy or reference UI. The fields are inert until
  the Progress-tab diff reads them.

Shared files between the two workstreams: `src/lib/entitlements.ts` (model, resolver,
normalizers) and `src/lib/entitlementsClient.ts` (the browser hook). The package UI
(`src/components/admin/EntitlementPackagesPanel.tsx`, `AdminPackagesSection.tsx`) and
the server gates are package-side and do not need changes from the anatomy side.

## Telegram sends and notifications

`/api/telegram/send` carries a `kind`, and `server/telegramSendPolicy.ts` decides:

The right to send and the data projection are separate things:

- **right to send** = `bot.memberSend` (+ its daily cap), `bot.commands`,
  `bot.notifications.*`, `bot.enabled`. These decide whether anything leaves the
  account at all.
- **data projection** = `bot.dataScope`. It decides how much detail a reply carries,
  and it never grants or removes the right to send.

| kind | gated by | notes |
| --- | --- | --- |
| `member` | `bot.memberSend` + its daily cap | the member-send counter is separate from the reply counter |
| `water` | the right to send, then `bot.notifications.water` | the category can only narrow |
| `workout` | the right to send, then `bot.notifications.workout` | the category can only narrow |
| `security` | not a client category | a client that names `security` is read as `member` and pays the member gate |

Account and security notices are composed and sent by the server from the event
itself (`server/authService` `securityAlert`, e.g. a password change), so they are
delivered on every package and no request can claim that category for itself. The
recipient is always server-owned: `resolveTelegramChat` sends a member's message to
the chat the admin linked to that member's username and ignores any chat id in the
body; only an admin may name a chat, and only from the allowlist.

Admins are never gated on this route (panel test sends and broadcasts are
operations, not member traffic). The policy decides yes or no only; it never
changes, adds or widens the text being sent.

## Not covered by this slice

- `/api/telegram/send-document` (admin only) is not gated.
- Bot-initiated notifications the server schedules itself (outside this route) are
  not gated yet.
- No billing, no pricing, no payment.

## Admin panel

Admin Panel → **الباقات والصلاحيات** (`src/components/admin/AdminPackagesSection.tsx`
loads and saves; `EntitlementPackagesPanel.tsx` is the screen and takes props only,
so the screenshot harness can render the shipped markup).

## Subscription dates

An assignment carries two optional dates, `startsAt` and `expiresAt`, set from the
member card in the panel (two date fields under the package picker).

- The end date is stored at the end of that day in UTC, so "ends on the 20th" covers the
  20th instead of cutting the member off at midnight before their last day.
- **Expiry is calculated on read.** An assignment whose end date has passed stops
  applying: the member falls back to the default package, and the assignment's overrides
  stop with it. There is no job that switches accounts off, so nothing can be missed.
- Nothing is deleted on expiry. The member keeps their history, and the resolved answer
  carries `subscription: { startsAt, expiresAt, expired, daysLeft }` so a screen can say
  when a package ends instead of guessing.
- The start date is shown in the panel and the review screen, and never changes what the
  member gets: a future start does not withhold a package.
### An exception's own end date

An override may carry its own `expiresAt`, set from the same member card ("Exception
ends (optional)", under the package dates).

- It ends the exception only. The member keeps the package: nothing about the
  subscription moves, and the assignment's own end date is untouched.
- Expiry is calculated on read, like the subscription's, so there is no job to miss.
  After that date the resolver answers as if there were no exception at all, and every
  `source` falls back to `package`.
- An exception is a bend of a package, not a package. It cannot outlive the subscription
  it sits on: once the subscription ends, the exception ends with it, whatever date the
  exception carries.
- A date on its own is not an exception. `overrideFieldKeys` leaves the date out, so a
  member whose override sets nothing but a date is not listed in the override log and
  does not count as an override in the ledger.
- The resolved answer carries `overrides: { active, expiresAt, expired, daysLeft }`,
  apart from `subscription`, because the two end for different reasons and an admin has
  to be able to say which one ended. The review screen puts an exception that reached its
  date in the "no longer in force" list with its own sentence, not the subscription's.
- The change trail names it `overrideExpiresAt`, so a line can never be mistaken for the
  subscription's end date.

## The admin review screen

Admin Panel → الباقات والصلاحيات → below the panel, `EntitlementReviewPanel`. It is
read-only: no switch, no field and no button that saves, and no request of its own
(`scripts/entitlements-review.ts` asserts that from the source).

| Section | What it answers | Where the answer comes from |
| --- | --- | --- |
| Subscriptions running out | who has an end date, soonest first, including the ones that already ran out and are on the default package now | `buildExpiringRows` over the config |
| Override log | which exceptions are in force today, which ones stopped when a subscription ended or when their own end date passed, and what an admin changed with the value before it | `buildOverrideRows` + the entitlement lines in `activityLogs` |
| Preview as member | one member's resolved package, surface by surface, with the layer that answered (exception, package, default, or the global veto) | `resolveEntitlements`, the same function the member's screens and the bot call |

The preview passes the same clock as the resolver, so "this subscription ended" in the
panel and "the default package" in the member's screens are one answer, not two. Nothing
in the preview is stored or cached: it is computed from the config that was just read.

## The change trail

Every save from the panel writes one `activityLogs` entry per changed member, plus one
for the package list itself:

| action | when |
| --- | --- |
| `entitlement.assign` | a member's package, dates or overrides changed |
| `entitlement.remove` | a member's assignment was cleared |
| `entitlement.packages` | a package, the default package, or the global veto list changed |

The entry's `details` is JSON: `{ "member": "hassan", "changes": [{ "field": "chartsMax",
"before": "no cap", "after": "1" }] }`. `before` is what the stored config said a moment
before the save, which is the only place that value exists: a config only ever holds the
current answer. A save that changes nothing writes nothing, and a failed audit write is
logged but does not fail the save the admin already made.

## Verification

```
npx tsc --noEmit -p tsconfig.json
npx tsx scripts/entitlements-matrix.ts      # 210 checks
npx tsx scripts/entitlements-review.ts      # 68 checks: dates, expiry, the log, the preview
```

### The storage paths, against a real Firestore

Every storage path above was proven against in-memory stores first, because a live
project was out of scope. `scripts/firestore-emulator-proof.ts` closes that gap without
touching a live project: it runs the same `getAdminDb()` handle, the same transaction and
the same reads against the Firestore emulator, and checks the round trip a member and an
admin actually make.

```
# a Firestore emulator on 8090 (firebase-tools needs a JDK 21+)
FIRESTORE_EMULATOR_HOST=127.0.0.1:8090 GCLOUD_PROJECT=demo-instinct \
FIREBASE_SERVICE_ACCOUNT_JSON="$(cat /path/outside/the/tree/sa.json)" \
npx tsx scripts/firestore-emulator-proof.ts      # 21 checks
```

It saves measurements through the real account-save handler and reads the document back,
reloads with a save that omits them and checks they are untouched, renews one subscription
through the ledger route and re-reads the config, and confirms the change left an activity
document. With no emulator listening it says so and exits 0.

The service account for that run is a throwaway key generated locally for the emulator,
which ignores it: it lives outside the repository, is never committed or written into a
fixture, and is deleted when the run ends.

The matrix covers the resolution order, the veto, deleted-package fallback,
malformed-config safety, command aliases, the daily counter (including a burst of
concurrent commands), per-chart allowlists and fixed counts, member sends and their
cap, notification categories, the security exemption, admin-save validation, and
the HTTP guards (no session 401, member 403 on the admin routes, admin 200).
