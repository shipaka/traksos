-- #335: operation lifecycle, NOT a second HTTP diagnostic recorder.
-- Trusted server-generated UUIDs only. No raw payload, path, exception, phone,
-- credentials, provider identifiers or payment amount in this schema.
-- The future writer must atomically append an event and update its projection
-- under a row lock; callers must never use this table as financial truth.
create table incident_operations (
  correlation_id uuid primary key,
  component text not null check (component in
    ('web','android','backend','orders','payments','payouts','refunds','sms','push','telephony','insurance','external_api','worker')),
  operation_kind text not null check (operation_kind in ('financial','other')),
  started_at timestamptz not null,
  deadline_at timestamptz not null,
  updated_at timestamptz not null,
  outcome text not null default 'pending' check (outcome in ('pending','succeeded','failed','unknown')),
  disposition text not null default 'wait' check (disposition in ('wait','none','manual_review','reconcile','schedule_retry')),
  retries_completed integer not null default 0 check (retries_completed between 0 and 20),
  retry_not_before timestamptz,
  check (deadline_at >= started_at and updated_at >= started_at),
  check ((disposition = 'schedule_retry') = (retry_not_before is not null)),
  check (retry_not_before is null or retry_not_before >= updated_at),
  check (operation_kind <> 'financial' or disposition <> 'schedule_retry'),
  check (disposition <> 'schedule_retry' or outcome = 'failed'),
  check (disposition <> 'none' or outcome = 'succeeded')
);
create index incident_operations_pending_deadline
  on incident_operations(deadline_at, correlation_id) where outcome = 'pending' and disposition = 'wait';
create index incident_operations_due_retry
  on incident_operations(retry_not_before, correlation_id) where disposition = 'schedule_retry';

-- One stable event ID per observed transition. This supports deduplication,
-- but the writer must compare identical content on conflict, never silently
-- accept a reused event ID with different facts.
create table incident_operation_events (
  event_id uuid primary key,
  correlation_id uuid not null references incident_operations(correlation_id),
  occurred_at timestamptz not null,
  event_kind text not null check (event_kind in
    ('started','confirmed_success','confirmed_failure','outcome_unknown','deadline_elapsed',
     'review_started','retry_scheduled','retry_attempted','reconciliation_required','resolved')),
  reason_code text not null check (reason_code in
    ('started','confirmed_success','confirmed_failure','unconfirmed_outcome','deadline_elapsed',
     'financial_outcome_requires_verification','unsafe_replay','non_transient_failure',
     'retry_limit','verified_safe_transient_failure','invalid_policy_input','operator_review','resolved'))
);
create index incident_operation_events_history
  on incident_operation_events(correlation_id, occurred_at, event_id);
-- No automatic purge or retry worker is installed. Retention, access controls
-- and source adapters must be reviewed before any production data is written.
