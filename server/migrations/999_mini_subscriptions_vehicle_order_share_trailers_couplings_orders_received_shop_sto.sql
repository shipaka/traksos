alter table service_bookings add column if not exists garage_trailer_id uuid;
alter table service_bookings add column if not exists trailer_snapshot jsonb;
create index if not exists service_bookings_trailer_history on service_bookings(client_id,garage_trailer_id,created_at desc,id);
