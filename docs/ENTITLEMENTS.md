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

## Telegram sends and notifications

`/api/telegram/send` carries a `kind`, and `server/telegramSendPolicy.ts` decides:

| kind | gated by | notes |
| --- | --- | --- |
| `member` | `bot.memberSend` + its daily cap | the member-send counter is separate from the reply counter |
| `water` | `bot.notifications.water` | |
| `workout` | `bot.notifications.workout` | |
| `security` | never | account and security notices are delivered on every package |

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

## Verification

```
npx tsc --noEmit -p tsconfig.json
npx tsx scripts/entitlements-matrix.ts      # 85 checks
```

The matrix covers the resolution order, the veto, deleted-package fallback,
malformed-config safety, command aliases, the daily counter (including a burst of
concurrent commands), per-chart allowlists and fixed counts, member sends and their
cap, notification categories, the security exemption, admin-save validation, and
the HTTP guards (no session 401, member 403 on the admin routes, admin 200).
