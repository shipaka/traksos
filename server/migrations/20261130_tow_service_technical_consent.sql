-- Separate consent evidence for the narrow technical projection.
-- No free-text technical data or additional customer/vehicle foreign keys.
create table if not exists tow_service_technical_consents (
  id uuid primary key,
  disclosure_id uuid not null,
  payer_id uuid not null,
  data_hash text not null check(length(data_hash)=64),
  granted_at timestamptz not null,
  revoked_at timestamptz,
  check(revoked_at is null or revoked_at>=granted_at)
);
create unique index if not exists tow_service_technical_one_active
  on tow_service_technical_consents(disclosure_id) where revoked_at is null;
create index if not exists tow_service_technical_payer
  on tow_service_technical_consents(payer_id,disclosure_id);
