# QA coverage and release notes

The starter checklist is in `server/testCaseSeeds.json`. Manual status starts at Untested, even for a flow seen during a previous browser audit. Use staging and disposable accounts, plans, copy destinations, notification recipients and settings. A code review, a browser preview with fixtures and a live behavioral check are three different kinds of evidence.

## Coverage matrix

IDs are the keys created on the initial seed. Run the cases in the named environment. A case documented below has **not** been executed by this inventory pass. All seeded case statuses are Untested. The separate historical browser tag remains only on earlier observed flows. Local harnesses use synthetics, never production access-negative requests or real member data.

| Area | Existing seed IDs | Residual coverage or release dependency |
| --- | --- | --- |
| auth | `tc_001`, `tc_002`, `tc_003`, `tc_004`, `tc_005`, `tc_006`, `tc_007`, `tc_008`, `tc_009`, `tc_010`, `tc_011`, `tc_012`, `tc_013`, `tc_091` | Disposable bot/chat required for alert delivery. Expiry and admin-managed enrollment do not each have a distinct end-to-end fixture. |
| member | `tc_014`, `tc_015`, `tc_016`, `tc_017`, `tc_018`, `tc_019`, `tc_020`, `tc_021`, `tc_022`, `tc_023`, `tc_024`, `tc_025`, `tc_026`, `tc_027`, `tc_028`, `tc_029`, `tc_030` | The navigation grid covers all six screens. Individual slow/error transitions on every screen and native keyboard behavior on physical devices remain open. |
| progress | `tc_031`, `tc_032`, `tc_033`, `tc_034`, `tc_035`, `tc_036`, `tc_037`, `tc_038` | The active/historic session case is documented, not executed; date/locale and empty-trend permutations are not enumerated separately. |
| panel | `tc_039`, `tc_040`, `tc_041`, `tc_042`, `tc_043`, `tc_044`, `tc_045`, `tc_046`, `tc_047`, `tc_048`, `tc_049`, `tc_050`, `tc_051`, `tc_052`, `tc_053`, `tc_054`, `tc_055`, `tc_056`, `tc_057`, `tc_058`, `tc_059`, `tc_060`, `tc_092` | All sections have functional cases or grouped state checks; some specific saved/error states inside credentials, Telegram and SEO still need individual fixtures. |
| api | `tc_061`, `tc_062`, `tc_063`, `tc_064`, `tc_065`, `tc_066`, `tc_067`, `tc_068`, `tc_069`, `tc_070`, `tc_071`, `tc_072`, `tc_073`, `tc_074`, `tc_075`, `tc_076`, `tc_077`, `tc_078`, `tc_079`, `tc_080`, `tc_081` | The role contract is grouped for many routes, not a full automated endpoint × role matrix. Individual Telegram failure paths and status/envelope validation across all proxy actions remain open. |
| security | `tc_082`, `tc_093`, `tc_094` | Staging policy metadata is still required for live grants. Storage policies remain a separate review: no current frontend caller of the storage helper was found. |
| data | `tc_083`, `tc_084`, `tc_085`, `tc_086`, `tc_087`, `tc_088`, `tc_089`, `tc_090` | Copy branches need disposable Firebase and Supabase targets. Snapshot expiry cleanup and partial restore recovery still need seeded fixture integration tests. |

### Added executable cases

| Flow group | Case ID | Scenario | Environment | Execution |
| --- | --- | --- | --- | --- |
| Auth | `tc_095` | Use a recovery code during 2FA sign-in | Staging | Untested |
| Auth | `tc_096` | Current-password check returns a verdict | Local + staging | Untested |
| Auth | `tc_097` | Reset request alerts the staging admin | Staging with test bot | Untested |
| Member screens | `tc_098` | Member navigation stays usable at phone and desktop widths | Local fixture or staging | Untested |
| Member screens | `tc_099` | Member empty screens show an intentional state | Local fixture or staging | Untested |
| Member screens | `tc_100` | Loading and failed upload are distinct | Local fixture | Untested |
| Member screens | `tc_101` | Workout export matches the preview | Local fixture or staging | Untested |
| Member screens | `tc_102` | Profile save and weight errors do not look successful | Local fixture | Untested |
| Member screens | `tc_103` | Active and historic sessions keep distinct labels | Local fixture or staging | Untested |
| Admin panel | `tc_104` | Admin dashboard empty sections and saved records | Local fixture | Untested |
| Admin panel | `tc_105` | Diagnostics and QA handle delayed and failed responses | Local fixture | Untested |
| Admin panel | `tc_106` | Single-table and bulk sync report their outcomes | Staging only | Untested |
| Telegram & scheduler | `tc_107` | Telegram text and document reach the disposable chat | Staging with test bot | Untested |
| Telegram & scheduler | `tc_108` | Captured senders and updates agree with the staging webhook | Staging with test bot | Untested |
| Telegram & scheduler | `tc_109` | Telegram command sync updates only the staging bot | Staging with test bot | Untested |
| Telegram & scheduler | `tc_110` | Scheduler processes due, future, cancelled and stale timers | Staging with test bot | Untested |
| Supabase proxy | `tc_111` | Proxy reads saved fixtures with the expected role scope | Local contract + staging | Untested |
| Supabase proxy | `tc_112` | Insert and upsert preserve the expected fixture count | Staging only | Untested |
| Supabase proxy | `tc_113` | Delete removes only the intended staging fixture | Local contract + staging | Untested |
| Data copy | `tc_114` | Copy skip and overwrite modes diverge on an existing fixture | Staging only | Untested |
| Data copy | `tc_115` | Interrupted copy resumes from its recorded progress | Staging only | Untested |
| Data copy | `tc_116` | A failed copy target is visible before a retry | Staging only | Untested |
| Database rules | `tc_117` | Review private operational data access | Repository + staging metadata | Untested |
| Database rules | `tc_118` | Member background upload and removal persist | Staging only | Untested |

The suggestions queue does not observe unlogged actions, event keys outside its allowlist, or entries beyond the latest 200. Session edits and deletes currently do not emit those audit entries.

The mobile Sections drawer and case controls were exercised at 348px and 390px in Chrome in both languages against synthetic UI data. No action in the expanded row was covered. This verifies the panel layout, not server or database behavior.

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
