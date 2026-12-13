# Catalogue API

The endpoint the reference screen reads. The server resolves the member's package
itself and returns the rows that package allows; a count or a list in the request can
only narrow that, never raise it.

```
GET /api/catalogue/reference?muscle=chest[&regions=n&exercises=n&videos=n]
Authorization: Bearer <session token>
```

- The member comes from the session token. There is no username parameter and the
  request cannot name another account.
- `regions`, `exercises`, `videos` are optional requests. Each is clamped to the
  package limit, so asking for 99 against a cap of 2 returns 2. A negative or
  non-numeric value is ignored.
- An uncapped package reports `null` (unlimited) in `applied.limits`, never the
  number the client asked for, so a screen cannot mistake its own request for a
  package limit.
- Nothing here is metered. Opening or refreshing the reference spends nothing; the
  only counters in the system are the bot reply budget and the member-send budget.

## Where the rows sit

```
body.section.regions[]                          region, label {en,ar}, labelKey, angles[], exerciseCount
body.section.regions[].angles[]                 angle, label {en,ar}, exercises[]
body.section.regions[].angles[].exercises[]     the exercise row
```

Muscle is on the section (`body.section.muscle`), repeated at the top as
`body.muscle`; it is not repeated on every row.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | catalogue id, e.g. `ex.barbell-bench-press` |
| `name` | `{ en, ar }` | display name in both languages |
| `region` | string | the region this exercise trains for this muscle |
| `angle` | string | e.g. `flat`, `incline`, `decline`, `horizontal` |
| `pattern` | string | e.g. `press`, `fly` |
| `equipment` | string | e.g. `barbell`, `dumbbell`, `machine`, `cable`, `bodyweight` |
| `primaryForMuscle` | boolean | true when this muscle is the exercise's primary |
| `videoSlots` | number \| null | videos this row may show: `null` = unlimited, `0` = none, `n` = that many |
| `videos` | `{ title, url }[]` | the clips the member may see on this exercise: approved rows only, newest decision first, never more than `videoSlots`, `[]` when nothing is approved |

Section-level values a screen can quote: `totalExercises`, `hiddenByRegionCap`,
`hiddenByExerciseCap`, `capped` (boolean), `source` (`package` | `member-override` |
`default`).

`applied` states what the server enforced: `applied.limits.regionsPerMuscle`,
`applied.limits.exercisesPerMuscle`, `applied.limits.videosPerExercise`,
`applied.source`, `applied.packageId`.

## Videos on a reference row

Every exercise row carries `videos`, the clips the member may see on it.

- It is always an array. `[]` means nothing is approved for that exercise yet, and the
  screen renders the exercise with no clip rather than a placeholder or a link.
- It holds **approved rows only**. A `verified`, `proposed` or `rejected` video never
  reaches a member, whatever the package allows: `verified` means someone checked the
  link, not that the owner said yes.
- **Newest decision first.** Two approved clips on the same exercise come back with the
  later decision first, so a screen that shows only the first one shows the current pick.
- **Never more than `videoSlots`.** The package cap trims the list; `videoSlots` is a
  cap, never a floor. `0` or a closed reference means no clips at all, `null` means no
  cap. The list is trimmed, never padded: an exercise with two approved clips under a cap
  of one returns one.
- Nothing here is metered. Reading the list, or a clip, spends nothing.

The row below is the literal `ex.barbell-bench-press` entry from the capture in section 7
(package cap of one video, two approved decisions on that exercise):

```json
{
  "id": "ex.barbell-bench-press",
  "name": {
    "en": "Barbell Bench Press",
    "ar": "بنش برس بالبار"
  },
  "region": "chest-mid",
  "angle": "flat",
  "pattern": "press",
  "equipment": "barbell",
  "primaryForMuscle": true,
  "videoSlots": 1,
  "videos": [
    {
      "title": "Bench Press technique, second look",
      "url": "https://www.youtube.com/watch?v=rT7DgCr-3pg"
    }
  ]
}
```

## Status codes

| Status | When | `code` |
| --- | --- | --- |
| 200 | rows returned | — |
| 400 | `muscle` is missing or unknown | `unknown_muscle` |
| 401 | no session token, or an invalid one | — |
| 403 | the package closes the reference, or an admin closed it globally | `reference_closed` |
| 405 | any method other than GET | — |

A refusal carries no `section` and no `applied`: there is nothing to render and
nothing to leak.

## Captured bodies

