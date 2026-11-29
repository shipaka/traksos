-- Aggregate observations only: no performer identities or customer coordinates.
-- Scope fingerprint includes immutable fixed-point configuration and policy.
create table regional_point_supply_history (
  scope_hash text not null check (scope_hash ~ '^[0-9a-f]{64}$'),
  bucket_start timestamptz not null,
  cadence_seconds integer not null check (cadence_seconds in (300,600,900,1800,3600)),
  observed_at timestamptz not null,
  coverage text not null check (coverage in ('partial','unavailable')),
  nearby_count integer,
  unknown_position_count integer,
  outside_radius_count integer,
  primary key (scope_hash,bucket_start),
  check (mod(extract(epoch from bucket_start)::numeric,cadence_seconds)=0),
  check (observed_at>=bucket_start and observed_at<bucket_start+cadence_seconds*interval '1 second'),
  check (
    (coverage='unavailable' and nearby_count is null and unknown_position_count is null and outside_radius_count is null)
    or (coverage='partial' and nearby_count is not null and unknown_position_count is not null and outside_radius_count is not null
      and nearby_count>=0 and unknown_position_count>=0 and outside_radius_count>=0
      and nearby_count::bigint+unknown_position_count+outside_radius_count<=5000)
  )
);
create index regional_point_supply_history_time on regional_point_supply_history(bucket_start);
