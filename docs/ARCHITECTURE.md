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
