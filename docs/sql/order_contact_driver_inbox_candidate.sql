-- INACTIVE. Apply after contact events and budget candidate, only in disposable pilot.
CREATE INDEX order_contact_driver_inbox_idx
  ON public.order_contact_events(contact_id,order_id) WHERE role='driver' AND action='propose';
