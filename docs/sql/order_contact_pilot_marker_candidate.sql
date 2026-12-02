-- DISPOSABLE TEST/PILOT ONLY. Never an automatic production migration.
CREATE TABLE public.order_contact_pilot_marker (
  singleton boolean PRIMARY KEY CHECK(singleton),
  run_id text NOT NULL CHECK(run_id ~ '^[0-9a-f]{64}$')
);
REVOKE ALL ON TABLE public.order_contact_pilot_marker FROM PUBLIC;
-- Caller inserts one fresh random run_id after candidate DDL, with independent
-- expected value retained in test process memory. No restore approval implied.
