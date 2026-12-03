-- CANDIDATE ONLY. No active migration.
create table mini_report_protected_photos (
  report_owner_id text not null,
  report_id uuid not null,
  id uuid not null,
  metadata jsonb not null,
  iv bytea not null check(octet_length(iv)=12),
  tag bytea not null check(octet_length(tag)=16),
  ciphertext bytea not null check(octet_length(ciphertext) between 1000 and 1400000),
  state text not null check(state in ('protected_verified','revoked')),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid,
  check ((state='protected_verified' and revoked_at is null and revoked_by is null)
    or (state='revoked' and revoked_at is not null and revoked_by is not null)),
  primary key(report_owner_id,report_id,id),
  foreign key(report_owner_id,report_id) references mini_private_reports(owner_id,id) on delete cascade,
  check(jsonb_typeof(metadata)='object'),
  check(coalesce(metadata->>'id'=id::text,false)),
  check(coalesce(metadata->>'reportOwnerId'=report_owner_id,false)),
  check(coalesce(metadata->>'reportId'=report_id::text,false)),
  check(octet_length(metadata::text)<=8192)
);
-- Candidate one-way state transition. Physical erasure is a separate DELETE
-- policy; normal runtime privileges must never allow DELETE/TRUNCATE.
create function mini_report_photo_revoke_only() returns trigger language plpgsql as $mini_photo_revoke$
begin
  if old.state <> 'protected_verified' or new.state <> 'revoked'
    or new.revoked_at is null or new.revoked_by is null
    or (to_jsonb(old) - 'state' - 'revoked_at' - 'revoked_by')
       is distinct from (to_jsonb(new) - 'state' - 'revoked_at' - 'revoked_by')
  then raise exception 'mini_photo_transition_denied';
  end if;
  return new;
end;
$mini_photo_revoke$;
create trigger mini_report_photo_revoke_only
before update on mini_report_protected_photos for each row
execute function mini_report_photo_revoke_only();
-- This proposal deliberately forbids in-place key rotation until a reviewed
-- migration/rotation procedure is designed. Restrict DDL and trigger bypass.
-- Runtime roles, state transitions, key custody/rotation, quotas, dedup,
-- erasure and verified processor integration require review before activation.
-- No public object URL, direct client access, or reuse of order photo ACL.
