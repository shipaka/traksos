-- A timestamp-only, histories-independent quota; retain the current month.
alter table trakbot_request_attempts add column ai_reserved_at timestamptz;
update trakbot_request_attempts set ai_reserved_at=requested_at where ai_used;
create index trakbot_request_ai_reserved_time on trakbot_request_attempts(ai_reserved_at) where ai_reserved_at is not null;

-- Anonymous platform counters survive account erasure or chat deletion.
create table trakbot_ai_quota_days (
  msk_day date primary key,
  used integer not null check (used>=0)
);
insert into trakbot_ai_quota_days(msk_day,used)
select (ai_reserved_at at time zone 'Europe/Moscow')::date,count(*)::int
from trakbot_request_attempts where ai_reserved_at is not null
group by (ai_reserved_at at time zone 'Europe/Moscow')::date;
