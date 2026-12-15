-- A private moderation signal; never published or used to hide a comment automatically.
create table if not exists technical_dtc_discussion_reports (
  comment_id bigint not null references technical_dtc_discussion_comments(id) on delete cascade,
  reporter_id uuid not null references users(id) on delete cascade,
  reason text not null check (reason in ('incorrect','unsafe','spam','private_data')),
  created_at timestamptz not null default now(),
  primary key (comment_id, reporter_id)
);
create index if not exists technical_dtc_discussion_reports_reporter_rate
  on technical_dtc_discussion_reports(reporter_id,created_at desc);
