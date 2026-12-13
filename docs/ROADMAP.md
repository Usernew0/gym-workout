# Roadmap

The labels below come from the code comments and the commits of both streams, not from a roadmap
document: there is no such document, in the repository or anywhere else. Nothing here was invented to
fill a gap. Where the sources disagree, the disagreement is written down under "Open questions"
instead of being settled by this file.

Two columns carry the honesty:

- **State** is what the streams report: done, unstarted, or partly done with the unfinished part
  named.
- **Proof** says whether something in `scripts/` actually asserts the behaviour, and names it. A
  "no" here is not a claim that the work is wrong, only that nothing proves it yet.

| Label | What it is | State | Stream | Proof |
| --- | --- | --- | --- | --- |
| A1 | Per-exercise records: PR and estimated 1RM | done | anatomy | yes — `scripts/records-proof.ts` (34), `scripts/records-preview/` |
| A2 | Rest timer, starts on save | done | anatomy | yes — `scripts/rest-timer-proof.ts` (23) |
| A3 | Set types | done | anatomy | yes — `scripts/records-proof.ts`, `scripts/import-matrix.ts` |
| A4 | Workouts outside the plan | done | anatomy for the screens, packages for the collection | yes — `scripts/free-session-proof.ts` (90), `-draft-` (14), `-list-` (18), `-mount-` (25), and `scripts/free-session-live-proof.ts` (14) against a real Firestore |
| A5 | Superset flow | done | anatomy | yes — `scripts/superset-proof.ts` (23) |
| A6 | Plate and warm-up calculators, the warm-up ramp living inside the plate calculator | done | anatomy | yes — `scripts/plate-math-proof.ts` (41) |
| B1 | Sets-per-muscle chart | done | anatomy | yes — `scripts/muscle-chart-proof.ts` (11) |
| B2 | Body measurements | done | packages | yes — `scripts/measurements-write.ts` (45), `scripts/measurements-proof.ts` (44), `scripts/firestore-emulator-proof.ts` (29) against a real Firestore |
| B3 | Storage rules | done | packages | yes — `storage.rules`, proved by `scripts/storage-rules-live-proof.ts` (15) against the Storage emulator with real custom-token claims |
| B4 — **contested** | Two readings, both recorded: the label list calls B4 the streak and month card (done, and the monthly delivery is written, proved and off for every package until one lists it); the tree uses `(B4)` in `scripts/import-matrix.ts` for the set-times column carrying the performed offset (done). One of the two is a mislabel and this file does not decide which. | partly done either way | anatomy for the card and the export column, packages for the delivery | yes for the card — `scripts/streak-proof.ts` (61); yes for the offset column — `scripts/import-matrix.ts` (18); yes for the monthly delivery — `scripts/monthly-notification-proof.ts` (19), `scripts/monthly-notification-run-proof.ts` (18), `scripts/monthly-notification-emulator.ts` (5) against a real Firestore, and `scripts/vercel-config-proof.ts` (10) for the cron line that reaches it. |

## Work that never had a letter label

| What it is | State | Stream | Proof |
| --- | --- | --- | --- |
| Packages and entitlements: packages, per-member dates, stops and resumes, renewals, exceptions with their own end date, the ledger, the review screen, the change trail | done | packages | yes — `scripts/entitlements-matrix.ts` (234), `-ledger` (100), `-review` (78), `-client-states` (25), `scripts/firestore-emulator-proof.ts` (29) against a real Firestore |
| The exercise catalogue and its reference: admin decisions, video history, the reference endpoint under a package | done | anatomy for the catalogue, packages for the policy | yes — `scripts/exercise-catalog-proof.ts` (140), `scripts/catalogue-admin-endpoint.ts` (95), `scripts/catalogue-admin-live-proof.ts` (19) against a real Firestore, `scripts/catalogue-endpoint-live.ts` (18) |
| The paid-tier gate: which bot surfaces a paid tier gates, `/api/telegram/send-document`, and the notifications the server schedules itself | unstarted | packages | The seam exists in `src/lib/gatedSurfaces.ts` and decides nothing; it waits on the owner's scope. |
| `entitlementUsage` counters and the webhook's `telegramUpdates` / `telegramRateLimits` documents proved against a real database | done | packages | yes — `scripts/entitlement-usage-live-proof.ts` (20) against a real Firestore: the send and reply budgets are separate and persist across store instances, two simultaneous sends cannot both pass a cap of one, a day key is its own document, a Telegram retry is refused as already claimed, and the per-chat rate limit sends one notice rather than one per refused command |

## Open questions

Recorded, not settled:

- **Is there an A7, or a B5, or anything above those labels?** Nobody has named one. If one exists, it
  belongs here with its state before anyone builds against it.
- **Which label does the export and detail work carry?** The other side's notes call it A5, while the
  code comments give A5 to the superset flow.
- **B4 is used twice.** The label list says B4 is the streak and month card. The tree uses `(B4)` in a
  comment in `scripts/import-matrix.ts` for the set-times column carrying the performed offset. One of
  the two is a mislabel; this file does not decide which.

## How to check this file

- Every "yes" names a proof. `npx tsx scripts/<name>.ts` runs an individual proof; `scripts/live-proofs.sh` starts fresh local emulators for the full registered set.
- The emulator suite checks spreadsheet import and re-import through the same plan writer the app uses. It asserts saved plan counts and fields, review blocks, and that blank re-import cells leave existing notes, videos and weights intact.
- The webhook registration proof reads the persisted armed flag in a fresh process, rather than relying on the process that wrote it.
- If a row disagrees with the tree, the tree is right and this file is a bug.
