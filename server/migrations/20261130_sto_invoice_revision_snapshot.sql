-- One provenance record per canonical service invoice. No separate ledger.
create table sto_invoice_revision_snapshots (
  booking_id uuid primary key,
  version bigint not null,
  work_generation bigint not null check (work_generation>=0),
  amount bigint not null check (amount between 100 and 100000000),
  parts_amount bigint not null check (parts_amount between 0 and amount),
  fee_base bigint not null check (fee_base=amount-parts_amount),
  issued_at timestamptz not null default now(),
  foreign key (booking_id,version) references sto_repair_final_approvals(booking_id,version)
);
