-- No raw destination, phone, documents or repair data in consent records.
-- No new foreign key that can prevent existing account/vehicle deletion.
-- Retention and privacy export of these identifiers must be settled before enablement.
create table if not exists tow_service_disclosures (
  id uuid primary key,
  booking_id uuid not null,
  tow_order_id uuid not null,
  payer_id uuid not null,
  recipient_id uuid not null,
  scope_hash text not null check (length(scope_hash)=64),
  granted_at timestamptz not null,
  revoked_at timestamptz,
  check (revoked_at is null or revoked_at>=granted_at)
);
create unique index if not exists tow_service_disclosures_one_active
  on tow_service_disclosures(booking_id) where revoked_at is null;
create index if not exists tow_service_disclosures_payer
  on tow_service_disclosures(payer_id,booking_id);
