-- Candidate only. Requires separately reviewed owner rights to pg_control_system().
-- No grants, configuration data or activation are installed here.
-- Exact comparison of operator-pinned values; never returns actual identity.
create function ltv_security.matches_ltv_receipt_primary(
 p_system text,p_database_oid text,p_started_us text)
returns boolean language sql security definer
set search_path=pg_catalog,pg_temp as $$
 select coalesce(not pg_is_in_recovery()
   and p_system ~ '^-?[1-9][0-9]{0,18}$'
   and p_database_oid ~ '^[1-9][0-9]{0,9}$'
   and p_started_us ~ '^[1-9][0-9]{0,18}$'
   and exists(select 1 from pg_control_system() c
     where c.system_identifier::text=p_system)
   and exists(select 1 from pg_database d
     where d.datname=current_database() and d.oid::text=p_database_oid)
   and (extract(epoch from pg_postmaster_start_time())*1000000)::bigint::text=p_started_us,
 false)
$$;
revoke all on function ltv_security.matches_ltv_receipt_primary(text,text,text) from public;
-- Only the three receipt lane roles may execute after review.
-- Do not grant pg_control_system directly to those roles.
-- A trusted operator must pin values independently before enabling.
-- Restart, physical cluster change or database replacement requires review.
-- System identifier is shared by physical replicas; start time is not a
-- cryptographic instance identifier. No split-brain or TLS guarantee.
