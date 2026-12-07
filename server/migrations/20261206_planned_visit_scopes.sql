-- #170: one explicitly shared scope per negotiated time revision.
-- This is NOT a booking, order, financial consent, or reserved interval.
ALTER TABLE planned_reservation_estimates
  ADD CONSTRAINT planned_estimate_scope_identity UNIQUE(id,reservation_id,reservation_version);
CREATE TABLE planned_visit_scopes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id uuid NOT NULL REFERENCES performer_time_reservations(id) ON DELETE RESTRICT,
  reservation_version integer NOT NULL CHECK(reservation_version>=1),
  estimate_id uuid NOT NULL,
  description text NOT NULL CHECK(length(trim(description)) BETWEEN 5 AND 1000),
  decision text NOT NULL DEFAULT 'pending' CHECK(decision IN ('pending','accepted','declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid REFERENCES users(id),
  UNIQUE(reservation_id,reservation_version),
  FOREIGN KEY(estimate_id,reservation_id,reservation_version)
    REFERENCES planned_reservation_estimates(id,reservation_id,reservation_version) ON DELETE RESTRICT,
  CHECK((decision='pending' AND decided_at IS NULL AND decided_by IS NULL)
    OR (decision IN ('accepted','declined') AND decided_at IS NOT NULL AND decided_by IS NOT NULL))
);
