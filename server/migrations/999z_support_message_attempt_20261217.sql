-- A message attempt has at most one durable acknowledgement per actor and ticket.
alter table support_messages
  add column if not exists client_attempt_id uuid,
  add column if not exists client_attempt_digest text;
create unique index if not exists support_messages_attempt_once
  on support_messages (ticket_id,sender_id,client_attempt_id)
  where client_attempt_id is not null;
