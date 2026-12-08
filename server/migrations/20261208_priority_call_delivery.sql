-- Only invitations transitioned by the new application are eligible for
-- replay before a transport attempt. Existing rows remain false.
alter table order_dispatch add column if not exists priority_notify_pending boolean not null default false;
create index if not exists dispatch_priority_pending on order_dispatch(ring_until,id)
  where status='ringing' and priority_notify_pending;
