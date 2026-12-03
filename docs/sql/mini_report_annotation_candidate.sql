-- CANDIDATE ONLY: not an active migration.
-- Requires Mini foundation and reviewed privacy/retention and runtime privileges.
create table mini_report_annotation_events (
  report_owner_id text not null,
  report_id uuid not null,
  operation_id uuid not null,
  event jsonb not null,
  primary key (report_owner_id, report_id, operation_id),
  foreign key (report_owner_id, report_id)
    references mini_private_reports(owner_id,id) on delete cascade,
  check (jsonb_typeof(event) = 'object'),
  check (coalesce(event->>'reportOwnerId' = report_owner_id,false)),
  check (coalesce(event->>'reportId' = report_id::text,false)),
  check (coalesce(event->>'operationId' = operation_id::text,false)),
  check (octet_length(event::text) <= 32768)
);
-- Runtime role must have SELECT/INSERT only on annotation events, not
-- UPDATE/DELETE/TRUNCATE; no direct access from mobile/browser. Explicit
-- administrative erasure path and attachment cleanup require review.
-- Cascade models existing report deletion; do not activate until retention,
-- shared-report behavior and protected-object erasure are approved.
