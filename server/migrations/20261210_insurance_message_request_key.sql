ALTER TABLE insurance_thread_messages ADD COLUMN IF NOT EXISTS request_key uuid;
CREATE UNIQUE INDEX IF NOT EXISTS insurance_thread_message_request_key_idx ON insurance_thread_messages (request_id, sender_id, request_key) WHERE request_key IS NOT NULL;