Every block below is the literal response body from a running Express server over
real HTTP, with real signed session tokens. The capped, unassigned and vetoed cases
use an in-memory entitlement fixture, because the package config lives in Firestore
and this environment has no live Firebase.

Cases 1 to 6 run with an empty catalogue admin store, so `videos` is `[]` on every row
there. Case 7 is the same endpoint with approved rows in the store, and is the capture
the videos field is read from.

### 1. Capped package (2 regions / 3 exercises / 1 video), request asks 99/99/99

```json
{
  "status": 200,
  "body": {
    "success": true,
    "muscle": "chest",
    "section": {
      "muscle": "chest",
      "label": {
        "en": "Chest",
        "ar": "الصدر"
      },
      "labelKey": "catalog.muscle.chest",
      "bodyView": "front",
      "regions": [
        {
          "region": "chest-upper",
          "label": {
            "en": "Upper chest",
            "ar": "أعلى الصدر"
          },
          "labelKey": "catalog.region.chest-upper",
          "angles": [
            {
              "angle": "incline",
              "label": {
                "en": "Incline",
                "ar": "مائل لأعلى"
              },
              "exercises": [
                {
                  "id": "ex.incline-barbell-bench-press",
                  "name": {
                    "en": "Incline Barbell Bench Press",
                    "ar": "بنش برس مائل بالبار"
                  },
                  "region": "chest-upper",
                  "angle": "incline",
                  "pattern": "press",
                  "equipment": "barbell",
                  "primaryForMuscle": true,
                  "videoSlots": 1,
                  "videos": []
                },
                {
                  "id": "ex.incline-dumbbell-press",
                  "name": {
                    "en": "Incline Dumbbell Press",
                    "ar": "بنش برس مائل بالدمبل"
                  },
                  "region": "chest-upper",
                  "angle": "incline",
                  "pattern": "press",
                  "equipment": "dumbbell",
                  "primaryForMuscle": true,
                  "videoSlots": 1,
                  "videos": []
                }
              ]
            }
          ],
          "exerciseCount": 2
        },
        {
          "region": "chest-mid",
          "label": {
            "en": "Mid chest",
            "ar": "منتصف الصدر"
          },
          "labelKey": "catalog.region.chest-mid",
          "angles": [
            {
              "angle": "flat",
              "label": {
                "en": "Flat",
                "ar": "مستوي"
              },
              "exercises": [
                {
                  "id": "ex.barbell-bench-press",
                  "name": {
                    "en": "Barbell Bench Press",
                    "ar": "بنش برس بالبار"
                  },
                  "region": "chest-mid",
                  "angle": "flat",
                  "pattern": "press",
                  "equipment": "barbell",
                  "primaryForMuscle": true,
                  "videoSlots": 1,
                  "videos": []
                }
              ]
            }
          ],
          "exerciseCount": 1
        }
      ],
      "hiddenByRegionCap": 1,
      "hiddenByExerciseCap": 3,
      "totalExercises": 3,
      "capped": true,
      "source": "package"
    },
    "applied": {
      "limits": {
        "regionsPerMuscle": 2,
        "exercisesPerMuscle": 3,
        "videosPerExercise": 1
      },
      "source": "package",
      "packageId": "capped"
    }
  }
}
```

### 2. Member with no assignment and no config (uncapped)

