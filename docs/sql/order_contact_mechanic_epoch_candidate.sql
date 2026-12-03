-- INACTIVE. Apply after driver generation and existing #345 membership DDL.
-- Only in isolated pilot. No production authorization or grant backfill.
BEGIN;
ALTER TABLE public.fleet_organizations ADD COLUMN contact_scope_generation bigint;
ALTER TABLE public.fleet_organization_memberships ADD COLUMN contact_scope_generation bigint;
ALTER TABLE public.fleet_organization_vehicle_scopes ADD COLUMN contact_scope_generation bigint;
CREATE FUNCTION public.order_contact_mechanic_generation_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $guard$
BEGIN
  IF TG_RELID NOT IN ('public.fleet_organizations'::regclass,
      'public.fleet_organization_memberships'::regclass,'public.fleet_organization_vehicle_scopes'::regclass) THEN
    RAISE EXCEPTION 'invalid mechanic generation relation';
  END IF;
  IF TG_OP='INSERT' THEN
    NEW.contact_scope_generation := nextval('public.order_contact_scope_generation_seq'::regclass);
  ELSIF TG_OP='UPDATE' THEN
    IF OLD.contact_scope_generation IS NULL OR
       (to_jsonb(NEW)-'contact_scope_generation') IS DISTINCT FROM
       (to_jsonb(OLD)-'contact_scope_generation') THEN
      NEW.contact_scope_generation := nextval('public.order_contact_scope_generation_seq'::regclass);
    ELSE
      NEW.contact_scope_generation := OLD.contact_scope_generation;
    END IF;
  ELSE
    RAISE EXCEPTION 'invalid mechanic generation operation';
  END IF;
  RETURN NEW;
END;
$guard$;
REVOKE ALL ON FUNCTION public.order_contact_mechanic_generation_guard() FROM PUBLIC;
CREATE TRIGGER z_contact_mechanic_generation BEFORE INSERT OR UPDATE ON public.fleet_organizations
  FOR EACH ROW EXECUTE FUNCTION public.order_contact_mechanic_generation_guard();
CREATE TRIGGER z_contact_mechanic_generation BEFORE INSERT OR UPDATE ON public.fleet_organization_memberships
  FOR EACH ROW EXECUTE FUNCTION public.order_contact_mechanic_generation_guard();
CREATE TRIGGER z_contact_mechanic_generation BEFORE INSERT OR UPDATE ON public.fleet_organization_vehicle_scopes
  FOR EACH ROW EXECUTE FUNCTION public.order_contact_mechanic_generation_guard();
UPDATE public.fleet_organizations SET contact_scope_generation=NULL;
UPDATE public.fleet_organization_memberships SET contact_scope_generation=NULL;
UPDATE public.fleet_organization_vehicle_scopes SET contact_scope_generation=NULL;
ALTER TABLE public.fleet_organizations ALTER COLUMN contact_scope_generation SET NOT NULL,
  ADD CONSTRAINT contact_mechanic_org_generation_positive CHECK(contact_scope_generation>0);
ALTER TABLE public.fleet_organization_memberships ALTER COLUMN contact_scope_generation SET NOT NULL,
  ADD CONSTRAINT contact_mechanic_member_generation_positive CHECK(contact_scope_generation>0);
ALTER TABLE public.fleet_organization_vehicle_scopes ALTER COLUMN contact_scope_generation SET NOT NULL,
  ADD CONSTRAINT contact_mechanic_grant_generation_positive CHECK(contact_scope_generation>0);
CREATE INDEX contact_mechanic_org_history ON public.fleet_organizations(created_by,contact_scope_generation);
CREATE INDEX contact_mechanic_membership_history ON public.fleet_organization_memberships(organization_id,contact_scope_generation);
CREATE INDEX contact_mechanic_vehicle_history ON public.fleet_organization_vehicle_scopes(vehicle_id,contact_scope_generation);
-- All organization/member/grant history must remain available during this
-- pilot. Production deletion/retention and restore fencing are separate gates.
COMMIT;
