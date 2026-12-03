-- INACTIVE. Existing consent event stream, separate role-specific index.
CREATE INDEX order_contact_mechanic_inbox_idx
  ON public.order_contact_events(contact_id,order_id) WHERE role='mechanic' AND action='propose';
