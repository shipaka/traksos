-- #170/#530: dormant scheduled-order integrity boundary.
-- No checkout code inserts this status yet. No payment or dispatch is authorized.
-- Existing immediate statuses retain their existing semantics.
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check CHECK (status IN
  ('awaiting_owner','searching','accepted','en_route','arrived','working',
   'awaiting_confirmation','completed','cancelled','no_performer','scheduled'));

CREATE TABLE planned_order_schedules (
  order_id uuid PRIMARY KEY REFERENCES orders(id) ON DELETE RESTRICT,
  reservation_id uuid NOT NULL UNIQUE REFERENCES performer_time_reservations(id) ON DELETE RESTRICT,
  price_id uuid NOT NULL UNIQUE REFERENCES planned_visit_scope_prices(id) ON DELETE RESTRICT,
  work_starts_at timestamptz NOT NULL,
  work_ends_at timestamptz NOT NULL,
  activation_at timestamptz NOT NULL,
  reserved_until timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (activation_at < work_starts_at AND work_starts_at < work_ends_at AND work_ends_at < reserved_until),
  CHECK (reserved_until <= activation_at + interval '48 hours')
);
CREATE INDEX planned_order_schedules_activation_idx ON planned_order_schedules(activation_at,order_id);

-- Validate the final state of the future checkout transaction, not its
-- intermediate insert order. The reservation's exclusion constraint remains
-- the single hard guard against overlapping confirmed capacity.
CREATE FUNCTION planned_order_schedule_matches(p_order_id uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM orders o
    JOIN planned_order_schedules s ON s.order_id=o.id
    JOIN performer_time_reservations r ON r.id=s.reservation_id AND r.order_id=o.id
    JOIN planned_visit_scope_prices p ON p.id=s.price_id
    JOIN planned_visit_scopes sc ON sc.id=p.scope_id AND sc.reservation_id=r.id
    JOIN planned_reservation_estimates est ON est.id=sc.estimate_id AND est.reservation_id=r.id
      AND est.reservation_version=sc.reservation_version
    JOIN planned_order_intents i ON i.id=r.planned_intent_id
    WHERE o.id=p_order_id AND o.status='scheduled' AND NOT o.is_sos AND o.performer_id=r.performer_id
      AND o.client_id=r.client_id AND o.client_id=i.owner_id AND o.vehicle_id=i.vehicle_id
      AND o.created_by=i.created_by AND o.service=i.service
      AND i.status='owner_allowed' AND i.decided_by=o.client_id
      AND r.status='confirmed' AND r.decided_by=o.client_id AND r.selected_by=r.performer_id
      AND r.agreement_version=sc.reservation_version+1
      AND sc.decision='accepted' AND sc.decided_by=o.performer_id
      AND est.owner_id=o.client_id AND est.acknowledged_at IS NOT NULL
      AND p.proposed_by=o.performer_id AND p.reviewed_by=o.client_id AND p.reviewed_at IS NOT NULL
      AND o.payment_method IN ('online','invoice') AND NOT o.group_trip
      AND o.address=est.snapshot->'site'->>'address'
      AND o.zone_id=est.snapshot->'site'->>'zoneId'
      AND o.tier=est.snapshot->'site'->>'tier'
      AND o.location_region=est.snapshot->'site'->>'regionId'
      AND o.description=sc.description
      AND o.estimate->'hour'=p.proposal->'amount'->'hour'
      AND o.estimate->'callOut'=est.snapshot->'tariff'->'callOut'
      AND o.call_out_amount=(p.proposal->'amount'->>'callOut')::integer
      AND o.client_fee_pct=(p.proposal->>'feePct')::numeric
      AND r.starts_at=s.activation_at AND r.ends_at=s.reserved_until
      AND s.activation_at=(p.proposal->'interval'->>'startsAt')::timestamptz
      AND s.reserved_until=(p.proposal->'interval'->>'endsAt')::timestamptz
      AND s.work_starts_at=s.activation_at
        + ((p.proposal->'interval'->>'prepMinutes')::integer
         + (p.proposal->'interval'->>'travelMinutes')::integer)*interval '1 minute'
      AND s.work_ends_at=s.reserved_until
        - (p.proposal->'interval'->>'afterMinutes')::integer*interval '1 minute'
      AND s.work_starts_at=(est.snapshot->>'startsAt')::timestamptz
      AND o.dispatch_started_at IS NULL AND o.accepted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM order_dispatch d WHERE d.order_id=o.id)
  );
$$;

CREATE FUNCTION check_planned_order_schedule(p_order_id uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM orders WHERE id=p_order_id AND status='scheduled')
    AND NOT planned_order_schedule_matches(p_order_id) THEN
    RAISE EXCEPTION 'scheduled order requires exact reviewed scope, price and confirmed buffered reservation'
      USING ERRCODE='23514',CONSTRAINT='planned_order_schedule_exact';
  END IF;
END;
$$;

CREATE FUNCTION verify_planned_order_schedule_order() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM check_planned_order_schedule(NEW.id);
  RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER planned_order_schedule_order_check
  AFTER INSERT OR UPDATE ON orders DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.status='scheduled') EXECUTE FUNCTION verify_planned_order_schedule_order();

CREATE FUNCTION verify_planned_order_schedule_metadata() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM orders WHERE id=NEW.order_id AND status='scheduled') THEN
    RAISE EXCEPTION 'schedule must attach to a scheduled order' USING ERRCODE='23514';
  END IF;
  PERFORM check_planned_order_schedule(NEW.order_id);
  RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER planned_order_schedule_metadata_check
  AFTER INSERT ON planned_order_schedules DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION verify_planned_order_schedule_metadata();

-- Until a separately approved activation/cancellation/payment adapter is
-- implemented, no ordinary order handler may transition a scheduled order.
CREATE FUNCTION guard_unreleased_scheduled_order() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.status='scheduled' OR NEW.status='scheduled') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'scheduled order lifecycle is not released' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER scheduled_order_transition_guard BEFORE UPDATE OF status ON orders
  FOR EACH ROW WHEN (OLD.status='scheduled' OR NEW.status='scheduled') EXECUTE FUNCTION guard_unreleased_scheduled_order();

CREATE FUNCTION guard_scheduled_dispatch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM orders WHERE id=NEW.order_id AND status='scheduled') THEN
    RAISE EXCEPTION 'scheduled order cannot enter ordinary dispatch' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER scheduled_order_dispatch_guard BEFORE INSERT OR UPDATE OF order_id ON order_dispatch
  FOR EACH ROW EXECUTE FUNCTION guard_scheduled_dispatch();

-- Metadata is immutable until a dedicated, versioned rescheduling service
-- is introduced. Direct editing would detach the agreed price and time.
CREATE FUNCTION guard_planned_schedule_metadata() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'planned schedule metadata is immutable' USING ERRCODE='23514';
END;
$$;
CREATE TRIGGER planned_schedule_immutable BEFORE UPDATE OR DELETE ON planned_order_schedules
  FOR EACH ROW EXECUTE FUNCTION guard_planned_schedule_metadata();

-- Prevent detached confirmed capacity even if an internal maintenance call
-- touches the reservation. Only the dedicated future adapter may replace it.
CREATE FUNCTION verify_planned_order_schedule_reservation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target uuid;
BEGIN
  SELECT order_id INTO target FROM planned_order_schedules WHERE reservation_id=NEW.id;
  IF target IS NOT NULL THEN
    PERFORM check_planned_order_schedule(target);
  END IF;
  RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER planned_order_schedule_reservation_check
  AFTER UPDATE ON performer_time_reservations DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION verify_planned_order_schedule_reservation();
