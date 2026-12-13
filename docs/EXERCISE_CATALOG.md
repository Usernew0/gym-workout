# Exercise catalogue, body map and reference foundation

`src/lib/exerciseCatalog/` is the shared foundation under two features the member asked
for: a body map that shows where his logged work went, and a reference of exercises per
muscle and angle. It is data and pure functions only: no React, no Firestore, no DOM, so
the map screen, the reference screen, the admin review flow and a server-side reply all
read the same definitions.

Run the proof (fixtures only, no member data):

```
npx tsx scripts/exercise-catalog-proof.ts
```

It asserts the behaviour below and writes `tmp/catalog-proof/report.json` plus
`tmp/catalog-proof/preview.html`.

## Vocabulary (`taxonomy.ts`)

- `MuscleId` is the coarse level the map launches on: chest, back, shoulders, biceps,
  triceps, forearms, core, glutes, quads, hamstrings, calves, traps, adductors, neck.
- `RegionId` is a part of one muscle (`chest-upper`, `back-lats`, `delt-rear`...). A region
  carries its muscle, so a region can never be attributed to the wrong muscle.
- `AngleId` is where the resistance comes from relative to the torso (flat, incline,
  decline, vertical, horizontal, overhead, high-to-low, low-to-high, neutral).
  `PatternId` is the movement (press, fly, row, curl...). The reference groups by muscle,
  then region, then angle.
- Labels ship in both languages as data, because the vocabulary is data and not screen
  copy. `labelKey` is provided for screens that prefer `t()`.

## Catalogue (`catalog.seed.ts`, `catalog.ts`)

- An entry has a stable `id` (`ex.barbell-bench-press`) that never changes or gets reused,
  a bilingual name, reviewed aliases, one primary muscle+region, assisting muscles+regions,
  angle, pattern and equipment.
- **Only `review.status === 'reviewed'` entries feed the map.** A `draft` entry is
  invisible to the body map even when its mapping is obvious; a `retired` entry still
  matches old logs but is reported as retired.
- Matching uses `normalizeExerciseMatchKey` from `sheetParser.ts`, so casing, dashes, list
  numbers and Arabic names resolve the same way the rest of the app matches sheets to
  plans. There is no fuzzy, substring or keyword fallback: an unknown name is `unmapped`
  and is listed for the admin. A guessed muscle is worse than an uncoloured one.
- `buildCatalog` returns validation `issues` (duplicate id, duplicate name, unknown muscle
  or region, region/muscle mismatch, unknown angle). Treat any issue as "do not ship".
- The seed holds 40 reviewed entries across 12 muscles and 2 deliberate drafts, and leaves
  neck and adductors with no entries so the "no data" state is reachable.

## Aggregation (`aggregate.ts`)

`aggregateMuscleFocus(plans, { now, windowDays, index, secondaryWeight })` returns, for a
7 or 30 day window:

- `muscles[]` and `regions[]` with `direct`, `assisted` and `estimated`
  (`direct + assisted * secondaryWeight`, default 0.5), plus `share`.
- `totals`: `workingSets`, `mappedSets`, `undatedSets`, `outsideWindowSets`,
  `unstructuredSets` (exercise-level logs with no per-set rows), `unloadedSets`
  (reps logged without weight, normal for bodyweight work).
- `unmapped[]`: every exercise whose sets did not reach the map, with
  `reason: 'not-in-catalogue' | 'pending-review' | 'retired'`, its set count and plans.
- `coverage`: `mappedShare`, `confidence` (`none`/`low`/`medium`/`high`) and short
  `reasons` (`many-unmapped-exercises`, `few-sets`, `some-sets-undated`, `no-logged-sets`).
- `caveats`: fixed statements a screen must keep beside the numbers.

Definitions that matter:

- A **completed working set** is a per-set row with `reps > 0`. Volume is not used, so a
  bodyweight set counts the same as a loaded one.
- An **assisting set** is credited at `secondaryWeight`. That is bookkeeping, not a
  measurement, and nothing in the output claims activation or isolation.
