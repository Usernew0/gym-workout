# Catalogue admin API (contract)

The admin screen needs somewhere to write. This is the contract for the server side; the
client adapter (`apiRepository` in `src/lib/exerciseCatalog/library/repository.ts`) fills in
against it without the member screen changing.

Two rules run through every endpoint:

- **Append-only.** A decision is a new row. Nothing is updated or deleted, so history keeps
  every earlier decision with its own reviewer and timestamp. A rejection therefore cannot
  be undone by a re-import or by a later seed.
- **The server owns identity and time.** `reviewedBy` is the authenticated admin's username
  and `checkedAt` is the server's clock. A client that sends either is ignored, not merged.

## Auth

Session cookie (or bearer token) plus the admin role. Anything else:

| status | body |
| --- | --- |
| 401 | `{ "success": false, "error": "Unauthorized" }` |
| 403 | `{ "success": false, "error": "Admin access required", "code": "admin_only" }` |

## GET /api/catalogue/admin/exercises

Query: `muscle`, `status` (`draft` | `reviewed` | `retired`), `videoStatus`
(`none` | `proposed` | `verified` | `approved` | `rejected`), `q`, `limit` (default 50,
max 200), `cursor`.

```json
{
  "success": true,
  "total": 42,
  "exercises": [
    {
      "id": "ex.barbell-bench-press",
      "name": { "en": "Barbell Bench Press", "ar": "بنش برس بالبار" },
      "muscle": "chest",
      "region": "chest-mid",
      "angle": "flat",
      "pattern": "press",
      "equipment": "barbell",
      "primaryForMuscle": true,
      "status": "reviewed",
      "reviewedBy": "agent seed-v1",
      "checkedAt": "2026-12-13T00:00:00.000Z",
      "video": {
        "key": "ex.barbell-bench-press|vcBig73ojpE",
        "url": "https://www.youtube.com/watch?v=vcBig73ojpE",
        "title": "How To Get A Huge Bench Press with Perfect Technique",
        "channel": "Jeff Nippard",
        "status": "verified",
        "reviewedBy": "agent seed-v1",
        "checkedAt": "2026-12-13T00:00:00.000Z"
      }
    }
  ],
  "cursor": "ex.cable-pullover"
}
```

`video` is the effective row: the newest decision, or `null` when the exercise has none.

## GET /api/catalogue/admin/videos?exerciseId=ex.barbell-bench-press

History for one exercise, newest first. This is what the admin's "history" view reads and
what a support question ("who rejected this?") is answered from.

```json
{
  "success": true,
  "rows": [
    { "key": "ex.barbell-bench-press|vcBig73ojpE", "status": "approved", "reviewedBy": "ebrahim", "checkedAt": "2026-12-20T09:00:00.000Z", "note": "second look, form is fine", "replaces": "ex.barbell-bench-press|vcBig73ojpE#3", "origin": "admin" },
    { "key": "ex.barbell-bench-press|vcBig73ojpE", "status": "rejected", "reviewedBy": "ebrahim", "checkedAt": "2026-12-13T22:10:00.000Z", "note": "bar path does not match the reviewed setup", "replaces": "ex.barbell-bench-press|vcBig73ojpE#seed", "origin": "admin" },
    { "key": "ex.barbell-bench-press|vcBig73ojpE", "status": "verified", "reviewedBy": "agent seed-v1", "checkedAt": "2026-12-13T00:00:00.000Z", "origin": "seed" }
  ]
}
```

## POST /api/catalogue/admin/videos

One decision.

```json
{ "exerciseId": "ex.cable-fly", "url": "https://www.youtube.com/watch?v=60Ai9_c60xg", "title": "Cable Flye", "status": "approved", "note": "matches the reviewed setup", "replaces": "ex.cable-fly|60Ai9_c60xg#seed" }
```

- 201 `{ "success": true, "row": { ...stored row with key, seq, reviewedBy, checkedAt... } }`
- 400 `{ "success": false, "error": "Unrecognised video URL", "code": "invalid_video_url" }`
- 400 `{ "success": false, "error": "Unknown exercise", "code": "unknown_exercise" }`
- 409 `{ "success": false, "error": "That decision has been superseded", "code": "stale_decision" }`
  when `replaces` is not the newest row's ref. The admin reloads and decides again; the
  server never silently overwrites someone else's decision.

## POST /api/catalogue/admin/videos/bulk

The screen's bulk approve. It sends exactly the rows it showed, and the server writes one
row per item with the same reviewer and the same `checkedAt`.

```json
{ "decisions": [
  { "exerciseId": "ex.barbell-bench-press", "url": "https://www.youtube.com/watch?v=vcBig73ojpE", "title": "How To Get A Huge Bench Press with Perfect Technique", "status": "approved", "replaces": "ex.barbell-bench-press|vcBig73ojpE#seed" },
  { "exerciseId": "ex.incline-dumbbell-press", "url": "https://www.youtube.com/watch?v=5CECBjd7HLQ", "title": "Incline Dumbbell Press", "status": "approved", "replaces": "ex.incline-dumbbell-press|5CECBjd7HLQ#seed" }
] }
```

- 207 `{ "success": true, "written": 2, "results": [ { "key": "...", "status": "written" }, { "key": "...", "status": "stale_decision" } ] }`

All-or-nothing is deliberately not offered: one stale row must not block the other nine,
and the response names which ones landed.

## POST /api/catalogue/admin/exercises

A catalogue field decision (names, angle, pattern, equipment, primary flag, status).
Muscle and region are accepted only with `"reviewed": true` in the body, because moving an
exercise changes what the body map credits.

```json
{ "exerciseId": "ex.machine-chest-press", "name": { "en": "Machine Chest Press", "ar": "بنش برس جهاز" }, "angle": "flat", "pattern": "press", "equipment": "machine", "primaryForMuscle": true, "status": "reviewed", "note": "reviewed against the machine's fixed path" }
```

201 with the stored row, same shape as a video row's envelope.

## What the member endpoint does with this

`GET /api/catalogue/reference` keeps its current contract. The only change: `videoSlots`
selects from rows whose effective status is `approved`, newest decision first. A video that
is `verified` or `rejected` is never sent to a member, and `videoSlots` remains a cap, never
a floor.
