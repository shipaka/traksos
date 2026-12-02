-- REVIEW CANDIDATE ONLY: not under server/migrations. Do not apply yet.
-- Retention, least-privilege writer, durable backups/restore and legal review required.
create table counterparty_evidence_revision_fence (
  stream_sha256 text primary key check (stream_sha256 ~ '^[a-f0-9]{64}$'),
  revision bigint not null check (revision between 1 and 9007199254740991),
  generated_at timestamptz not null,
  payload_sha256 text not null check (payload_sha256 ~ '^[a-f0-9]{64}$')
);
-- No key ID in the stream primary key: rotation cannot reset the sequence.
-- Restrict DELETE and direct UPDATE; this candidate is not a general application ledger.