- **Only a real session dates a set in anything a member sees.** `dateBasis:
  'session-only'` is the default: the headline counts sets dated by a session record, and
  everything else is excluded and reported. A log entry's `updatedAt` is when the entry was
  last *edited*, not when the set was performed, so it never colours the dated headline.
  For diagnostics, `dateBasis: 'graded'` also counts bounded edit times, with this order:
  1. a session record wins: sessions store the plan week and day they trained, so exactly
     one session in that week for that plan day dates the set from the session start;
  2. otherwise the edit time is used as an upper bound, never later than the first edit
     recorded in a *later* plan week. Weeks are sequential, so week 2 cannot contain work
     performed after week 3 started;
  3. the newest week with logs has no later week to bound it, so its edit time stands. Those
     sets are counted as `datedByEditSets`;
  4. two sessions in the same week and day are ambiguous, so the set stays undated
     (`ambiguousDateSets`);
  5. no edit time at all means undated.
  `totals` reports `datedBySessionSets`, `datedByEditSets`, `clampedSets` (edit times that
  had to be capped at their week, i.e. a back-edit), `editDatedSets` (excluded from the
  headline), `undatedSets` and `outsideWindowSets`, so a screen can say how solid its dates
  are. `editDatePolicy` only affects the graded basis: `sequence-bound` (default),
  `calendar-clamp` (stricter, anchored weekly grid, undercounts a member who stays on one
  week), `exclude` or `trust` (take the edit time as the workout time, which is what the
  default exists to avoid).

### Prospective set timing (`performedAt`)

Each logged set can now carry `performedAt`, written once and never rewritten by an
ordinary edit:

- `src/lib/setTiming.ts` owns the rule. A set that first holds a value is stamped with the
  save time; a set that already held a value keeps its stamp; clearing a set drops the
  stamp, so re-entering it is a new performance; a set that already held values with no
  stamp (imported or legacy) is never back-filled.
- `saveExerciseSetLog` applies it inside the Firestore transaction, where the stored entry
  is known, so every caller gets the same rule.
- `aggregateMuscleFocus` prefers a set's own time over any session association, and counts
  it as `datedByPerformedSets`. Everything else keeps resolving through the session rule.
- The XLSX plan sheet exports `Week N Set Times` (pipe-separated ISO stamps per set) and
  the parser reads it back, so export → edit → re-import preserves the times. The proof
  round-trips a real workbook and asserts both stamps survive.
- `Week N Set Types` works the same way (one token per set: working, warmup, drop,
  failure), so a warm-up cannot come back from an edit as a working set. A token the parser
  does not recognise stays a working set rather than being guessed into a warm-up.
- Both per-set columns are read only when the sheet carries the week block, which is what
  the app's own export always writes. A hand-made sheet with a lone `Week 1 Set Types`
  column and no other week column has it ignored. That is how the week detection has always
  worked; it is recorded here rather than changed, because changing it would put the app's
  own export path at risk for a case nobody has hit.
- `Rest (s)` is an exercise's rest in seconds, exported beside `Reps` and read back by
  `parseRestSeconds`. The rest header is consumed once: before that fix the generic notes
  hint matched the same header, so a rest of `120` also appeared as a coach note. A rest
  cell that is not a duration ("2-3 min") is kept as the note it used to be.

Late logs stay estimates: a set written more than `LATE_LOG_HOURS` (36h) after its session
is excluded from the dated headline by default (`lateLoggedPolicy: 'exclude'`) and reported
as `lateLoggedSets`, because the session says when the training happened, not the log.
- Plans are de-duplicated by `plan.id`, so passing the same plan twice cannot double count.

## Reference grouping (`reference.ts`)

`buildMuscleReference(index, muscle, policy)` returns one muscle's section: its visible
regions in vocabulary order, each with its angles, each with its exercises. An exercise
appears once per muscle, under the region it trains for that muscle, and `primaryForMuscle`
says whether it leads or assists there. `buildReference` covers every muscle;
`musclesWithReference` drops the empty ones. Exercises whose region falls outside the
package's region cap are counted in `hiddenByRegionCap` rather than dropped silently, and
`hiddenByExerciseCap` does the same for the exercise cap.

Videos are not stored here. Each exercise carries `videoSlots`, the number of video entries
the package allows for it; the reference workstream fills those from its own reviewed list,
and a missing video degrades to a link.

## Package caps (`access.ts`)

`resolveCatalogAccess({ packageLimits, memberOverride, packageId, memberUsername })` turns a
package's numbers into a policy: `regionsPerMuscle`, `exercisesPerMuscle`,
`videosPerExercise`. `null`/missing means everything, `0` means none, and a member override
replaces the package limits. `selectRegionsForMuscle`, `selectExercisesForMuscle` and
`muscleAccessView` apply it.

A cap is a **fixed visible subset, not a meter**: the same first N entries every time, in
catalogue order, and opening or refreshing the page consumes nothing. If a package later
needs a per-period cap, that counter belongs to the package workstream and must count the
intentional action that actually happened (an export, a message), never a page view or a
retry.

