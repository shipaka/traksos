-- Optional retry identity for a single support message, scoped to its author and thread.
alter table support_messages add column if not exists request_key uuid;
create unique index if not exists support_messages_request_key_idx
  on support_messages(ticket_id,sender_id,request_key) where request_key is not null;
