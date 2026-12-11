-- Legacy cancelled rows have no verified timestamp. Do not backfill updated_at.
alter table service_bookings add column cancelled_at timestamptz;
