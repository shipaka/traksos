-- INACTIVE. Requires approved disclosure policy, #345 and dedicated DB grants.
create table fleet_part_failure_publications(
  organization_id uuid not null references fleet_organizations(id),
  report_id text not null check(length(report_id) between 1 and 160),
  publication_id uuid not null unique,
  actor_id uuid not null references users(id),
  policy_hash text not null check(policy_hash ~ '^[0-9a-f]{64}$'),
  access_revision text not null check(length(access_revision) between 1 and 512),
  manufacturer_id text not null check(length(manufacturer_id) between 1 and 160),
  article_id text not null check(length(article_id) between 1 and 160),
  variant_id text not null check(length(variant_id) between 1 and 160),
  installed_from date not null,installed_before date not null,
  state text not null default 'reserved' check(state in ('reserved','published')),
  reserved_at timestamptz not null default clock_timestamp(),
  published_at timestamptz,result jsonb,
  primary key(organization_id,report_id),
  check(installed_from<installed_before),
  check((state='reserved' and result is null and published_at is null)
    or (state='published' and result is not null and jsonb_typeof(result)='object'
      and published_at is not null and published_at>=reserved_at))
);
create index fleet_part_failure_publication_window on fleet_part_failure_publications
  (organization_id,manufacturer_id,article_id,variant_id,installed_from,installed_before);
create function fleet_part_failure_publication_immutable() returns trigger language plpgsql as $$
begin
  if TG_OP='DELETE' then raise exception 'failure publication is immutable'; end if;
  if old.state<>'reserved' or new.state<>'published'
    or (to_jsonb(old)-array['state','result','published_at']) is distinct from
       (to_jsonb(new)-array['state','result','published_at']) then
    raise exception 'failure publication is immutable';
  end if;
  return new;
end $$;
create trigger fleet_part_failure_publication_guard before update or delete
  on fleet_part_failure_publications for each row execute function fleet_part_failure_publication_immutable();
-- Before activation: dedicated role, no TRUNCATE/DELETE/schema/trigger bypass;
-- all writers use the same global advisory lock. No public SQL access.
