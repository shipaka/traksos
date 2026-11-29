-- #335: fixed, non-personal source identifier for the first worker adapter.
alter table incident_operations add column source_key text;
alter table incident_operations add constraint incident_operation_source_check
  check (source_key is null or
    (source_key='diagnostics_cleanup' and component='worker' and operation_kind='other'));
