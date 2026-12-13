# Workouts outside the plan

A member is in the gym, the sheet says bench press, and they want to log it without creating a
plan first. This is what that session is, what it counts for, and what the server needs to store.

Everything below is implemented in `src/lib/freeSession.ts` and `src/lib/freeSessionDraft.ts`, with
the screen in `src/components/gym/FreeSessionCard.tsx` and the wiring in
`src/lib/freeSessionMount.ts`.

The card is **mounted** in the workouts tab, above the plan, behind a writer interface:

    interface FreeSessionWriter {
      save: (session: FreeSession) => Promise<{ ok: boolean; error?: string }>;
    }

Today it is mounted with `unconfiguredWriter`, which answers `ok: false` with
`free-sessions-not-configured`. The member therefore sees "Not saved. The workout is still here, so
try again", and the draft keeps the session. When the collection lands, the body of the app's one
writer function changes and nothing in the card does.

An exercise name typed in the card goes through the same `matchExercise` a plan exercise goes
through, so an alias resolves to the catalogue entry; a name the catalogue does not know is kept as
typed and labelled. The covered-day sentence in the card is read from the plan's own logged days by
`freeSessionCardProps`, not passed in by the caller.

## The session

    {
      id: "fs-2026-12-13-1765620000000",
      date: "2026-12-13",            // the member's local day
      startedAt?: ISO,               // set by the Start button
      endedAt?: ISO,                 // set by the Finish button
      title?: string,
      note?: string,
      exercises: [
        {
          id: "fse-...",
          name: "Bench Press",       // what the member sees
          catalogueId?: "ex.barbell-bench-press",   // absent when the catalogue does not know it
          sets: [{ setNumber: 1, setType?: "working" | "warmup" | "drop" | "failure",
                   weight: "80", unit?: "kg" | "lbs", reps: "8", rpe?: string, rir?: string }]
        }
      ],
      updatedAt?: ISO
    }

## What it claims

- **Duration** comes only from `startedAt` and `endedAt`, and only when both exist and the end is
  after the start. The gap between the first and last set is never reported as a duration.
- **A warm-up is not work.** It is kept and shown, and it is out of the set count and the volume.
- **Volume** is weight times reps for the working sets, summed in kilograms.
- **An exercise the catalogue does not know** is kept under the name the member typed and labelled
  as not in the catalogue. It is never folded into the nearest entry.
- **A session with no working set is not a session**: it is not saved and it counts for nothing.

## What it changes, and what it does not

| Surface | Effect |
| --- | --- |
| Streak | Counts **only when the caller asks**. `scanDays(..., extraDays)` takes the session's day, so a free session on a plan day adds to that day rather than making a second one. |
| Records / personal bests | Unchanged. `buildRecords` reads plans, and a session is not a plan. |
| Muscle-set chart | Unchanged. `aggregateMuscleFocus` reads plans. |

Free work counting for records and the chart is a product decision that has not been made; if it
is made, the missing piece is matching a free exercise through the same catalogue alias map a plan
exercise goes through.

The screen says which of these applies **before** the member saves: whether the workout counts for
the streak, and when the day already has plan work, that it adds to that day.

## The read side

The card writes and the list under it reads, both through `src/lib/freeSessionStore.ts`:
`loadFreeSessions(ownerUsername)` returns `FreeSession[]`, newest day first, already through the
read-side check in `src/lib/freeSession.ts`.

- The loader (`src/lib/freeSessionLoader.ts`) reads once on mount, refreshes only after a save that
  reported it landed, and keeps the last good list when a read fails rather than showing an empty
  one. An empty list says "you have no sessions", which is a different claim from "we could not load
  them".
- `FreeSessionList` takes exactly those sessions and the local day the card is on, filters to that
  day itself, and renders nothing when the day has nothing.
- `excluded` on `SessionSummary` lists only the saved sets the display leaves out, with
  `reason: 'incomplete' | 'weight' | 'reps' | 'rpe' | 'rir' | 'unit'`: `'incomplete'` for a row with
  nothing in it, and one named reason for each way a stored set can fail the check. The reasons are
  named rather than collapsed into one number because an admin has to be able to tell a weight that
  is not positive from an rpe outside its range. A warm-up is **never** in this list: it is shown,
  and it is its own quantity in the counts, so naming it as excluded made the two lines contradict
  each other.
- The member-facing line does not enumerate the reasons: anything other than `'incomplete'` reads as
  one group, so a member is told that sets were set aside without being shown a field name. The
  specific reason stays on the set for the admin panel.

## The unsaved session

`src/lib/freeSessionDraft.ts` keeps one draft per member on the device, keyed
`gymworkout_free_session_<username>_v1`:

- it survives a reload;
- a failed save leaves it exactly as it was;
- a save that landed clears it;
- a draft that cannot be read back exactly (other version, not JSON, a missing field) is **dropped**,
  not repaired.

