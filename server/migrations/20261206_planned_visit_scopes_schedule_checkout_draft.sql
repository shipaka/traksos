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
