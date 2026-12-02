-- CANDIDATE ONLY. Requires reviewed ltv_security schema from grant candidate I.
-- Install in a single administrative transaction. Never run as an app migration.
-- Three independent roles: frozen source publisher, source reviewer, disclosure
-- reviewer. A fourth selector/revoker is outside the runtime application.
create table ltv_security.ltv_frozen_payloads (
  release_id text primary key check (release_id ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  scope_id text not null check (scope_id ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  members jsonb not null check (jsonb_typeof(members)='array' and jsonb_array_length(members)<=5000),
  revenue jsonb not null check (jsonb_typeof(revenue)='array' and jsonb_array_length(revenue)<=20000),
  costs jsonb not null check (jsonb_typeof(costs)='array' and jsonb_array_length(costs)<=20000),
  created_at timestamptz not null default clock_timestamp(),
  unique (release_id,scope_id),
  check (jsonb_array_length(revenue)+jsonb_array_length(costs)<=20000),
  check (octet_length(members::text)+octet_length(revenue::text)+octet_length(costs::text)<=8388608)
);
create table ltv_security.ltv_source_approvals (
  release_id text primary key,
  scope_id text not null,
  cohort_start date not null,
  cohort_end date not null,
  observed_through date not null,
  currency text not null check(currency='RUB'),
  methodology_revision text not null check(methodology_revision ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  manifest jsonb not null check(jsonb_typeof(manifest)='object' and octet_length(manifest::text)<=8192),
  manifest_digest text not null check(manifest_digest ~ '^[0-9a-f]{64}$'),
  source_review_ref text not null unique check(source_review_ref ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  approved_at timestamptz not null default clock_timestamp(),
  unique(release_id,scope_id,manifest_digest),
  foreign key(release_id,scope_id) references ltv_security.ltv_frozen_payloads(release_id,scope_id),
  check(cohort_start<cohort_end and cohort_end<=observed_through)
);
create table ltv_security.ltv_disclosure_approvals (
  release_id text primary key,
  scope_id text not null,
  manifest_digest text not null,
  minimum_customers integer not null check(minimum_customers between 5 and 5000),
  policy_revision text not null check(policy_revision ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  approved_output_digest text not null check(approved_output_digest ~ '^[0-9a-f]{64}$'),
  valid_until_ms bigint not null check(valid_until_ms between 1 and 8640000000000000),
  disclosure_review_ref text not null unique check(disclosure_review_ref ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  approved_at timestamptz not null default clock_timestamp(),
  unique(release_id,scope_id),
  foreign key(release_id,scope_id,manifest_digest) references ltv_security.ltv_source_approvals(release_id,scope_id,manifest_digest),
  check(valid_until_ms>floor(extract(epoch from approved_at)*1000))
);
create table ltv_security.ltv_release_revocations (
  release_id text primary key references ltv_security.ltv_disclosure_approvals(release_id),
  review_ref text not null unique check(review_ref ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  revoked_at timestamptz not null default clock_timestamp()
);
-- Null release is a stop event. An already selected release can never be
-- selected again. Latest event is resolved BEFORE checking approval or expiry.
create table ltv_security.ltv_selection_events (
  scope_id text not null check(scope_id ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  revision bigint not null check(revision>0),
  release_id text unique,
  review_ref text not null unique check(review_ref ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  selected_at timestamptz not null default clock_timestamp(),
  primary key(scope_id,revision),
  foreign key(release_id,scope_id) references ltv_security.ltv_disclosure_approvals(release_id,scope_id)
);
create function ltv_security.reject_ltv_release_rewrite() returns trigger
language plpgsql set search_path=pg_catalog,pg_temp as $$
begin
  raise exception 'LTV release history is immutable';
end;
$$;
create trigger ltv_payload_immutable before update or delete or truncate on ltv_security.ltv_frozen_payloads
for each statement execute function ltv_security.reject_ltv_release_rewrite();
create trigger ltv_source_immutable before update or delete or truncate on ltv_security.ltv_source_approvals
for each statement execute function ltv_security.reject_ltv_release_rewrite();
create trigger ltv_disclosure_immutable before update or delete or truncate on ltv_security.ltv_disclosure_approvals
for each statement execute function ltv_security.reject_ltv_release_rewrite();
create trigger ltv_revocation_immutable before update or delete or truncate on ltv_security.ltv_release_revocations
for each statement execute function ltv_security.reject_ltv_release_rewrite();
create trigger ltv_selection_immutable before update or delete or truncate on ltv_security.ltv_selection_events
for each statement execute function ltv_security.reject_ltv_release_rewrite();

create view ltv_security.current_ltv_release as
select s.scope_id,s.release_id,s.revision::text as selection_revision,
  a.cohort_start,a.cohort_end,a.observed_through,a.currency,a.methodology_revision,
  a.manifest,a.manifest_digest,d.minimum_customers,d.policy_revision,
  d.approved_output_digest,d.valid_until_ms
from (
  select distinct on (scope_id) scope_id,release_id,revision,selected_at
  from ltv_security.ltv_selection_events order by scope_id,revision desc
) s
join ltv_security.ltv_source_approvals a on a.release_id=s.release_id and a.scope_id=s.scope_id
join ltv_security.ltv_disclosure_approvals d on d.release_id=a.release_id and d.scope_id=a.scope_id
where a.approved_at<=clock_timestamp() and d.approved_at<=clock_timestamp()
  and s.selected_at<=clock_timestamp()
  and a.observed_through<(clock_timestamp() at time zone 'Europe/Moscow')::date
  and d.valid_until_ms>floor(extract(epoch from clock_timestamp())*1000)
  and not exists(select 1 from ltv_security.ltv_release_revocations r where r.release_id=s.release_id);

create function ltv_security.select_ltv_release(
  p_scope_id text,p_expected_revision bigint,p_release_id text,p_review_ref text
) returns bigint language plpgsql security definer
set search_path=pg_catalog,pg_temp as $$
declare previous_revision bigint;
begin
  if p_scope_id is null or p_scope_id !~ '^[A-Za-z0-9_.:-]{1,128}$'
    or p_expected_revision is null or p_expected_revision<0 then
    raise exception 'invalid selection scope';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ltv-select-v1:'||p_scope_id,0));
  select coalesce(max(revision),0) into previous_revision
    from ltv_security.ltv_selection_events where scope_id=p_scope_id;
  if previous_revision<>p_expected_revision then
    raise exception 'stale selection revision' using errcode='40001';
  end if;
  if previous_revision=9223372036854775807 then raise exception 'selection revision exhausted'; end if;
  if p_release_id is not null and not exists(
    select 1 from ltv_security.ltv_disclosure_approvals d
    join ltv_security.ltv_source_approvals a on a.release_id=d.release_id
    where d.release_id=p_release_id and d.scope_id=p_scope_id
      and a.approved_at<=clock_timestamp() and d.approved_at<=clock_timestamp()
      and a.observed_through<(clock_timestamp() at time zone 'Europe/Moscow')::date
      and d.valid_until_ms>floor(extract(epoch from clock_timestamp())*1000)
      and not exists(select 1 from ltv_security.ltv_release_revocations r where r.release_id=d.release_id)
  ) then raise exception 'release is not currently approved'; end if;
  insert into ltv_security.ltv_selection_events(scope_id,revision,release_id,review_ref)
    values(p_scope_id,previous_revision+1,p_release_id,p_review_ref);
  return previous_revision+1;
end;
$$;
revoke all on function ltv_security.select_ltv_release(text,bigint,text,text) from public;
revoke all on function ltv_security.reject_ltv_release_rewrite() from public;
revoke all on ltv_security.ltv_frozen_payloads,ltv_security.ltv_source_approvals,
  ltv_security.ltv_disclosure_approvals,ltv_security.ltv_release_revocations,
  ltv_security.ltv_selection_events,ltv_security.current_ltv_release from public;
-- Runtime: SELECT current_ltv_release + frozen payloads, no write or ownership.
-- Publisher: INSERT payload only, reviewer roles INSERT their respective
-- approval only, selector EXECUTE select_ltv_release, revoker INSERT revocation.
-- Grant read rights needed for independent review separately. Do not grant
-- direct INSERT selection or allow anyone but controlled owner to alter DDL.
-- Never create a sample/automatic release or reuse an old release ID.
