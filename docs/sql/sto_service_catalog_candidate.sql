-- INACTIVE P4-11 candidate. Do not copy into active migrations before
-- review of owner lifecycle, retention, grants and actual PostgreSQL tests.
create table sto_service_catalog_revisions (
  center_id uuid not null references service_centers(id) on delete restrict,
  version bigint not null check (version between 1 and 9007199254740991),
  author_id uuid not null references users(id) on delete restrict,
  request_key text not null check (request_key ~ '^[A-Za-z0-9_-]{16,100}$'),
  payload text not null check (octet_length(payload) between 2 and 2097152),
  fingerprint text not null check (fingerprint ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default clock_timestamp(),
  primary key (center_id,version),
  unique (center_id,request_key)
);
-- Same stable lock used by the quote provider, even for an accidental
-- direct insert. No row may be published out of order or by another owner.
create function sto_catalog_append_guard() returns trigger language plpgsql as $$
declare owner uuid; previous bigint;
begin
  if tg_op <> 'INSERT' then
    raise exception 'STO catalog revisions are immutable';
  end if;
  select owner_id into owner from service_centers where id=new.center_id for update;
  if not found or owner is distinct from new.author_id then
    raise exception 'STO catalog owner mismatch';
  end if;
  select coalesce(max(version),0) into previous from sto_service_catalog_revisions where center_id=new.center_id;
  if new.version <> previous+1 then
    raise exception 'STO catalog revision changed';
  end if;
  return new;
end $$;
create trigger sto_catalog_append_guard
  before insert or update or delete on sto_service_catalog_revisions
  for each row execute function sto_catalog_append_guard();
-- Restrictive FKs and immutability deliberately prevent silent cascade loss.
-- Before activation define lawful center/account deletion and retention,
-- restrict direct SQL write/truncate privileges, and add an audited lifecycle.
