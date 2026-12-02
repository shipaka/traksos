-- CANDIDATE ONLY. Requires Q and R. No runtime grants or migration.
-- Historical receipt is NOT proof that a selection is still active.
-- No raw review data, inventory, current selector or financial amounts.
create function ltv_security.read_ltv_comparison_receipt(
 p_scope text,p_expected bigint,p_bundle text,p_ref text)
returns text language sql security definer set search_path=pg_catalog,pg_temp as $$
 select generation::text
 from ltv_security.ltv_comparison_events
 where not pg_is_in_recovery()
   and p_scope ~ '^[A-Za-z0-9_.:-]{1,128}$'
   and p_ref ~ '^[A-Za-z0-9_.:-]{1,128}$'
   and (p_bundle is null or p_bundle ~ '^[A-Za-z0-9_.:-]{1,128}$')
   and p_expected between 0 and 9223372036854775806
   and scope_id=p_scope and review_ref=p_ref
   and generation-1=p_expected and bundle_id is not distinct from p_bundle
   and recorded_at<=clock_timestamp()
$$;
revoke all on function ltv_security.read_ltv_comparison_receipt(text,bigint,text,text) from public;
-- Provision only an independent historical-receipt reader. Do not grant
-- access to events directly or reuse the ordinary public API login.
-- No matching row is inconclusive, including an in-flight writer.
