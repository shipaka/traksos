-- Retry identity for standalone support creation, independent of technical reports and messages.
alter table support_tickets add column if not exists standalone_create_key uuid;
create unique index if not exists support_tickets_standalone_create_key_idx
  on support_tickets(user_id,standalone_create_key) where standalone_create_key is not null;
