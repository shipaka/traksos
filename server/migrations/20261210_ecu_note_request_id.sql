-- An optional idempotency key binds a retry to the same author and handoff.
alter table ecu_handoff_notes add column if not exists request_id uuid;
create unique index if not exists ecu_handoff_notes_request_identity
  on ecu_handoff_notes(handoff_id,author_id,request_id) where request_id is not null;
