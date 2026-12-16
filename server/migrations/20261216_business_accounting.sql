-- A station appointment is bound to the granting owner as well as the centre.
create table station_accountant_access (
 id uuid primary key default gen_random_uuid(),
 center_id uuid not null references service_centers(id),
 granted_by uuid not null references users(id),
 employee uuid not null references users(id),
 invited_at timestamptz not null default now(),
 expires_at timestamptz not null default (now()+interval '24 hours'),
 accepted_at timestamptz,
 ended_at timestamptz,
 ended_by uuid references users(id),
 check (employee <> granted_by)
);
create unique index station_accountant_current on station_accountant_access(center_id,granted_by,employee)
 where ended_at is null;
create index station_accountant_lookup on station_accountant_access(employee) where ended_at is null;

-- Read-only bridge for statement reconciliation. No user-facing write grants.
-- Only verified business account entries, never invoice/UI payment flags.
create table accounting_statement_matches (
 statement_entry text primary key check (length(btrim(statement_entry)) between 4 and 200),
 payment_id uuid references payments(id),
 station_event_id bigint references service_payment_events(id),
 amount_kopecks bigint not null check (amount_kopecks>0),
 direction text not null check(direction in ('receipt','refund')),
 settled_at timestamptz not null,
 verified_at timestamptz not null default now(),
 reversed_at timestamptz,
 check (num_nonnulls(payment_id,station_event_id)=1),
 check (payment_id is null or direction='receipt')
);
create unique index accounting_statement_payment on accounting_statement_matches(payment_id) where reversed_at is null;
create unique index accounting_statement_station on accounting_statement_matches(station_event_id) where reversed_at is null;
