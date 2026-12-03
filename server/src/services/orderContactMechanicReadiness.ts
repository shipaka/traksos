import {createHash} from 'node:crypto';
import type {Queryable} from '../db/index.ts';
import {createIsolatedContactReadiness,type IsolatedContactEvidence} from './orderContactPilotReadiness.ts';
export type IsolatedMechanicEvidence=IsolatedContactEvidence&{mechanicGuardSourceSha256:string};
export function createIsolatedMechanicReadiness(e:Readonly<IsolatedMechanicEvidence>){
  const driver=createIsolatedContactReadiness(e);
  if(!/^[a-f0-9]{64}$/.test(e.mechanicGuardSourceSha256))throw Error('mechanic guard evidence required');
  const expected=e.mechanicGuardSourceSha256;
  return async(q:Queryable)=>{
    if(!await driver(q))return false;
    try{
      const r=await q.one<{source:string;ready:boolean}>(`select p.prosrc as source,
        (p.prosecdef and p.pronargs=0 and p.prorettype='trigger'::regtype
          and p.proconfig=array['search_path=pg_catalog, pg_temp']::text[]
          and (select count(*)=3 from pg_trigger t where t.tgrelid in
            ('public.fleet_organizations'::regclass,'public.fleet_organization_memberships'::regclass,
             'public.fleet_organization_vehicle_scopes'::regclass)
            and t.tgname='z_contact_mechanic_generation' and t.tgfoid=p.oid and t.tgenabled='O'
            and t.tgtype=23 and t.tgnargs=0 and t.tgqual is null and t.tgattr::text='')
          and not exists(select 1 from pg_trigger t where not t.tgisinternal and t.tgrelid in
            ('public.fleet_organizations'::regclass,'public.fleet_organization_memberships'::regclass,
             'public.fleet_organization_vehicle_scopes'::regclass)
            and t.tgenabled<>'D' and (t.tgtype::int & 3)=3 and (t.tgtype::int & 20)<>0 and t.tgname>'z_contact_mechanic_generation')
          and (select count(*)=3 from pg_attribute a where a.attrelid in
            ('public.fleet_organizations'::regclass,'public.fleet_organization_memberships'::regclass,
             'public.fleet_organization_vehicle_scopes'::regclass)
            and a.attname='contact_scope_generation' and a.attnotnull and not a.attisdropped
            and a.atttypid='bigint'::regtype and a.attgenerated='' and a.attidentity='')
          and (select count(*)=3 from pg_constraint c where c.conrelid in
            ('public.fleet_organizations'::regclass,'public.fleet_organization_memberships'::regclass,
             'public.fleet_organization_vehicle_scopes'::regclass)
            and c.conname in ('contact_mechanic_org_generation_positive','contact_mechanic_member_generation_positive','contact_mechanic_grant_generation_positive')
            and c.contype='c' and c.convalidated)) as ready
        from pg_proc p where p.oid='public.order_contact_mechanic_generation_guard()'::regprocedure`);
      return r?.ready===true&&typeof r.source==='string'&&createHash('sha256').update(r.source).digest('hex')===expected&&await driver(q);
    }catch{return false;}
  };
}