**This is a local selector, not enforcement.** `selectRegionsForMuscle`,
`selectExercisesForMuscle` and `buildMuscleReference` decide what a screen *shows*. Hiding a
region or an exercise is not what stops a member reaching the data: any endpoint that
returns catalogue rows or aggregation output has to re-derive the same policy server-side
from the member's package and override, exactly as the roadmap says ("hiding a button is not
what prevents use"). The server-side check is the package workstream's, on the same
`CatalogAccessPolicy` shape.

This module deliberately does not read a package document and is not wired into the admin
panel, the bot or the themes: the package workstream calls it with limits it already
resolved.

## Member-facing components (`src/components/gym/anatomy/`)

- `BodyMap.tsx` renders the front and back diagrams, shading each muscle by the window's
  attributed sets. A muscle with no counted sets stays an outline, never a zero, and the
  shading is relative to the largest muscle in the window. It is a diagram, not an
  anatomical illustration, and it makes no claim about activation.
- `MuscleFocusCard.tsx` is the member card: 7/30 day toggle, body map, top muscles with
  bars, the selected muscle's regions, and a footer that reports the sets excluded for
  having only an edit time, ambiguous dates, uncatalogued exercises and the confidence
  reasons. It holds no counting logic.
- `ExerciseReference.tsx` is the reference: muscle chips, then regions, then angles, with
  an `assists` badge on exercises that only assist that muscle, package caps reported, and
  reviewed videos shown when a `videos` map is passed.

Both are presentational, take their data from `src/lib/exerciseCatalog`, and are not wired
into a screen yet: adding a tab or a route belongs to the integration step. Every string
goes through `t()` (`anatomy.*` keys in `src/lib/i18n.ts`), and both render correctly in
Arabic with RTL.

### Integration diff

The second commit wires the section into the app: `AnatomyScreen.tsx` composes the card and
the reference from the member's plans, and `GymApp.tsx` renders it at the top of the
Progress tab. No new tab is added on purpose: the mobile bottom nav renders every entry
across five themes with no overflow handling, so a seventh item would crowd it. Turning it
into its own tab later is a `GymTab` entry plus one render branch.

The integrated reference passes `SAMPLE_VIDEOS`, the roadmap's approved example videos that
I re-checked through YouTube's oembed endpoint on 2026-12-13 (seven of nine map onto a
starter-catalogue exercise; the incline cable fly and the dip are left out rather than
inventing entries). They are marked as samples in the footer, link out rather than embed,
and are replaced by the reviewed library.

### Visual proof

```
npx vite build --config scripts/anatomy-preview/vite.config.mjs
npx http-server scripts/anatomy-preview/dist   # or python3 -m http.server
# open /scripts/anatomy-preview/index.html, add #ar for Arabic
```

The harness renders the real components against three fixture states: a member with session
records, a member whose whole history is legacy (edit times, no sessions) and an empty
member, plus the reference at full and capped visibility. Screenshots of those states are
what the delivery includes.

### What the chart says under the bars

`chartEvidence` in `src/lib/muscleChart.ts` picks the lines a member sees under the bars, and each
one appears only when it is true: the count, the warm-up left out, sets with no usable date, sets
with no training date at all, sets dated outside the window, how the counted sets were dated (their
own time, or a session's week and day), and sets logged late, which stay out of the count. The
summary's own caveats follow them, as slugs mapped to the member's language.

These describe how the sets were dated, not what counts as work. The bars are the same either way,
and what the chart includes is still an open question for the member to settle.

One rule the bars now follow: a muscle that is an exercise's primary is never also counted as its
assisting muscle for the same set. Bench press lists `chest-lower` as a helper, and `chest-lower` is
the same muscle as its primary `chest-mid`, so one set used to count as two chest sets.

## Not built here, by design

- No tab, route or navigation entry for the map or the reference, no admin screen, no bot
  command, no package or theme code, no video records or uploads.
- No writes anywhere. The seed catalogue is code; a real catalogue grows through the admin
  review flow, which calls `reviewEntry`.
- No pricing, billing or deployment.

## Next integration points

1. Map screen: call `aggregateMuscleFocus` with the member's plans, render `muscles` (MVP)
   then `regions`, colour only `estimated > 0`, and show `coverage`, `unmapped`, the date
   evidence (`datedByEditSets`, `clampedSets`) and `caveats` beside it.
2. Reference screen: `buildMuscleReference` (or `buildReference`) under
   `muscleAccessView` caps.
3. Admin: a review list from `buildCatalog(...).issues` plus `unmapped` rows, with
   `reviewEntry` as the only write path.
4. Packages: pass resolved limits into `resolveCatalogAccess`; add the member override
   there rather than forking the selection logic.
