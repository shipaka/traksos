-- INACTIVE candidate; apply only AFTER T2/T3 candidate schemas and review.
CREATE TABLE sto_employee_time_grant_proposals (
  id uuid PRIMARY KEY,
  station_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  booking_id uuid,
  owner_id uuid NOT NULL,
  from_ms bigint NOT NULL CHECK(from_ms>=0),
  to_ms bigint NOT NULL CHECK(to_ms<=8640000000000000),
  proposed_at_ms bigint NOT NULL CHECK(proposed_at_ms>=0),
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','accepted','revoked')),
  accepted_at_ms bigint,
  revoked_at_ms bigint,
  revoked_by uuid,
  CHECK(owner_id<>employee_id AND from_ms<to_ms AND proposed_at_ms<to_ms),
  CHECK(accepted_at_ms IS NULL OR (accepted_at_ms>=proposed_at_ms AND accepted_at_ms<to_ms)),
  CHECK(revoked_at_ms IS NULL OR revoked_at_ms>=coalesce(accepted_at_ms,proposed_at_ms)),
  CHECK((state='pending' AND accepted_at_ms IS NULL AND revoked_at_ms IS NULL AND revoked_by IS NULL)
    OR (state='accepted' AND accepted_at_ms IS NOT NULL AND revoked_at_ms IS NULL AND revoked_by IS NULL)
    OR (state='revoked' AND revoked_at_ms IS NOT NULL))
);
CREATE UNIQUE INDEX sto_time_membership_proposal_once
  ON sto_employee_time_grant_proposals(station_id,employee_id) WHERE booking_id IS NULL;
CREATE UNIQUE INDEX sto_time_booking_proposal_once
  ON sto_employee_time_grant_proposals(station_id,employee_id,booking_id) WHERE booking_id IS NOT NULL;

-- Only terminal revocation is permitted on an already issued grant.
CREATE FUNCTION sto_time_guard_grant_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW)-'revoked_at_ms') IS DISTINCT FROM (to_jsonb(OLD)-'revoked_at_ms')
     OR OLD.revoked_at_ms IS NOT NULL OR NEW.revoked_at_ms IS NULL THEN
    RAISE EXCEPTION 'immutable STO time grant';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sto_time_membership_immutable BEFORE UPDATE ON sto_employee_time_membership_grants
  FOR EACH ROW EXECUTE FUNCTION sto_time_guard_grant_update();
CREATE TRIGGER sto_time_booking_immutable BEFORE UPDATE ON sto_employee_time_booking_grants
  FOR EACH ROW EXECUTE FUNCTION sto_time_guard_grant_update();

CREATE FUNCTION sto_time_guard_proposal_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW)-ARRAY['state','accepted_at_ms','revoked_at_ms','revoked_by'])
     IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['state','accepted_at_ms','revoked_at_ms','revoked_by'])
     OR NOT ((OLD.state='pending' AND NEW.state='accepted')
       OR (OLD.state IN ('pending','accepted') AND NEW.state='revoked'
           AND NEW.accepted_at_ms IS NOT DISTINCT FROM OLD.accepted_at_ms)) THEN
    RAISE EXCEPTION 'immutable STO time proposal';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sto_time_proposal_immutable BEFORE UPDATE ON sto_employee_time_grant_proposals
  FOR EACH ROW EXECUTE FUNCTION sto_time_guard_proposal_update();

-- A transfer away and back must not resurrect old grants. The trigger must
-- be installed before issuance, including all canonical ownership paths.
-- This is NOT a complete ownership-transfer workflow. Review deadlocks,
-- role privileges, deletion, and trigger bypass before production.
CREATE FUNCTION sto_time_invalidate_on_owner_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE at_ms bigint := floor(extract(epoch from clock_timestamp())*1000)::bigint;
BEGIN
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    UPDATE sto_employee_time_membership_grants
      SET revoked_at_ms=greatest(at_ms,accepted_at_ms)
      WHERE station_id=OLD.id AND revoked_at_ms IS NULL;
    UPDATE sto_employee_time_booking_grants
      SET revoked_at_ms=greatest(at_ms,accepted_at_ms)
      WHERE station_id=OLD.id AND revoked_at_ms IS NULL;
    UPDATE sto_employee_time_grant_proposals
      SET state='revoked',revoked_at_ms=greatest(at_ms,coalesce(accepted_at_ms,proposed_at_ms)),revoked_by=NULL
      WHERE station_id=OLD.id AND state<>'revoked';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sto_time_owner_invalidation AFTER UPDATE OF owner_id ON service_centers
  FOR EACH ROW EXECUTE FUNCTION sto_time_invalidate_on_owner_change();
-- No runtime DELETE/TRUNCATE, no unrestricted direct INSERT/UPDATE, no bypass
-- of triggers. Service/issuer privileges and audit must be reviewed together.
