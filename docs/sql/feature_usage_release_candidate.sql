-- CANDIDATE ONLY. Not in server/migrations; do not run on production.
-- Separate reviewed publication role must own approval insertion and selection.
-- Runtime report role: SELECT approvals/selection/revocations, budget read/write only.
-- Neither runtime nor publisher may UPDATE/DELETE approved or revoked records.
create table analytics_feature_release_approvals (
  release_id text primary key check (release_id ~ '^[a-zA-Z0-9_.:-]{1,80}$'),
  source_sha256 text not null check (source_sha256 ~ '^[a-f0-9]{64}$'),
  report_sha256 text not null check (report_sha256 ~ '^[a-f0-9]{64}$'),
  approved_at timestamptz not null,
  valid_until timestamptz not null check (valid_until > approved_at),
  -- References to independent canonical source/disclosure decisions, not raw data.
  source_evidence_ref text not null check (length(source_evidence_ref) between 1 and 200),
  disclosure_review_ref text not null check (length(disclosure_review_ref) between 1 and 200)
);
create table analytics_feature_release_revocations (
  release_id text primary key references analytics_feature_release_approvals(release_id),
  revoked_at timestamptz not null default clock_timestamp(),
  review_ref text not null check (length(review_ref) between 1 and 200)
);
create table analytics_feature_release_selection (
  singleton boolean primary key default true check (singleton),
  release_id text not null references analytics_feature_release_approvals(release_id)
);
create function analytics_feature_release_immutable() returns trigger
language plpgsql as $$
begin
  raise exception 'immutable feature review evidence';
end;
$$;
create trigger feature_approval_immutable
before update or delete on analytics_feature_release_approvals
for each row execute function analytics_feature_release_immutable();
create trigger feature_revocation_immutable
before update or delete on analytics_feature_release_revocations
for each row execute function analytics_feature_release_immutable();

-- One counter per actor plus one global counter. All admin analytics readers
-- must adopt the same lock, limits and namespace for shared enforcement.
create table analytics_admin_read_budget (
  budget_key text primary key check (
    budget_key = 'global' or budget_key ~ '^actor:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
  ),
  minute_epoch bigint not null check (minute_epoch >= 0),
  used integer not null check (used between 1 and 10000)
);
-- Reviewed maintenance must prune expired actor counters under the same advisory
-- transaction lock. Never prune the current minute, including on clock rollback.
-- Real database roles, grants, retention and operational publication/revocation
-- procedure must be approved before installing this schema.
