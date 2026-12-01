-- CANDIDATE ONLY. Requires TECHBASE_ECU_INDEX_CANDIDATE.sql.
-- All source-review writers serialize on techbase_ecu_index_state FOR UPDATE.
-- Search readers lock that same singleton FOR SHARE through their read.
create table techbase_ecu_source_reviews (
  row_digest text not null check(row_digest ~ '^[0-9a-f]{64}$'),
  revision integer not null check(revision>0),
  decision_id text not null unique check(length(decision_id) between 1 and 120),
  snapshot_id uuid references techbase_ecu_snapshots(id),
  action text not null check(action in ('grant','revoke')),
  reviewed_on date,
  valid_until date,
  evidence_id text not null check(length(evidence_id) between 1 and 120),
  recorded_at timestamptz not null default now(),
  primary key(row_digest,revision),
  check((action='grant' and snapshot_id is not null and reviewed_on is not null and valid_until is not null
      and valid_until>reviewed_on) or
    (action='revoke' and snapshot_id is null and reviewed_on is null and valid_until is null))
);
-- Restrict table writes to the approved service account. No public/admin UI
-- direct mutation, no UPDATE or DELETE path in the candidate service.