```json
{
  "status": 200,
  "body": {
    "success": true,
    "muscle": "chest",
    "section": {
      "muscle": "chest",
      "label": {
        "en": "Chest",
        "ar": "الصدر"
      },
      "labelKey": "catalog.muscle.chest",
      "bodyView": "front",
      "regions": [
        {
          "region": "chest-upper",
          "label": {
            "en": "Upper chest",
            "ar": "أعلى الصدر"
          },
          "labelKey": "catalog.region.chest-upper",
          "angles": [
            {
              "angle": "incline",
              "label": {
                "en": "Incline",
                "ar": "مائل لأعلى"
              },
              "exercises": [
                {
                  "id": "ex.incline-barbell-bench-press",
                  "name": {
                    "en": "Incline Barbell Bench Press",
                    "ar": "بنش برس مائل بالبار"
                  },
                  "region": "chest-upper",
                  "angle": "incline",
                  "pattern": "press",
                  "equipment": "barbell",
                  "primaryForMuscle": true,
                  "videoSlots": null,
                  "videos": []
                },
                {
                  "id": "ex.incline-dumbbell-press",
                  "name": {
                    "en": "Incline Dumbbell Press",
                    "ar": "بنش برس مائل بالدمبل"
                  },
                  "region": "chest-upper",
                  "angle": "incline",
                  "pattern": "press",
                  "equipment": "dumbbell",
                  "primaryForMuscle": true,
                  "videoSlots": null,
                  "videos": []
                }
              ]
            }
          ],
          "exerciseCount": 2
        },
        {
          "region": "chest-mid",
          "label": {
            "en": "Mid chest",
            "ar": "منتصف الصدر"
          },
          "labelKey": "catalog.region.chest-mid",
          "angles": [
            {
              "angle": "flat",
              "label": {
                "en": "Flat",
                "ar": "مستوي"
              },
              "exercises": [
                {
                  "id": "ex.barbell-bench-press",
                  "name": {
                    "en": "Barbell Bench Press",
                    "ar": "بنش برس بالبار"
                  },
                  "region": "chest-mid",
                  "angle": "flat",
                  "pattern": "press",
                  "equipment": "barbell",
                  "primaryForMuscle": true,
                  "videoSlots": null,
                  "videos": []
                },
                {
                  "id": "ex.pec-deck",
                  "name": {
                    "en": "Pec Deck",
                    "ar": "بيك ديك"
                  },
                  "region": "chest-mid",
                  "angle": "flat",
                  "pattern": "fly",
                  "equipment": "machine",
                  "primaryForMuscle": true,
                  "videoSlots": null,
                  "videos": []
                },
                {
                  "id": "ex.push-up",
                  "name": {
                    "en": "Push-Up",
                    "ar": "بوش أب"
                  },
                  "region": "chest-mid",
                  "angle": "flat",
                  "pattern": "press",
                  "equipment": "bodyweight",
                  "primaryForMuscle": true,
                  "videoSlots": null,
                  "videos": []
                }
              ]
            },
            {
              "angle": "horizontal",
              "label": {
                "en": "Horizontal",
                "ar": "أفقي"
              },
              "exercises": [
                {
                  "id": "ex.cable-fly",
                  "name": {
                    "en": "Cable Fly",
                    "ar": "فتح بالكابل"
                  },
                  "region": "chest-mid",
                  "angle": "horizontal",
                  "pattern": "fly",
                  "equipment": "cable",
                  "primaryForMuscle": true,
                  "videoSlots": null,
                  "videos": []
                }
              ]
            }
          ],
          "exerciseCount": 4
        },
        {
          "region": "chest-lower",
          "label": {
            "en": "Lower chest",
            "ar": "أسفل الصدر"
          },
          "labelKey": "catalog.region.chest-lower",
          "angles": [
            {
              "angle": "decline",
              "label": {
                "en": "Decline",
                "ar": "مائل لأسفل"
              },
              "exercises": [
                {
                  "id": "ex.decline-bench-press",
                  "name": {
                    "en": "Decline Bench Press",
                    "ar": "بنش برس منحدر بالبار"
                  },
                  "region": "chest-lower",
                  "angle": "decline",
                  "pattern": "press",
                  "equipment": "barbell",
                  "primaryForMuscle": true,
                  "videoSlots": null,
                  "videos": []
                }
              ]
            }
          ],
          "exerciseCount": 1
        }
      ],
      "hiddenByRegionCap": 0,
      "hiddenByExerciseCap": 0,
      "totalExercises": 7,
      "capped": false,
      "source": "default"
    },
    "applied": {
      "limits": {
        "regionsPerMuscle": null,
        "exercisesPerMuscle": null,
        "videosPerExercise": null
      },
      "source": "default",
      "packageId": "legacy_full"
    }
  }
}
```

### 3. Global veto on the reference

```json
{
  "status": 403,
  "body": {
    "success": false,
    "error": "The exercise reference is not part of your package.",
    "code": "reference_closed"
  }
}
```

### 4. No session

```json
{
  "status": 401,
  "body": {
    "success": false,
    "error": "Unauthorized"
  }
}
```

### 5. Unknown muscle

```json
{
  "status": 400,
  "body": {
    "success": false,
    "error": "Unknown muscle.",
    "code": "unknown_muscle"
  }
}
```

### 6. Non-GET method

```json
{
  "status": 405,
  "body": {
    "success": false,
    "error": "Method not allowed"
  }
}
```

### 7. Approved clips only: one video slot, two approved decisions on one exercise

