-- Professional editorial text shares the canonical DTC identity, not a parallel catalogue.
alter table diagnostic_codes add column if not exists editorial_master_only boolean not null default false;
