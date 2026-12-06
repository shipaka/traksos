-- #170/#530: immutable internal checkout preparation, NOT financial consent.
-- No order/reserve/payment authority is granted by this table.
CREATE TABLE planned_checkout_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id uuid NOT NULL REFERENCES performer_time_reservations(id) ON DELETE RESTRICT,
  reservation_version integer NOT NULL CHECK(reservation_version>=1),
  price_id uuid NOT NULL REFERENCES planned_visit_scope_prices(id) ON DELETE RESTRICT,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  request_key text NOT NULL CHECK(request_key ~ '^[A-Za-z0-9_-]{16,100}$'),
  snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
  fingerprint text NOT NULL CHECK(fingerprint ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  UNIQUE(owner_id,request_key),
  CHECK(expires_at>created_at AND expires_at<=created_at+interval '10 minutes')
);
CREATE INDEX planned_checkout_drafts_price_expiry ON planned_checkout_drafts(price_id,expires_at);
CREATE FUNCTION guard_planned_checkout_draft() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'checkout preparation is immutable' USING ERRCODE='23514';
END;
$$;
CREATE TRIGGER planned_checkout_draft_immutable BEFORE UPDATE OR DELETE ON planned_checkout_drafts
  FOR EACH ROW EXECUTE FUNCTION guard_planned_checkout_draft();

-- Even a direct internal insert must refer to the current exact reviewed price.
-- This is structural evidence, not verification of consent or banking.
CREATE FUNCTION check_planned_checkout_draft_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM performer_time_reservations r
    JOIN planned_order_intents i ON i.id=r.planned_intent_id AND i.owner_id=r.client_id
    JOIN planned_visit_scopes sc ON sc.reservation_id=r.id AND sc.reservation_version=r.agreement_version
    JOIN planned_visit_scope_prices p ON p.scope_id=sc.id
    JOIN planned_reservation_estimates e ON e.id=sc.estimate_id AND e.reservation_id=r.id
      AND e.reservation_version=sc.reservation_version
    WHERE r.id=NEW.reservation_id AND r.agreement_version=NEW.reservation_version
      AND r.status='selected' AND r.order_id IS NULL AND r.client_id=NEW.owner_id
      AND r.selected_by=r.performer_id AND i.status='owner_allowed' AND i.decided_by=r.client_id
      AND sc.decision='accepted' AND sc.decided_by=r.performer_id
      AND p.id=NEW.price_id AND p.proposed_by=r.performer_id AND p.reviewed_by=r.client_id AND p.reviewed_at IS NOT NULL
      AND e.owner_id=r.client_id AND e.acknowledged_at IS NOT NULL
      AND NEW.snapshot->>'reservationId'=r.id::text AND NEW.snapshot->>'version'=r.agreement_version::text
      AND NEW.snapshot->>'priceId'=p.id::text AND NEW.snapshot->>'ownerId'=r.client_id::text
      AND NEW.snapshot->>'performerId'=r.performer_id::text AND NEW.snapshot->>'intentId'=i.id::text
      AND NEW.snapshot->>'vehicleId'=i.vehicle_id::text AND NEW.snapshot->>'createdBy'=i.created_by::text
      AND NEW.snapshot->>'service'=i.service AND NEW.snapshot->>'description'=sc.description
      AND NEW.snapshot->'proposal'=p.proposal AND NEW.snapshot->'estimate'=e.snapshot
      AND (NEW.snapshot->>'workStartsAt')::timestamptz=r.starts_at
      AND (NEW.snapshot->>'workEndsAt')::timestamptz=r.ends_at
      AND NEW.expires_at<=(p.proposal->'interval'->>'startsAt')::timestamptz
      AND NEW.snapshot @> '{"schema":1,"financialConsent":false,"bookingConfirmed":false,"orderCreated":false,"livePaymentReady":false}'::jsonb
  ) THEN
    RAISE EXCEPTION 'checkout preparation does not match exact reviewed price and negotiation'
      USING ERRCODE='23514',CONSTRAINT='planned_checkout_draft_exact';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER planned_checkout_draft_insert_check BEFORE INSERT ON planned_checkout_drafts
  FOR EACH ROW EXECUTE FUNCTION check_planned_checkout_draft_insert();
