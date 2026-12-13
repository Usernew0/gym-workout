# Subscriptions: state, renewal, and stopping

An assignment is a member's subscription: a package, a start date, an end date, and
now a stop record. This note says what each of those means, because "stopped" and
"ran out" look similar from the outside and are not the same thing.

## State is derived, never stored

There is no `status` field. A stored status and a stored date can disagree, and then
nobody can say which one is true. `subscriptionState()` in
`src/lib/subscriptionLedger.ts` reads the assignment and returns one of five:

| state | what it means | package answering |
| --- | --- | --- |
| `stopped` | an admin ended it, with a reason and a name | the default package |
| `ranOut` | the end date went by; nobody decided anything | the default package |
| `endsToday` | the end date is later today | the member's package |
| `active` | the end date is in the future | the member's package |
| `open` | no end date at all | the member's package |

A stop is checked before the dates, so a subscription stopped yesterday that would
have ended next week reads `stopped`, not `active`.

**Renewed is not a state.** A renewal does not change what state a subscription is in,
it moves the end date. The ledger shows it as a count read back from the change log:
an `expiresAt` change that moved the date forward. A date edited backwards is a
shortening, and it is not counted as a renewal (the log still shows it).

## Stopping is an act; expiry is a date

- A stop records `stoppedAt`, `stoppedBy` and `stopReason`, and access ends at the
  moment it is recorded, not at the end date. The end date is left exactly where it
  was, so a resume puts the member back on the term they already had.
- A stop is refused when there is no reason, when the subscription is already stopped,
  and when the term already ran out (a stop would change nothing).
- A reason with no timestamp is not a stop. `normalizeEntitlementConfig` drops it, so a
  half-written document cannot cut a member off.
- An expiry is nothing but the date passing. There is no job that switches accounts
  off, so there is nothing to miss and nothing is deleted.

## Renewal

The ledger offers terms of 1, 3, 6 or 12 months.

- A term that has not ended is **extended from its own end date**, so the days the
  member has left are not thrown away.
- A term that has ended **starts from today**, so nobody pays for the gap they missed.
- A member with no end date gets one from today; the button reads "set a term" rather
  than "renew".
- Renewing a **stopped** subscription is refused. Resume it first. A renewal that
  quietly cleared a stop would hide a decision someone made.
- Resuming a term that ended while it was stopped is allowed, and the confirmation says
  the term is over and needs a renewal.
- Month arithmetic is done in UTC and clamps to the last day of the target month:
  31 January plus one month is 28 February (29 in a leap year). Every stored end date
  is written at 23:59:59.999Z of its day, which is the convention the panel's date
  fields already used.

## Where it writes

One endpoint: `POST /api/admin/entitlements/subscription`, admin only, body
`{ username, action: 'renew' | 'stop' | 'resume', months?, reason? }`. The server reads
the stored config, applies the action with the pure `applySubscriptionAction`, and saves
through `saveEntitlementConfig` — the same path every other admin change takes, which is
what puts the value before the change into the trail.

Nothing about the dates, the actor or the resulting state comes from the request.

The screen never assumes its own write landed: the answer is the whole saved config and
that is what the table renders next.

## History

Every action leaves one line in the activity log, per member, with `before` and `after`
for each field that changed. Because a resume clears the three stop fields, it writes
its own line, and the stop stays in the history with its reason rather than
disappearing when it is undone.

That is what makes "what did this member's subscription look like in March" answerable:
fold the member's lines up to any point and the field values at that point are the
values they held then.

## Two surfaces, one writer

- `EntitlementReviewPanel` is read-only and stays that way: no button, no field, no
  request of its own, and its fixtures read its source to prove it.
- `SubscriptionLedgerPanel` is the working screen: every client, their state, renew,
  stop, resume. It is the only surface with a write path.
- Both render rows from `buildLedgerRows`, so the table cannot say "active" about a
  subscription the resolver treats as stopped.

## Known limits

- The action saves the whole config, like the panel's own save. Two admins acting at the
  same second can lose one change; that limitation is the existing save's, not new here.
- The renewal count is read from the change log the review endpoint returns (the newest
  400 lines). A member with more than 400 entitlement changes behind them would
  undercount.
- A per-override expiry date is still not implemented: an exception lives and dies with
  its assignment.
