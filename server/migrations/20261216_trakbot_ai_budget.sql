-- Reserve AI usage before provider I/O; no message data in this ledger.
alter table trakbot_request_attempts add column ai_used boolean not null default false;
create index trakbot_request_ai_user_time on trakbot_request_attempts(user_id, requested_at) where ai_used;

-- Persist source truth, not provider payloads. Old messages stay unmarked.
alter table trakbot_messages add column ai_assisted boolean not null default false;
