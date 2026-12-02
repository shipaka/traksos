-- P12-07 AF: review only, not an active migration.
-- Partial index for the bounded terminal candidate query.
-- Existing monitor budget(bucket) index already supports its cutoff.
create index fleet_lease_reminder_queue_terminal_retention
  on fleet_lease_reminder_queue(business_day,grant_revision)
  where state in ('done','exhausted')
    and claim_token is null and lease_until is null;
-- Validate EXPLAIN on representative data and role isolation before activation.
-- No grants, no deletes, no receipt retention policy in this candidate.
