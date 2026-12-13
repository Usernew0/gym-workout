# Composed verification: packages + anatomy

What to run once the anatomy/reference diff is applied on top of the package branch
(head `9d2c850` at the time of writing), in one pass. Everything here is local: no
deploy, no real sends, no live Firebase write.

## 0. Compose

```
git checkout entitlements-slice          # package side, head 9d2c850
git apply <anatomy>.patch                # or cherry-pick the anatomy commits
npm install                              # only if node_modules is missing
```

If the anatomy diff touches `src/lib/entitlements.ts` or
`src/lib/entitlementsClient.ts`, stop: those are the shared contract files and the
package side owns them. Any change there is a real conflict to resolve together, not
to paper over.

## 1. Types

```
npx tsc --noEmit -p tsconfig.json
```

Failure looks like: an anatomy component reading `entitlements.anatomy.allowed`
(instead of `enabled` + `maxRegions`), or a required field the resolver does not
return. Both mean the read contract in `docs/ENTITLEMENTS.md` was not followed.

## 2. Package model, server gates and the client cache

```
npx tsx scripts/entitlements-matrix.ts          # 151 checks
npx tsx scripts/entitlements-client-states.ts   # 18 checks
```

Failure looks like:

- `the fixed count follows CHART_IDS order` / `ALL_THEMES order` failing: a subset is
  being re-picked per call, so a member sees a different set on refresh.
- `reference caps do not open a closed reference` failing: a cap is being read as a
  switch, which would silently reopen a surface an admin closed.
- `only the cap is stored as an exception` failing: the panel is writing every
  override field on every save, so "follow the package" stops meaning anything.
- `nothing was spent to see the wider set` failing: something is metering a view.
- `a member cannot address another member's chat` failing: the recipient rule broke.

## 3. Rendered screens (screenshot harness, 390px wide)

```
npx vite build --config vite.theme-preview.config.ts
node scripts/entitlements-preview/shoot.mjs "$(cat scripts/entitlements-preview/spec.json)"
```

Screens and what each must show:

| shot | surface | must show |
| --- | --- | --- |
| `a1-packages-top` | admin, top | the global veto list, with body map and reference labelled as not built yet |
| `a5-charts-fixed-count` | admin, package | chart chips + fixed count |
| `a6-themes-fixed-count` | admin, package | theme chips + fixed count |
| `a7-anatomy-reference-caps` | admin, package | body map switch + regions cap; reference switch + regions / per muscle / videos caps |
| `a8-exception-anatomy-reference` | admin, member exception | the same switches and caps, empty meaning "follow the package" |
| `m5-progress-one-chart` | member, Progress | the volume chart and no top-set chart when only `volume` is open |
| `m1-progress-charts-locked` | member, Progress | the closed state when no chart is open |
| `m6-profile-package-detail` | member, Profile | package card listing charts, app messages and their cap |

After the anatomy diff lands, add three screens and inspect them the same way:

| new shot | must show |
| --- | --- |
| member, Progress, anatomy on with `maxRegions: 2` | the map with detail for exactly two regions, the rest listed without detail |
| member, Progress, anatomy closed | the same closed card the charts use (`data-testid="charts-locked"`), not an empty map |
| member, reference open with caps 4/3/1 | four regions, three exercises per muscle, one video per exercise, and no counter anywhere on the screen |

A failure looks like: a different subset on a reload, an empty map instead of the
closed card, a cap of `0` rendering as "everything", or a view counter.

## 4. What must not change

- A member with no assignment still resolves to `legacy_full` (matrix section 9 and
  the client-states section 4).
- A package saved before anatomy existed still normalizes to both closed (matrix
  section 15).
- The global veto still closes both surfaces after resolution (matrix section 15).
- Nothing in the anatomy UI reads or writes a usage counter; the only counters in the
  system are the bot reply budget and the member-send budget.

## 5. Known limitation: the body map is decided in the browser

The package limits for the body map are enforced by the screen, not by the server.

- The map's input is the member's own session logs, which already live on the member's
  device. The regions-per-muscle cap decides how much detail the map draws over that
  local data, so the browser does the cut and the server never sees the result. A member
  who edits the browser's code can draw more regions than their package allows; what
  they get is a differently detailed view of their own logs, not data belonging to
  another account.
- The reference is the opposite case and is already server-decided: `GET
  /api/catalogue/reference` resolves the package on the server, returns only the rows the
  package allows, and reports the limits it applied (`applied.limits`). A tampered
  request can only narrow that answer.
- Offline, the reference falls back to the last cached package answer with its limits
  attached. It does not fall back to an open one.

No body-map endpoint is scoped. If the map ever needs the same server-side guarantee,
the work is a `GET /api/catalogue/map` that returns the aggregated regions under the
server's own policy, and the screen would draw that answer instead of computing it. Until
then this stays a stated limitation rather than a hidden one, and the paid part of the
reference is not affected by it.

## 6. The review screen's shots

| shot | must show |
| --- | --- |
| `r1-review-full` | all three sections on one page, the read-only banner at the top, and no button anywhere below it |
| `r2-review-ar` / `r3-review-en` | the same screen in both languages: the expiring list soonest first with an expired row, an exception in force, an exception that stopped with its subscription, and the change log with a value struck through beside its replacement |
| `r4-preview-section-ar` | the preview card for one member: the package that answered, the layer named per surface, a closed surface marked closed, and an ended subscription flagged |

A failure looks like: a control that saves on the review screen, a preview that
disagrees with the member's own answer, an expired subscription still showing its
exception as in force, or a change log line without the value it replaced.

```
npx vite build --config vite.theme-preview.config.ts
node scripts/entitlements-preview/shoot.mjs '{"root":"dist-preview","shots":[{"name":"r1-review-full","url":"/scripts/entitlements-preview/index.html","lang":"ar","w":430,"scenario":{"panel":"review"},"fullContent":true,"wait":900}]}'
```
