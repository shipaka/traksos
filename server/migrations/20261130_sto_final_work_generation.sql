-- Never resurrect final consent when work changes and is later restored.
alter table service_bookings add column sto_work_generation bigint not null default 0 check (sto_work_generation>=0);
-- Pre-existing attestations have no trusted generation; retain but fail closed.
alter table sto_repair_final_reports add column work_generation bigint check (work_generation>=0);

create function sto_bump_work_generation() returns trigger language plpgsql as $$
begin
  if old.works is distinct from new.works
    or old.ready_at is distinct from new.ready_at
    or (old.status='ready') is distinct from (new.status='ready')
    or old.client_id is distinct from new.client_id
    or old.center_id is distinct from new.center_id then
    new.sto_work_generation := old.sto_work_generation+1;
  else
    new.sto_work_generation := old.sto_work_generation;
  end if;
  return new;
end;
$$;
create trigger sto_work_generation_guard before update on service_bookings
for each row execute function sto_bump_work_generation();
