-- P9-04: private inspection evidence, separate from order photos.
-- Never cascade away evidence on vehicle transfer/deletion.
create table if not exists fleet_defect_photos (
  id uuid primary key,
  sheet_id uuid not null,
  owner_id uuid not null,
  vehicle_id uuid not null,
  uploader_id uuid not null references users(id),
  uploaded_revision integer not null,
  mime text not null check (mime in ('image/jpeg','image/png','image/webp')),
  size_bytes integer not null check (size_bytes between 32 and 700000),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  iv bytea not null check (octet_length(iv)=12),
  tag bytea not null check (octet_length(tag)=16),
  ciphertext bytea not null check (octet_length(ciphertext)=size_bytes),
  created_at timestamptz not null,
  unique (sheet_id, sha256),
  unique (id, sheet_id),
  foreign key (sheet_id, owner_id, vehicle_id)
    references fleet_defect_sheets(id, owner_id, vehicle_id),
  foreign key (sheet_id, uploaded_revision)
    references fleet_defect_sheet_revisions(sheet_id, revision)
);
create table if not exists fleet_defect_revision_photos (
  sheet_id uuid not null,
  revision integer not null,
  photo_id uuid not null,
  primary key (sheet_id, revision, photo_id),
  foreign key (sheet_id, revision)
    references fleet_defect_sheet_revisions(sheet_id, revision),
  foreign key (photo_id, sheet_id)
    references fleet_defect_photos(id, sheet_id)
);
