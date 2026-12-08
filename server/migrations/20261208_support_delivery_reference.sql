-- A shop delivery is not a repair order. Preserve only the reference and the
-- order number known to the assigned courier at the time of the request.
alter table support_tickets add column if not exists delivery_id uuid references shop_courier_deliveries(id) on delete set null;
alter table support_tickets add column if not exists delivery_number integer;
alter table support_tickets add constraint support_delivery_context_exclusive check (delivery_number is null or (order_id is null and ledger_entry_id is null));
alter table support_tickets add constraint support_delivery_number_required check (delivery_id is null or delivery_number is not null);
create index if not exists support_delivery_owner_open on support_tickets(user_id, delivery_id) where status='open' and delivery_id is not null;