## What the server needs

One document per session in a member-scoped collection, `freeSessions`, keyed by the session id.

- Fields: `ownerUsername`, `date`, `startedAt`, `endedAt`, `title`, `note`, `exercises` (as above),
  `createdAt`, `updatedAt`. `ownerUsername` is the only owner key: it is what the rules compare,
  and there is no second key that no rule enforces.
- Rules in the shape the account already uses, which keys on the username: a member reads and
  writes only documents whose `ownerUsername` is their own, pinned on create and on update so a
  session can never be rewritten to another member's name. No cross-member reads. The owner may
  delete; an admin may read and nothing else, because erasing a member's training history is a
  destructive act on someone else's data and no screen needs it.
- Caps, enforced in the rules as well as on the client: `title` and `note` 200 characters,
  `exercises` 60. Sets per exercise are capped at 30 by the client; the rules language cannot
  iterate an array, so that one cap is not enforceable in a rule and is stated here rather than
  pretended.
- The write is a `set` with `merge` on the session id, so saving the same session twice replaces it
  rather than duplicating.
- On a failed write nothing is cleared: the session stays on screen with its numbers, the screen
  says not saved, and the draft keeps it.

A session that never lands is never counted anywhere, because the streak reads only what is stored
plus whatever the caller passes in.

## Running it against the emulator

Every proof that needs a real Firestore runs in one command:

    scripts/live-proofs.sh

It starts one emulator, generates one throwaway service account outside the tree, runs each live
proof against it, and prints a pass or fail per script with its count. It exits non-zero if a proof
fails, and also if a proof script exists that its list does not name, so a script added later shows up
as a gap instead of never running. `FIREBASE_BIN` and `JAVA_HOME` point it at the firebase CLI and a
JDK 21 or newer; `LIVE_PROOF_PORT` moves it off 8091. The individual scripts stay runnable on their
own, and the detail below is for when one of them needs to be run alone.

`src/lib/firebase.ts` already points every read and write at a local Firestore when
`FIRESTORE_EMULATOR_HOST` (or `VITE_FIRESTORE_EMULATOR=host:port`) is set, so a proof or the app
can exercise the real write path without a live project.

Two things that cost time once, so they are written down here:

- The port goes under the `emulators` key, not under `firestore`. With the wrong key firebase-tools
  ignores it, falls back to 8080, and fails with "port taken" while nothing is listening on it:

      {"firestore": {"rules": "firestore.rules"},
       "emulators": {"firestore": {"host": "127.0.0.1", "port": 8091}, "ui": {"enabled": false}}}

- 8080 and 8090 are not reliably free on this machine. Use 8091 and pass the same value to
  `FIRESTORE_EMULATOR_HOST=127.0.0.1:8091`.

The emulator ignores the service account and the API key: a demo project id is enough.

With it running, the store itself is proved against a real database:

    FIRESTORE_EMULATOR_HOST=127.0.0.1:8091 GCLOUD_PROJECT=demo-free \
      npx tsx scripts/free-session-live-proof.ts      # 14 checks

It saves a session, reads it back with the numbers as typed, saves the same id again to show the
document is replaced rather than duplicated, asks as another member to show the query returns
nothing, and deletes it. The script exits explicitly: the Firestore client keeps a long-polling
connection open, so a script that only returns from main never finishes.

## The streak

A saved session is a training day. `freeDayScan` in `src/lib/freeSessionMount.ts` is the one place
that joins it to the plan's own days: it turns each saved session into a `TrainedDay` through
`summariseSession` and hands the list to `scanDays` as `extraDays`.

- A session with no working set covers no day. If every set failed the loader's check it contributes
  nothing, so a card that shows nothing cannot move the run.
- A session on a day the plan already covers adds to that day instead of becoming a second one.
- The recording card's covered-day sentence and the streak card's number both read that scan, so the
  promise before saving and the number after are the same statement.
- `ProgressTrends` takes the sessions as `freeSessions`; the caller passes what the loader returned.
  Omitting it is plan work only, which is the state before this wiring.

## Folding patches into the card

Two decisions in the card's set row were reached by conflict resolution, so they are written here
rather than left to be re-opened by the next patch that touches the row.

- The unit and the multiplication sign are **one** `bdi dir="ltr"` with a non-breaking space between
  them (`{unit}{'\u00a0'}{SET_SIGN}`). Split into two elements they mirror in an Arabic row and the
  island reads "× kg". An earlier sign change split them; the card-sign patch put them back together,
  and the resolution took that version whole.
- The row **container** carries no `dir="ltr"`, and should not be given one. The card's row is a form
  and follows the page direction; the list's row is a numeric expression inside a sentence and reads
  left to right in both languages. Making them look alike by forcing the container would fix the
  appearance and break the form.
