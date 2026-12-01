-- Resource accounting only. Never reuse login/SMS attempt counters.
-- One fixed-window row per account/operation plus one global row per
-- operation, shared across processes and restarts. No photo or request data.
create table fleet_odometer_request_budget (
  scope text not null check(scope in ('global','actor')),
  identity text not null check(
    (scope='global' and identity='global') or
    (scope='actor' and identity ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')),
  operation text not null check(operation in ('capability','submit','list','review','photo')),
  window_start timestamptz not null,
  used integer not null check(used>0),
  primary key(scope,identity,operation)
);
create index fleet_odometer_budget_expiry on fleet_odometer_request_budget(window_start);