```json
{
  "status": 200,
  "body": {
    "success": true,
    "muscle": "chest",
    "section": {
      "muscle": "chest",
      "label": {
        "en": "Chest",
        "ar": "الصدر"
      },
      "labelKey": "catalog.muscle.chest",
      "bodyView": "front",
      "regions": [
        {
          "region": "chest-upper",
          "label": {
            "en": "Upper chest",
            "ar": "أعلى الصدر"
          },
          "labelKey": "catalog.region.chest-upper",
          "angles": [
            {
              "angle": "incline",
              "label": {
                "en": "Incline",
                "ar": "مائل لأعلى"
              },
              "exercises": [
                {
                  "id": "ex.incline-barbell-bench-press",
                  "name": {
                    "en": "Incline Barbell Bench Press",
                    "ar": "بنش برس مائل بالبار"
                  },
                  "region": "chest-upper",
                  "angle": "incline",
                  "pattern": "press",
                  "equipment": "barbell",
                  "primaryForMuscle": true,
                  "videoSlots": 1,
                  "videos": []
                },
                {
                  "id": "ex.incline-dumbbell-press",
                  "name": {
                    "en": "Incline Dumbbell Press",
                    "ar": "بنش برس مائل بالدمبل"
                  },
                  "region": "chest-upper",
                  "angle": "incline",
                  "pattern": "press",
                  "equipment": "dumbbell",
                  "primaryForMuscle": true,
                  "videoSlots": 1,
                  "videos": []
                }
              ]
            }
          ],
          "exerciseCount": 2
        },
        {
          "region": "chest-mid",
          "label": {
            "en": "Mid chest",
            "ar": "منتصف الصدر"
          },
          "labelKey": "catalog.region.chest-mid",
          "angles": [
            {
              "angle": "flat",
              "label": {
                "en": "Flat",
                "ar": "مستوي"
              },
              "exercises": [
                {
                  "id": "ex.barbell-bench-press",
                  "name": {
                    "en": "Barbell Bench Press",
                    "ar": "بنش برس بالبار"
                  },
                  "region": "chest-mid",
                  "angle": "flat",
                  "pattern": "press",
                  "equipment": "barbell",
                  "primaryForMuscle": true,
                  "videoSlots": 1,
                  "videos": [
                    {
                      "title": "Bench Press technique, second look",
                      "url": "https://www.youtube.com/watch?v=rT7DgCr-3pg"
                    }
                  ]
                }
              ]
            }
          ],
          "exerciseCount": 1
        }
      ],
      "hiddenByRegionCap": 1,
      "hiddenByExerciseCap": 3,
      "totalExercises": 3,
      "capped": true,
      "source": "package"
    },
    "applied": {
      "limits": {
        "regionsPerMuscle": 2,
        "exercisesPerMuscle": 3,
        "videosPerExercise": 1
      },
      "source": "package",
      "packageId": "one-video"
    }
  }
}
```

## Route proof on the real server

Booted `server.ts` itself (production mode, `SESSION_SECRET` set, no Firestore
config, so the caller resolves to `legacy_full`) and called the mounted route:

| Request | Result |
| --- | --- |
| `GET /api/catalogue/reference?muscle=chest&regions=99&exercises=99` with a member token | `200`, `applied.packageId` = `legacy_full`, `applied.limits` = `{"regionsPerMuscle": null, "exercisesPerMuscle": null, "videosPerExercise": null}`, `section.totalExercises` = 7 |
| `POST /api/catalogue/reference?muscle=chest` | `405 {"success":false,"error":"Method not allowed"}` |
| `GET ...?muscle=nope` | `400 {"code":"unknown_muscle"}` |
| `GET ...` with no token | `401 {"success":false,"error":"Unauthorized"}` |

The route is mounted with `app.all` in `server.ts`, so Express answers 405 itself
instead of 404, and `vercel.json` rewrites `/api/catalogue/reference` to the same
handler in `api/catalogue.ts`.

## Reproducing the capture

```
npx tsx scripts/catalogue-response-shapes.ts     # prints every body above
npx tsx scripts/catalogue-endpoint-live.ts       # 18 checks against a live Express app
```

## Admin endpoint (built, not deployed)

`docs/catalogue-admin-api.md` is the contract the anatomy side wrote; this is what the
server now answers. It is mounted in `server.ts` and reachable through `api/catalogue.ts`
and the `vercel.json` rewrites, and every write goes through one policy module.

