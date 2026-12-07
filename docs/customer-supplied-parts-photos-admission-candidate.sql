-- REVIEW CANDIDATE ONLY. No active migration, grants or activation.
begin;
create table customer_supplied_part_photos (
  id uuid primary key,
  order_id uuid not null references orders(id) on delete restrict,
  scope_epoch uuid not null,
  uploader_id uuid not null references users(id) on delete restrict,
  request_id uuid not null,
  key_id text not null check (key_id ~ '^[-A-Za-z0-9_.]{1,64}$'),
  sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  size_bytes integer not null check (size_bytes between 1000 and 1400000),
  iv bytea not null check (octet_length(iv)=12),
  tag bytea not null check (octet_length(tag)=16),
  ciphertext bytea not null check (octet_length(ciphertext)=size_bytes),
  created_at timestamptz not null default clock_timestamp(),
  unique(order_id,scope_epoch,uploader_id,request_id)
);
create index customer_parts_photos_scope_idx on customer_supplied_part_photos(order_id,scope_epoch,id);
create table customer_parts_admission (
  account_id uuid not null references users(id) on delete cascade,
  lane text not null check (lane in ('read','write','photo_upload','photo_read')),
  bucket bigint not null check(bucket>=0),
  used integer not null check(used between 1 and 40),
  primary key(account_id,lane)
);
revoke all on customer_supplied_part_photos,customer_parts_admission from public;
-- Review non-owner runtime role and column grants, key custody/rotation,
-- account erasure, orphan drafts and retention before enabling. Photos:
-- SELECT/INSERT only; admission: SELECT/INSERT/UPDATE only.
commit;
