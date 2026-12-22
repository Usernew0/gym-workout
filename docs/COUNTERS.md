# Every number the app shows about a member's work

One map, so a disagreement between two screens can be found before a member finds it. Each surface
below says what it counts and by what rule. `scripts/counter-map.ts` puts one fixture through all of
them at once and prints the numbers; this page is the reasoning behind those numbers.

The fixture carries one of every kind of set on purpose: a dated working set, a dated warm-up, an
undated set in a week that has a session, a drop set, a set to failure, an exercise the catalogue
does not know, and a workout recorded outside the plan.

## The surfaces

| Surface | What it shows | Rule | Same as the others? |
| --- | --- | --- | --- |
| Streak (`scanDays`) | training days and the run | a set counts on its own performed time, or on the date of the session that trained its week and day; a warm-up never counts | one rule (`setDates.ts`), **one plan** |
| Month card (`monthReport`) | days, sets, volume for one month | the streak's scan, restricted to a month | same rule, narrower window, **one plan** |
| Muscle chart (`aggregateMuscleFocus`) | sets per muscle in a 7 or 30 day window | working sets a session or a performed time can place, inside the window | **intended difference**: a session-dated set belongs in a chart window and not in a streak date; and it spans **every plan the member owns**, which the map now says on screen |
| Progress tab (`planLoggedTotals`) | total sets and volume for the plan | working sets placed by their own time or by their week's session, all time | **intended difference**: all time, not a window, **one plan** |
| Per-exercise records (`buildRecords`) | best set, estimated 1RM, last five sessions | working sets with a load, no date needed | **intended difference**: a record needs the set, not the day |
| Recording card and day's list (`summariseSession`) | sets, volume, warm-ups named, what was left out | working sets in that session | same rule, one session |
| Export (`exportContract`) | set-by-set rows | it lists the rows; it counts nothing | n/a, it is a listing |
| Monthly summary (`monthlyNotification`) | days, sets, volume for a month | the streak's scan over plans plus free sessions | same rule |

## Why the intended differences are intended

- **One plan, or all of them.** The streak, the month card and the plan totals read the plan
  the screen is showing. The muscle chart reads every plan the member owns, because a window of
  days is about the member's training and not about one sheet. That is why a 7-day chart can
  show more work than the month card next to it: they answer different questions, and each one
  now says its scope on screen ("This plan only" / "Every plan you own"). Before those lines
  existed the two numbers read as one number disagreeing with itself, which is exactly how the
  defect was reported.

- **Chart vs streak: no longer a difference.** The streak used to need a set's own performed time
  while the chart accepted a session association, so on one plan the chart read 302 imported sets and
  the month card beside it read 312, and the card called session-dated sets "imported" although the
  app knew the day they were done. The rule now lives once, in `src/lib/setDates.ts`: a set's date is
  its own performed time, else the session that trained its week and day, else nothing. Both
  surfaces ask that file, so for one plan they report the same imported count and the same days.
  `scripts/audit-round2-proof.ts` pins the equality and `scripts/counter-reconciliation.ts` pins the
  numbers.
- **Tab vs chart.** The tab is all time and has no window; the chart is a window. For the same plan
  they agree on which sets are work, which is what `scripts/counter-reconciliation.ts` pins.
- **Records vs everything.** A record is about the best set, not about a period. Excluding a set
  because its day is unknown would throw away a personal best the member actually lifted.

## The rules every surface shares

- A warm-up is logged and kept, and it is not work. Every counter above refuses it, and two of them
  name it as left out rather than letting it vanish.
- A drop set and a set to failure are work. `qualifiesForRecords` is the single answer to "does this
  set count", and the tab and the chart follow it.
- A set that no time and no session can place belongs to no period, and every counter that reports a
  period refuses it. It is also the only thing any surface may call "imported": a set a session can
  place is work on a real day, whatever the sheet did with it.
- A row with nothing in it is not a set. A bare count in the sets column counts as its number when a
  session places it, and as imported history when nothing does.

## What a member sees change, from the audit's own example (21 Dec 2026)

The audit read one Progress screen on the live build and found two numbers for the same fact. These
are the same member's figures before and after the rule moved into `setDates.ts`:

| Reading | Before | After |
| --- | --- | --- |
| Month card: training days / sets / volume | 1 day · 1 set · 609 kg | 2 days · 3 sets · 2,589 kg |
| 7-day card: training days / sets / volume | 2 days · 3 sets · 2,589 kg | unchanged |
| Imported sets: muscle chart | 302 | 302 |
| Imported sets: month card | 312 | 302 in the fix, and 309 on the live plan - the card now prints the map own count |

The month card was the wrong side. Its scanner refused the session that dated two of those sets, so
it dropped them from its days and volume and then called them "imported, no date" - while the app
knew the day they were done, and the chart beside it counted them as work. Nothing was moved to make
the numbers agree: one rule now decides the date, and both cards ask it.

That fixed the days and the volume but not the imported count: on the live member the card still read
309 against the map 302. The seven were set rows with a weight and no reps - a row the member opened
and left empty. The chart only ever counted a completed set (`reps > 0`); the scanner counted every
row that was not a warm-up, so each empty row in an imported week became "imported history" in the
card and did not exist for the map. The scanner now applies the same completion rule, so an empty
row is neither work nor history, and the two numbers are one number. The card also prints the map's
own count, computed by the same aggregation, so it cannot print a larger figure even if a rule drifts
again.

## What this map is for

The last two defects in this area were found by putting two counters beside each other, not by
reading either one: the chart credited one set to a muscle twice, and the progress tab counted a
warm-up as volume. When a third surface is added, add its row here and a column to the fixture, and
the differences stay visible.
