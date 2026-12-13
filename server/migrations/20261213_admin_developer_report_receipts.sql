-- Minimal access-scoped receipt for a write whose response may have been lost.
-- Report text and phone stay in the original protected report.
create table if not exists admin_developer_report_receipts (
  actor_id uuid not null references users(id) on delete cascade,
  request_id uuid not null,
  report_id uuid not null references admin_developer_reports(id) on delete cascade,
  intent_sha256 text not null,
  created_at timestamptz not null,
  primary key (actor_id,request_id)
);
