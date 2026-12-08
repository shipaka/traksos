-- Only new, never-attempted auction invitations carry a short call deadline.
-- Existing bids and invitations remain untouched. Null is not a delivery receipt.
alter table order_dispatch add column if not exists auction_notify_until timestamptz;
create index if not exists dispatch_auction_notify_pending on order_dispatch(auction_notify_until,id)
  where status='bidding' and auction_notify_until is not null;
