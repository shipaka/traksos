-- Separate immutable submitted estimates; existing service_bookings remains canonical.
create table sto_repair_revisions (
  booking_id uuid not null references service_bookings(id),
  version bigint not null check (version between 1 and 9007199254740991),
  author_id uuid not null references users(id),
  work_amount bigint not null check (work_amount between 0 and 9007199254740991),
  parts_amount bigint not null check (parts_amount between 0 and 9007199254740991),
  work_discount bigint not null check (work_discount between 0 and work_amount),
  parts_discount bigint not null check (parts_discount between 0 and parts_amount),
  reason text check (char_length(reason)<=500),
  submitted_at timestamptz not null default now(),
  primary key (booking_id,version),
  check (work_amount-work_discount+parts_amount-parts_discount<=9007199254740991)
);
create table sto_repair_revision_decisions (
  booking_id uuid not null,
  version bigint not null,
  actor_id uuid not null references users(id),
  decision text not null check (decision in ('accepted','rejected','withdrawn','superseded')),
  decided_at timestamptz not null default now(),
  primary key (booking_id,version),
  foreign key (booking_id,version) references sto_repair_revisions(booking_id,version)
);
-- No cascade or mutation path in the repository service. Production retention
-- and controlled deletion policy require separate review before activation.
