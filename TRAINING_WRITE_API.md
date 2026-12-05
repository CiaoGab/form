# Proposed training synchronization contract

FORM v1.4 keeps workout edits and the pending synchronization queue on the device. This document proposes an API for backend review. The current frontend sends no training write requests.

## Request

`POST /training/session-sync` with the existing device bearer credential and `Content-Type: application/json`. The Worker would authenticate the device, validate the request, and forward the snapshot and server-only API key to an Apps Script action named `upsertSessionSnapshot`.

```json
{
  "schemaVersion": 1,
  "mutationId": "session-uuid:12",
  "sequence": 12,
  "session": {
    "sessionId": "session-uuid",
    "date": "2026-12-07",
    "startedAt": 1796655600000,
    "finishedAt": 1796657400000,
    "durationMs": 1800000,
    "status": "partial",
    "notes": "Workout note",
    "planSnapshot": {
      "source": "sheet",
      "workoutId": "upper-a",
      "title": "Upper A — Strength",
      "revision": "opaque-sheet-revision",
      "location": "Gym",
      "notes": "",
      "blocks": []
    },
    "blocks": []
  },
  "sets": [],
  "activities": []
}
```

The arrays are empty in the example. The device is the author of a session and uses UUIDs for its session, logged blocks, sets, and activities. `sequence` is a positive, monotonically increasing safe integer per session. `mutationId` is the combination of session ID and sequence. Dates use `YYYY-MM-DD` for the selected training date. Timestamps and elapsed durations use integer milliseconds. Activity durations use seconds. Session status is `in_progress`, `partial`, or `complete`.

| Table | Stable key | Snapshot content |
| --- | --- | --- |
| Workout Sessions | `sessionId` | Date, start and finish timestamps, elapsed time, status, notes, the original prescription and revision, and the current block log. |
| Set Logs | `setId` | Session, logged block and prescribed block IDs, performed exercise ID, ordinal, set kind, load, reps, RIR, unit, load mode, and completion timestamp. Only performed sets are included. |
| Activity Logs | `activityId` | Session, logged block and prescribed block IDs, performed exercise ID, cardio or mobility, start and completion timestamps, actual duration, and notes. Incomplete activities have a null completion timestamp. |

The prescription snapshot includes the ordered blocks, each prescribed exercise, notes, grouping and set or duration targets. The current block log retains the performed exercise ID, setup, notes, skip reason, comfort, and the retired flag for substitutions. `planBlockIndex` is the zero-based position in the immutable snapshot and distinguishes blocks with missing or repeated Sheet IDs. A new Sheet revision affects future sessions. A submitted session retains the revision captured when it started.

## Acceptance, retry, and conflict

- Validate the complete payload, limits, IDs, timestamps, and referential integrity before changing any row. Reject any attempt to replace an imported legacy session or mutate another session's child IDs. Treat user strings as literal cell values.
- Apply each accepted snapshot atomically across the three tables and the acceptance metadata. Use a server-side lock for deduplication and sequence checks, then an atomic Sheets batch for the writes. Children omitted from a newer snapshot are removed only for the same client-owned session. This covers undoing completion and removing a set.
- A duplicate request with the same mutation ID and content returns the recorded success without adding rows. Reusing a mutation ID with different content returns HTTP 409. A sequence older than the current accepted sequence also returns 409 and does not overwrite the newer session.
- Successful response shape is `{"ok":true,"sessionId":"session-uuid","mutationId":"session-uuid:12","acceptedSequence":12}`. Validation errors return HTTP 400 with a stable error code and field path. A missing or rejected bearer token returns 401.
- When an uploader is added, it should retry transport errors, 429, and 5xx using the same mutation ID and bounded backoff. On acknowledgement, it should remove an outbox entry only if the acknowledged sequence is still its latest local sequence. A conflict requires reconciliation and must retain the local workout. A newer local edit may replace an unsent snapshot in the queue.

Before enabling the uploader, confirm the Sheets column mappings and storage for the original prescription and latest acceptance metadata. Test atomic failure, retry after a lost response, out-of-order edits, deletions, and preservation of legacy rows against a nonproduction workbook.
