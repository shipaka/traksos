# P12-02 T5 — contact assignment generation candidate

Existing T4 driver-only arrival authority already requires a canonical irreversible scope epoch.
This isolated stage adds a provider, not a new contact ledger or a public endpoint.
An exact tuple of four persisted positive bigint generations binds the order, vehicle, owner and
assigned driver. The existing per-order transaction and shared row locks must remain held through
the command or read transaction. No client data decides the generation.

## Inactive database design

The candidate SQL adds columns to existing rows. A single non-cycling database sequence produces
fresh generations on inserts and relevant authority changes. Thus driver A → B → A or role removal
and restoration cannot reuse the previous tuple in an uninterrupted protected database.
Ordinary updates cannot directly choose a generation. Accepted → en_route with unchanged identity
preserves the epoch; every other status change invalidates conservatively. Unassigned vehicles,
missing relationships and unsupported roles remain denied by the T4 authority.

## Acceptance and rollout blockers

- SQL is intentionally outside migrations; the adapter is not mounted. Do not activate until the
  real schema and all writers (including organization membership, transfers, user deletion,
  phone verification, administrative preview and trigger ordering) are reviewed. T4 currently
  handles only direct fleet-owner/driver relationships, not mechanic or payer scope.
- A separately verified deployment gate must pin schema, sequence, trigger functions, permissions
  and authority policy, with runtime unable to disable triggers, reset the sequence, alter schema,
  impersonate the owner or truncate tables. Sequence exhaustion must fail closed.
- Backup restore, failover to a stale replica or manual sequence reset can resurrect an old tuple:
  require independent deployment fencing and invalidate historical contact grants before reactivation.
  This stage does not implement that operator control, so no restore safety claim is made.
- Confirm migration size, backfill locks, trigger side effects and canonical lock order in real PG.
  Test actual concurrent accept/read vs reassignment, blocked/restored users, A-B-A transitions,
  order terminal/reopen, insert/delete/recreate, direct generation writes and transaction rollback.
  Synthetic tests only exercise the TS provider, not SQL or deployment authorization.
- Review conservative withdrawal behavior after invalidation: old consent is unusable, and
  historical explicit withdrawal/receipt semantics require separate acceptance. No notification
  delivery, financial rights, UI, masked call routing or production changes in T5.
