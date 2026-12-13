# Roadmap

What this file is: every feature label this work has actually been given, with its state, the stream
that owns it, and where its proof lives. It exists because the roadmap only ever lived in
conversation, so the repository could not say what was done or what was next.

Rules for keeping it honest:

- Only labels that were given. Nothing here is invented to fill a gap, and a label nobody has seen
  yet is written down as unseen rather than guessed at.
- State is one word: **done**, **unstarted**, or **unsure**. "Done" means the work is in the tree and
  a proof in `scripts/` covers it; the proof is named so the claim can be checked.
- The stream is who owns the code, not who wrote the label.

## A — the training surface

| Label | What it is | State | Stream | Where it is proved |
| --- | --- | --- | --- | --- |
| A1 | Per-exercise records (personal bests) | done | anatomy | `scripts/records-proof.ts`, `scripts/records-preview/` |
| A2 | Rest timer, started by a saved set | done | anatomy | `scripts/rest-timer-proof.ts` |
| A3 | Set types (working, warm-up, drop, failure) | done | anatomy | `scripts/records-proof.ts`, `scripts/import-matrix.ts` |
| A4 | A workout that is not on any plan: the session model, the card, the list, the store, the streak wiring | done | anatomy for the screens, packages for the collection | `scripts/free-session-proof.ts`, `-draft-`, `-list-`, `-mount-`, `scripts/free-session-live-proof.ts` |
| A5 | Superset flow | done | anatomy | `scripts/superset-proof.ts` |
| A6 | Plate and warm-up calculators | done | anatomy | `scripts/plate-math-proof.ts` |

## B — the member's numbers

| Label | What it is | State | Stream | Where it is proved |
| --- | --- | --- | --- | --- |
| B1 | Sets-per-muscle chart | done | anatomy | `scripts/muscle-chart-proof.ts` |
| B2 | Body measurements | done | packages | `scripts/measurements-write.ts`, `scripts/measurements-proof.ts`, `scripts/firestore-emulator-proof.ts` |
| B3 | — | unsure | unknown | Never named in anything this work was given. Nothing here should be built against it until it is. |
| B4 | Set times, with the offset each set was performed at, carried through import and export | done | anatomy | `scripts/import-matrix.ts` (the offset checks). `scripts/export-roundtrip.ts` prints the round trip but asserts nothing, so it is not counted as proof. |

## Without a letter label

| What it is | State | Stream | Where it is proved |
| --- | --- | --- | --- |
| Packages and entitlements: packages, per-member dates, stops and resumes, renewals, exceptions with their own end date, the ledger, the review screen, the change trail | done | packages | `scripts/entitlements-matrix.ts`, `-ledger`, `-review`, `-client-states`, `scripts/firestore-emulator-proof.ts` |
| The exercise catalogue and its reference: admin decisions, video history, the reference endpoint under a package | done | anatomy for the catalogue, packages for the policy | `scripts/exercise-catalog-proof.ts`, `scripts/catalogue-admin-endpoint.ts`, `scripts/catalogue-admin-live-proof.ts`, `scripts/catalogue-endpoint-live.ts` |
| The paid-tier gate: which bot surfaces a paid tier gates | unstarted | packages | The seam is in `src/lib/gatedSurfaces.ts` and decides nothing. Waiting on the owner's scope. |
| Gating `/api/telegram/send-document` | unstarted | packages | Same seam, same decision. |
| Gating the notifications the server schedules itself | unstarted | packages | Same seam, same decision. |
| `entitlementUsage` counters and the webhook's `telegramUpdates` / `telegramRateLimits` documents proved against a real database | unstarted | packages | Only in-memory stores cover them today. Parked with the gate, because the counters are what a quota spends. |

## How to check this file

- Every "done" row names a proof. `npx tsx scripts/<name>.ts` runs it; `scripts/live-proofs.sh` runs
  the three that need a real Firestore.
- If a label's state here disagrees with the tree, the tree is right and this file is a bug.
