create table if not exists garage_couplings (
 id uuid primary key,
 owner_id text not null,
 trailer_id uuid not null references garage_trailers(id) on delete cascade,
 truck_id uuid not null,
 started_at timestamptz not null default now(),
 ended_at timestamptz,
 check(ended_at is null or ended_at>=started_at)
);
create unique index if not exists garage_couplings_active_truck on garage_couplings(truck_id) where ended_at is null;
create unique index if not exists garage_couplings_active_trailer on garage_couplings(trailer_id) where ended_at is null;
create index if not exists garage_couplings_history on garage_couplings(owner_id,trailer_id,started_at desc,id);
