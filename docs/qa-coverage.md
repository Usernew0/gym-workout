# QA coverage and release notes

The starter checklist is in `server/testCaseSeeds.json`. Manual status starts at Untested, even for a flow seen during a previous browser audit. Use staging and disposable accounts, plans, copy destinations, notification recipients and settings. A code review, a browser preview with fixtures and a live behavioral check are three different kinds of evidence.

| Area | Covered by the starter checklist | Uncovered or not independently exercised |
| --- | --- | --- |
| Login and auth | Member and admin sign-in, ordinary wrong password and cooldown, 2FA sign-in and enrollment, refresh, password change, sign-out, logout-all, reset requests, and keyboard/language layout | Recovery-code consumption, delivery of reset alerts, delegated admin-managed enrollment, and every expiry and recovery state |
| Member screens | Dashboard with and without a plan; workouts, sets and the rest timer; body-weight history; Upload; Progress; profile, default theme, visibility and account changes | Per-screen loading, offline, error, keyboard, RTL/LTR and width combinations; export and reminder delivery |
| Admin panel | Section navigation, accounts, plans, activity, security and favicon, Telegram, admin credentials, diagnostics, SEO, copy, and the merged QA section | Every empty/error/saved state, every sync control and the role-specific state of each admin control |
| Backend and API | Main auth lifecycle, member/admin account listing, settings and activity, SEO, copy target/run/restore behavior, rest timer, Supabase status, Telegram webhook administration, and QA access | Complete endpoint/action-by-role matrix; current starter cases group related actions. Additional coverage is needed for password-check, individual Telegram send/test/senders/updates and command paths, scheduler ticks, individual Supabase operations, and unsuccessful copy/resume and cleanup branches |
| Database and security | Review Firestore rules, Supabase role migrations, read-only metadata checks, the copy/snapshot workflow, and scratch cleanup | The checked-in rules are not proof of the deployed rules. Verify the release's grants independently. Storage policies, lock and rate-limit records, webhooks, internal snapshots, and other support collections do not yet have individual role cases |
| Suggestions | Review then cancel, explicit approval, one pending candidate per recognized key | Does not see unlogged actions, action keys outside the allowlist, or activity older than the latest 200 records. Session edits/deletes are not emitted to this audit trail. A log entry is not proof an operation succeeded |

## What changed in the automated report

- Firestore: one write/read/delete of a unique scratch record replaces the old connectivity flag and the separate scratch probe.
- Supabase: one row-free query per required app table replaces the ping, schema inventory, and cached secrets probe. A reachable table is not proof of synchronization, login health, or deployed role grants.
- Telegram: one saved-config check replaces the overlapping token/whitelist and server config checks. It reports whether token and chat are set and whether profile auto-sync is explicitly off. It does not claim whitelist enforcement or send a message.
- Browser fetch: removed the function-exists check. The account response check makes a real request; the server bundle check retrieves the HTML and actual JavaScript asset.
- FileReader: a disposable Blob round trip replaces feature detection. It does not prove worksheet import or PDF export.
- Browser notifications: reports Warning with permission information; it cannot report delivery unless someone actually sees a notification.
- Accounts, plans and admin registry: check observable structure only. Missing, unreadable, empty or malformed results do not pass. No credential contents belong in the report.
- TOTP: a published fixture replaces relying only on self-verification. Recovery code generation checks output format and distinctness, not single use.
- Layout: checks the current page width and QA controls, plus fixed-header placement and visibility. It does not claim all screen widths or tabs were checked.
- Activity and sessions: exact scratch event readback and cleanup; synthetic claims must match after signing and verification. This does not claim live user sign-in or revocation was tested.

## Release verification

The Supabase target must have the table from `supabase_test_cases_migration.sql` before copying. No migration is run by the app. Verify a real Firebase and Supabase round trip against disposable destinations and verify the admin-only endpoints in staging; a browser preview cannot establish those results.
