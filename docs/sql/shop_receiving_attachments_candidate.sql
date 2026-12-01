-- P12-13 candidate only; scoped physical observation images, not supplier
-- original invoices or the repair/identity document store.
create table shop_receiving_attachments (
  id uuid primary key,
  order_id uuid not null references shop_orders(id) on delete restrict,
  client_id uuid not null references users(id) on delete restrict,
  uploader_id uuid not null references users(id) on delete restrict,
  legal_scope text not null check (legal_scope ~ '^[A-Za-z0-9._:-]{1,128}$'),
  authority_revision text not null check (authority_revision ~ '^[A-Za-z0-9._:-]{1,128}$'),
  request_id uuid not null,
  kind text not null check (kind in ('photo','document')),
  mime text not null check (mime in ('image/jpeg','image/png','image/webp')),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes integer not null check (size_bytes between 1000 and 600000),
  key_id text not null check (key_id ~ '^[A-Za-z0-9._:-]{1,128}$'),
  iv bytea not null check (octet_length(iv)=12),
  tag bytea not null check (octet_length(tag)=16),
  ciphertext bytea not null check (octet_length(ciphertext)=size_bytes),
  created_at timestamptz not null default now(),
  unique(order_id,uploader_id,request_id)
);
create index shop_receiving_attachments_scope_idx
  on shop_receiving_attachments(order_id,client_id,uploader_id,legal_scope,authority_revision,created_at,id);
-- Scope and limits checked under existing order lock; retention, file
-- permissions, backup/key rotation and attestation links remain mandatory.
