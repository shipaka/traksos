-- Operator snapshot for deferred SITRAK review. No database changes.
-- Use a read-only PostgreSQL account on an authorized staging copy.
begin transaction isolation level repeatable read read only;
select json_build_object(
  'schema','traksos.dtc.operator-snapshot.v1',
  'capturedAt',to_char(transaction_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),
  'canonical',coalesce((
    select json_agg(json_build_object(
      'protocol',protocol,'make',make,'ecu',ecu,'code',code,
      'title_ru',title_ru,'review_state',review_state
    ) order by protocol,make,ecu,code)
    from diagnostic_codes
    where upper(protocol) in ('J1939','UDS')
  ),'[]'::json),
  'staging',coalesce((
    select json_agg(json_build_object(
      'id',id,'protocol',protocol,'make',make,'ecu',ecu,'variant',variant,
      'code',code,'review_state',review_state
    ) order by protocol,make,ecu,variant,code,id)
    from diagnostic_code_candidates
    where upper(protocol) in ('J1939','UDS')
  ),'[]'::json)
);
commit;
