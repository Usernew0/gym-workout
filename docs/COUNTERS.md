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
| Streak (`scanDays`) | training days and the run | a set counts when it has its own performed time; a warm-up never counts | reference rule, **one plan** |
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

- **Chart vs streak.** A streak day needs a set the member's own time can place. A chart window can
  use a session association, because "this week" is a period a session can fill. The chart is
  therefore one set higher than the streak on a plan whose only evidence for a set is its session,
  and the chart says in its own words that a session link is an association rather than a verified
  time.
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
  period refuses it.

## What this map is for

The last two defects in this area were found by putting two counters beside each other, not by
reading either one: the chart credited one set to a muscle twice, and the progress tab counted a
warm-up as volume. When a third surface is added, add its row here and a column to the fixture, and
the differences stay visible.
