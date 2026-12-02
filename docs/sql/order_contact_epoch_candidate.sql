-- INACTIVE CANDIDATE. Do not copy into migrations or execute before acceptance.
-- Requires a trusted schema owner distinct from runtime, an exclusive rollout
-- window, and review of all current authority writers/trigger ordering.
BEGIN;
CREATE SEQUENCE public.order_contact_scope_generation_seq AS bigint
  MINVALUE 1 MAXVALUE 9223372036854775807 NO CYCLE CACHE 1;
REVOKE ALL ON SEQUENCE public.order_contact_scope_generation_seq FROM PUBLIC;
ALTER TABLE public.orders ADD COLUMN contact_scope_generation bigint;
ALTER TABLE public.vehicles ADD COLUMN contact_scope_generation bigint;
ALTER TABLE public.users ADD COLUMN contact_scope_generation bigint;

CREATE FUNCTION public.order_contact_scope_generation_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $guard$
DECLARE changed boolean := false;
BEGIN
  IF TG_RELID NOT IN ('public.orders'::regclass,'public.vehicles'::regclass,'public.users'::regclass) THEN
    RAISE EXCEPTION 'invalid contact generation relation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.contact_scope_generation := nextval('public.order_contact_scope_generation_seq'::regclass);
    RETURN NEW;
  END IF;
  IF TG_OP <> 'UPDATE' THEN RAISE EXCEPTION 'invalid contact generation operation'; END IF;
  IF TG_RELID = 'public.orders'::regclass THEN
    changed := ROW(NEW.id,NEW.client_id,NEW.vehicle_id,NEW.created_by,NEW.performer_id,NEW.service)
      IS DISTINCT FROM ROW(OLD.id,OLD.client_id,OLD.vehicle_id,OLD.created_by,OLD.performer_id,OLD.service)
      OR (NEW.status IS DISTINCT FROM OLD.status AND
          NOT (OLD.status='accepted' AND NEW.status='en_route'));
  ELSIF TG_RELID = 'public.vehicles'::regclass THEN
    changed := ROW(NEW.id,NEW.owner_id,NEW.driver_id)
      IS DISTINCT FROM ROW(OLD.id,OLD.owner_id,OLD.driver_id);
  ELSE
    changed := ROW(NEW.id,NEW.roles,NEW.owner_id,NEW.status,NEW.deleted_at,NEW.delete_requested_at,
                   NEW.admin_preview_until,NEW.phone,NEW.company_inn)
      IS DISTINCT FROM ROW(OLD.id,OLD.roles,OLD.owner_id,OLD.status,OLD.deleted_at,OLD.delete_requested_at,
                           OLD.admin_preview_until,OLD.phone,OLD.company_inn);
  END IF;
  IF OLD.contact_scope_generation IS NULL OR changed THEN
    NEW.contact_scope_generation := nextval('public.order_contact_scope_generation_seq'::regclass);
  ELSE
    -- Ignore attempts to set the generation from an ordinary UPDATE.
    NEW.contact_scope_generation := OLD.contact_scope_generation;
  END IF;
  RETURN NEW;
END;
$guard$;
REVOKE ALL ON FUNCTION public.order_contact_scope_generation_guard() FROM PUBLIC;
CREATE TRIGGER z_order_contact_generation BEFORE INSERT OR UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.order_contact_scope_generation_guard();
CREATE TRIGGER z_order_contact_generation BEFORE INSERT OR UPDATE ON public.vehicles
  FOR EACH ROW EXECUTE FUNCTION public.order_contact_scope_generation_guard();
CREATE TRIGGER z_order_contact_generation BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.order_contact_scope_generation_guard();
-- Backfill through the same trigger; no historical consent is migrated.
UPDATE public.orders SET contact_scope_generation=NULL;
UPDATE public.vehicles SET contact_scope_generation=NULL;
UPDATE public.users SET contact_scope_generation=NULL;
ALTER TABLE public.orders ALTER COLUMN contact_scope_generation SET NOT NULL,
  ADD CONSTRAINT order_contact_generation_positive CHECK(contact_scope_generation>0);
ALTER TABLE public.vehicles ALTER COLUMN contact_scope_generation SET NOT NULL,
  ADD CONSTRAINT vehicle_contact_generation_positive CHECK(contact_scope_generation>0);
ALTER TABLE public.users ALTER COLUMN contact_scope_generation SET NOT NULL,
  ADD CONSTRAINT user_contact_generation_positive CHECK(contact_scope_generation>0);
COMMIT;
