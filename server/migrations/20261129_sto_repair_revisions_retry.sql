-- Retry identity belongs to the immutable proposal, not to the invoice.
alter table sto_repair_revisions add column request_key text
  check (request_key is null or request_key ~ '^[A-Za-z0-9_-]{16,100}$');
create unique index sto_repair_revision_request_key_unique
  on sto_repair_revisions(booking_id, request_key) where request_key is not null;
