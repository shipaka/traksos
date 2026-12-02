import {createHash} from 'node:crypto';
import type {Queryable} from '../db/index.ts';
export type IsolatedContactEvidence={
  databaseName:string;runId:string;guardSourceSha256:string;
};
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
/** Only for explicitly disposable test/pilot DBs. This does not certify
 * production ACL, backups, failover, retention or all authority writers. */
export function createIsolatedContactReadiness(e:Readonly<IsolatedContactEvidence>){
  if(!/^[a-zA-Z0-9_]{1,63}$/.test(e?.databaseName)||!/(?:^|_)(?:test|pilot)(?:_|$)/.test(e.databaseName)||
    !/^[a-f0-9]{64}$/.test(e.runId)||!(/^[a-f0-9]{64}$/.test(e.guardSourceSha256)))
    throw Error('disposable contact pilot evidence required');
  const pinned={...e};
  return async(q:Queryable):Promise<boolean>=>{
    try{
      const r=await q.one<{db:string;run_id:string;source:string;ready:boolean}>(`select
        current_database() as db, marker.run_id,
        p.prosrc as source,
        (not pg_is_in_recovery() and current_setting('session_replication_role')='origin'
          and p.prosecdef and p.pronargs=0 and p.prorettype='trigger'::regtype
          and p.proconfig=array['search_path=pg_catalog, pg_temp']::text[]
          and s.seqtypid='bigint'::regtype and s.seqmin=1 and s.seqmax=9223372036854775807
          and s.seqincrement=1 and s.seqcache=1 and not s.seqcycle
          and (select count(*)=3 from pg_trigger t
               where t.tgrelid in ('public.orders'::regclass,'public.vehicles'::regclass,'public.users'::regclass)
               and t.tgname='z_order_contact_generation' and t.tgfoid=p.oid and t.tgenabled='O'
               and t.tgtype=23 and t.tgnargs=0 and t.tgqual is null and t.tgattr::text='')
          and not exists(select 1 from pg_trigger t where not t.tgisinternal
            and t.tgrelid in ('public.orders'::regclass,'public.vehicles'::regclass,'public.users'::regclass)
            and t.tgenabled<>'D' and (t.tgtype::int & 3)=3 and (t.tgtype::int & 20)<>0
            and t.tgname>'z_order_contact_generation')
          and (select count(*)=3 from pg_attribute a
            where a.attrelid in ('public.orders'::regclass,'public.vehicles'::regclass,'public.users'::regclass)
              and a.attname='contact_scope_generation' and a.attnotnull and not a.attisdropped
              and a.atttypid='bigint'::regtype and a.attgenerated='' and a.attidentity='')
          and (select count(*)=3 from pg_constraint c
            where c.conrelid in ('public.orders'::regclass,'public.vehicles'::regclass,'public.users'::regclass)
              and c.conname in ('order_contact_generation_positive','vehicle_contact_generation_positive','user_contact_generation_positive')
              and c.contype='c' and c.convalidated)
          and (select count(*)=2 from pg_constraint c
            where c.conrelid='public.order_contact_events'::regclass and c.contype in ('p','u') and c.convalidated)
          and (select count(*)=1 from pg_constraint c
            where c.conrelid='public.order_contact_driver_budgets'::regclass and c.contype='p' and c.convalidated)
        ) as ready
        from public.order_contact_pilot_marker marker
        join pg_proc p on p.oid='public.order_contact_scope_generation_guard()'::regprocedure
        join pg_sequence s on s.seqrelid='public.order_contact_scope_generation_seq'::regclass
        where marker.singleton=true`);
      return r?.db===pinned.databaseName&&r.run_id===pinned.runId&&r.ready===true&&
        typeof r.source==='string'&&hash(r.source)===pinned.guardSourceSha256;
    }catch{return false;}
  };
}
