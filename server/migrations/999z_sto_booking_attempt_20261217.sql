alter table service_bookings add column if not exists booking_attempt_key uuid;
alter table service_bookings add column if not exists booking_attempt_hash text;
create unique index if not exists service_bookings_created_center_attempt_once
  on service_bookings(created_by, center_id, booking_attempt_key)
  where booking_attempt_key is not null;
