-- Retry identity for courier delivery support creation.
alter table support_tickets add column if not exists delivery_create_key uuid;
create unique index if not exists support_tickets_delivery_create_key_idx
  on support_tickets(user_id,delivery_create_key) where delivery_create_key is not null;
