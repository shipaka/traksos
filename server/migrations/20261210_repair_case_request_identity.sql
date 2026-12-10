-- Retry identity belongs to the authenticated author. Legacy submissions remain valid.
alter table technical_repair_cases add column if not exists client_request_id uuid;
alter table technical_repair_cases add column if not exists client_request_fingerprint text;
create unique index if not exists technical_repair_cases_request_unique
  on technical_repair_cases(author_id,client_request_id) where client_request_id is not null;
