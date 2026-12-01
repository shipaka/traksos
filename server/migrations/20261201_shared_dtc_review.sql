-- Explicit operator decision log. Candidate acceptance does not publish to any client.
create table if not exists diagnostic_code_review_log (
  candidate_id text primary key references diagnostic_code_candidates(id),
  decision text not null check (decision in ('accepted','rejected')),
  reviewer text not null,
  reason text not null,
  canonical_protocol text,
  canonical_make text,
  canonical_ecu text,
  canonical_code text,
  decided_at timestamptz not null default now()
);
