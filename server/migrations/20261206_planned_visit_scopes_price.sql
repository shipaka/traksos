-- One immutable price proposal for the exact accepted scope.
-- Never writes orders, payment state, or confirmed reserved ranges.
CREATE TABLE planned_visit_scope_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_id uuid NOT NULL UNIQUE REFERENCES planned_visit_scopes(id) ON DELETE RESTRICT,
  proposal jsonb NOT NULL CHECK(jsonb_typeof(proposal)='object'),
  proposed_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid REFERENCES users(id),
  reviewed_at timestamptz,
  CHECK((reviewed_at IS NULL)=(reviewed_by IS NULL))
);
