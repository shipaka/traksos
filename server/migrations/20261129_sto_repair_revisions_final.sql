-- Completion and payer confirmation are separate from preliminary consent.
create table sto_repair_final_reports (
  booking_id uuid not null,
  version bigint not null,
  station_actor_id uuid not null references users(id),
  ready_at timestamptz not null,
  works text[] not null check (cardinality(works)>0),
  reported_at timestamptz not null default now(),
  primary key (booking_id,version),
  foreign key (booking_id,version) references sto_repair_revisions(booking_id,version)
);
create table sto_repair_final_approvals (
  booking_id uuid not null,
  version bigint not null,
  payer_actor_id uuid not null references users(id),
  approved_at timestamptz not null default now(),
  primary key (booking_id,version),
  foreign key (booking_id,version) references sto_repair_final_reports(booking_id,version)
);
