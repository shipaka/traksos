-- INACTIVE. Requires approved fleet_defect_registry_candidate and #345.
create table fleet_defect_photos (
  organization_id uuid not null,
  vehicle_id uuid not null,
  defect_id uuid not null,
  id uuid not null,
  uploader_id uuid not null references users(id),
  purpose text not null check (purpose in ('inspection','repair','verification')),
  mime text not null check (mime in ('image/jpeg','image/png','image/webp')),
  size_bytes integer not null check (size_bytes between 1000 and 1400000),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  iv bytea not null check (octet_length(iv)=12),
  tag bytea not null check (octet_length(tag)=16),
  ciphertext bytea not null check (octet_length(ciphertext)=size_bytes),
  created_at timestamptz not null default clock_timestamp(),
  primary key (organization_id,vehicle_id,defect_id,id),
  unique (organization_id,vehicle_id,defect_id,uploader_id,purpose,sha256),
  foreign key (organization_id,vehicle_id,defect_id)
    references fleet_defects(organization_id,vehicle_id,defect_id)
);
