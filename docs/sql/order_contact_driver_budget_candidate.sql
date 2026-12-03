-- INACTIVE CANDIDATE. Do not execute or move into active migrations before release.
BEGIN;
CREATE TABLE public.order_contact_driver_budgets (
  lane text NOT NULL CHECK(lane IN ('read','change','withdraw','inbox','mechanic_read','mechanic_change','mechanic_withdraw','mechanic_inbox')),
  scope text NOT NULL CHECK(scope IN ('global','actor','session','actor_order')),
  identity text NOT NULL CHECK(identity ~ '^[0-9a-f]{64}$'),
  bucket bigint NOT NULL CHECK(bucket>0),
  used integer NOT NULL CHECK(used BETWEEN 1 AND 1000000),
  PRIMARY KEY(lane,scope,identity,bucket),
  CHECK((scope='global' AND identity=repeat('0',64)) OR
        (scope<>'global' AND identity<>repeat('0',64)))
);
CREATE INDEX order_contact_driver_budgets_expiry_idx
  ON public.order_contact_driver_budgets(bucket);
REVOKE ALL ON TABLE public.order_contact_driver_budgets FROM PUBLIC;
-- Review owner/runtime/retention role separation; do not grant DELETE to runtime.
-- No automatic cleanup or retention period is activated here.
COMMIT;
