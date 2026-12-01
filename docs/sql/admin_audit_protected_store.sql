-- Candidate only; not an active migration. Separate control-plane owner,
-- not the application role. Do not populate with unsigned synthetic evidence.
create table admin_audit_trusted_key (
  deployment text not null check (deployment ~ '^[A-Za-z0-9._:-]{1,120}$'),
  key_id text not null check (key_id ~ '^[A-Za-z0-9._:-]{1,120}$'),
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  enabled boolean not null default false,
  primary key (deployment,key_id)
);
create table admin_audit_control (
  deployment text primary key check (deployment ~ '^[A-Za-z0-9._:-]{1,120}$'),
  owner_id uuid not null,
  generation bigint not null check (generation>0),
  enabled boolean not null default false,
  window jsonb not null check (jsonb_typeof(window)='object' and octet_length(window::text)<=4096),
  key_id text not null,
  attestation jsonb not null check (jsonb_typeof(attestation)='object' and octet_length(attestation::text)<=4096),
  foreign key (deployment,key_id) references admin_audit_trusted_key(deployment,key_id)
);
-- Runtime SELECT only; explicitly revoke all write/DDL privileges including
-- inherited grants and table ownership. No public grants.
revoke all on admin_audit_control,admin_audit_trusted_key from public;
-- Control plane must atomically advance generation for every change or
-- revoke/restore, never delete/reinsert to reset. Separate reviewed procedure.
