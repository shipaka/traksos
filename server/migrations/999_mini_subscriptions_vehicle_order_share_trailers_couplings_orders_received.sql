alter table mini_shared_reports add column if not exists trailer_id uuid;
create index if not exists mini_shared_reports_trailer_idx on mini_shared_reports(recipient_id,trailer_id,shared_at desc,id desc);