```
GET  /api/catalogue/admin/exercises       list + effective video per row
POST /api/catalogue/admin/exercises       one catalogue-field decision
GET  /api/catalogue/admin/videos?exerciseId=...   one exercise's decision history
POST /api/catalogue/admin/videos          one video decision
POST /api/catalogue/admin/videos/bulk     many decisions, one row per item, 207
```

| Piece | File |
| --- | --- |
| routes, auth, body handling | `server/catalogueAdminApi.ts` |
| append-only rule, staleness, validation | `server/catalogueAdminPolicy.ts` |
| storage (Firestore + in-memory) | `server/catalogueAdminStore.ts` |
| fixtures (90 checks, real HTTP) | `scripts/catalogue-admin-endpoint.ts` |

Auth is a session token plus `role === 'admin'`, from the `Authorization` header or a
`session` / `token` / `auth` cookie. No token is `401 {"error":"Unauthorized"}`; a
signed-in non-admin is `403 {"error":"Admin access required","code":"admin_only"}`. The
app currently sends the bearer header, so the cookie path is there for the contract and
is exercised by the fixtures, not by the member shell.

### Where decisions live

Append-only, one document per decision:

```
catalogueVideoRows      one row per video decision
catalogueExerciseRows   one row per catalogue-field decision
adminSettings/catalogueSeq   { video: n, exercise: n }
```

`seq` is taken inside the same transaction that writes the row. Nothing is updated or
deleted; a correction is a new row whose `replaces` names the row it supersedes. The
shipped seed is never stored, so re-importing it cannot un-reject or un-approve
anything: a stored decision always beats a seed row for the same key.

### What the server owns

`reviewedBy` is the signed-in admin's username and `checkedAt` is the server's clock.
Both fields are dropped from the request before the row is built, not overwritten after,
so a client that sends its own audit trail changes nothing. In a bulk, every row in the
batch shares one reviewer and one `checkedAt`, which is what makes a batch auditable as
a batch.

A decision must name what it replaces. If `replaces` is not the newest row's ref, the
write is `409 stale_decision` and the earlier decision stands. The server never silently
overwrites another admin's decision.

### Codes this server adds to the contract

The contract names `invalid_video_url`, `unknown_exercise`, `stale_decision` and
`admin_only`. These are the rest, all `400` unless noted:

| code | when |
| --- | --- |
| `invalid_status` | a video status that is not proposed / verified / approved / rejected |
| `invalid_field` | a name missing `en` or `ar`, an unknown angle / pattern / equipment, or a video decision with no title |
| `review_required` | `muscle` or `region` sent without `"reviewed": true` |
| `region_muscle_mismatch` | a region that is not a region of the muscle in the same body |
| `invalid_body` | no JSON body, or `decisions` missing / empty on the bulk path |
| `missing_exercise_id` | `GET .../videos` without `exerciseId` |
| `stale_decision` | also `409`, and also used for an exercise decision whose `replaces` is superseded |

In a bulk, a result row is `written`, `stale_decision`, or `refused` with the code that
refused it. `written` counts only the rows actually stored, so a partial batch is
readable at a glance.

### Member side: approved clips only

`GET /api/catalogue/reference` keeps its contract; each exercise row gains `videos`.
The field is specified once, in "Videos on a reference row" above, and captured in
section 7. What the admin side owes it: a row only reaches a member once its effective
status is `approved`, so the admin's `verified` step is what makes a clip eligible and
the approval is what releases it.

### Reproducing the proof

```
npx tsx scripts/catalogue-admin-endpoint.ts      # 90 checks over real HTTP
```

The script mounts the three handlers on Express with the in-memory store and a real
signed admin token. It covers the four cases the contract names: a client sending its own
reviewer and timestamp, a bulk with one stale item and the rest landing, a non-admin
caller, and a rejected row staying rejected when an older row is re-sent. It also checks
the member endpoint only ever sends approved clips.

### Not covered by that proof

- The Firestore store (`firestoreCatalogueAdminStore`) is written but never exercised:
  no live Firebase write was allowed for this task. The fixtures run the same policy
  against `memoryCatalogueAdminStore`, so the decision logic is proven; the storage
  path is not.
- `apiRepository` in `src/lib/exerciseCatalog/library/repository.ts` still refuses. That
  file belongs to the anatomy workstream, so filling the client adapter is their change,
  not this one.
- Nothing is deployed: no push, no deploy, no live Firebase write.
