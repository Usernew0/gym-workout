# Architecture

```
[ Browser client (React + Vite) ]
        |
        +---> [ Express server (server.ts, api/) ] ---> [ Firestore: source of truth ]
                                                        workoutPlans, userAccounts, activityLogs,
                                                        adminSettings, publicSettings
        |
        +---> [ Supabase (optional mirror) ]  workout_plans and friends, written after Firestore
```

## Where data lives
- **Firestore is the source of truth.** Plans, accounts, activity logs and settings are read and written there.
- **Supabase is a mirror.** A write to `workoutPlans` is mirrored to `workout_plans` when a Supabase project is configured; a mirror failure is logged and never blocks the save.
- **The server owns privileged work**: password hashing, session tokens, the Telegram bot, the cross-database copy panel, and the SQL/rules text shown in the admin panel.

## Sign-in
The server returns a custom token; the client signs into Firebase Auth with it. Firestore rules then decide what an account may read or write. Session tokens are stored hashed, and the salts behind them must never change without a password reset for every account.

## Sheet import and export
One parser (`src/lib/sheetParser.ts`) reads uploaded sheets and infers every column. One column contract (`src/lib/exportContract.ts`) defines the columns the XLSX and PDF writers emit, so a file the app exports can be edited and imported back as an update.

## Scheduled sending

The monthly summary is the only message the deployment sends on a schedule of its own. A cron in
`vercel.json` hits `/api/app?action=monthly` at 22:05 UTC daily. Vercel evaluates cron expressions
in UTC only, so that is 00:05 in Africa/Cairo while Egypt is on standard time (UTC+2), and 01:05
local during the summer daylight saving. Whether a cron invocation passes that query string
through to the function is unverified here, and it is the first thing to check when
crons are actually switched on. Vercel runs its configured cron jobs on the production deployment,
not on preview branches. `scripts/monthly-route-proof.ts` checks the local dispatch and the refusal
responses but does not test Vercel scheduling. The route checks the caller against
`CRON_SECRET`, reads the members who have a linked chat, and runs the same `runMonthlyNotifications`
the proofs cover; it composes nothing and decides nothing itself.

What a deploy of this route needs that this tree cannot supply:

- `CRON_SECRET` set in the deployment's environment. Without it the route answers 503 and sends
  nothing, by design: a route anyone can trigger by knowing its path is worse than one that
  refuses. Vercel sends the value in the `Authorization` header for a cron whose secret is set, so
  the cron line and the secret are one change, not two.
- `TELEGRAM_BOT_TOKEN`, or the bot token saved in the admin panel, for the send itself.

One shape constraint sits above all of this. Vercel's Hobby plan allows twelve bundled Serverless
Functions per deployment and counts every file at the top level of `api/` as one; the thirteenth
does not fail the build, it fails the deployment, silently. `api/` sits at twelve of twelve, so a
new endpoint is a new row in the dispatch table in `api/app.ts`, which costs no function, and
`scripts/vercel-config-proof.ts` fails if a thirteenth file appears.

Two answers the tree does give: no package lists a monthly summary, so `gateBotNotification`
answers no for every member and nobody receives one until a package grows that field, and
`SURFACE_RULES` is empty, so the `scheduledNotification` surface has no rule of its own. Deployment of the preview branch does
not activate the production cron.
