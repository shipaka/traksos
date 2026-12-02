import type {Db,Queryable} from '../db/index.ts';

export interface AuditControlPreflightOptions{
  enabled:boolean;sandbox:boolean;
  controlRole:string;revokerOwnerRole:string;readerOwnerRole:string;
}
const checks=['primary','roles','schema','tables','functions','definer_privileges','guards'] as const;
type Check=typeof checks[number];
export type AuditControlPreflightResult=
  {status:'checks_passed'}|{status:'blocked';checks:Check[]}|{status:'unavailable'};
const role=(v:unknown):v is string=>typeof v==='string'&&/^[a-z][a-z0-9_]{0,62}$/.test(v);
const unavailable=():AuditControlPreflightResult=>({status:'unavailable'});

// One catalog snapshot. Deliberately conservative: reject outbound role
// memberships, broad direct/column table access and schema creation rights.
const catalogSql=`
with expected_roles(role_name,kind) as (
  values ($1::text,'offline'),($2::text,'revoker'),($3::text,'reader')
), roles as (
  select r.*,e.kind from pg_roles r join expected_roles e on r.rolname::text=e.role_name
), ns as (select oid from pg_namespace where nspname='public'),
tables as (
  select c.oid,c.relowner,c.relname,c.relkind from pg_class c join ns n on c.relnamespace=n.oid
  where c.relname in ('admin_audit_control','admin_audit_control_receipt','admin_audit_revoker_binding','admin_audit_trusted_key')
), expected_functions(proc_oid,kind,volatility) as (
  values (to_regprocedure('public.admin_audit_revoke(text,uuid,uuid,bigint,text)'),'revoker','v'),
         (to_regprocedure('public.admin_audit_reconcile(text,uuid,uuid,bigint,text)'),'reader','s')
), funcs as (
  select p.*,e.kind,e.volatility from expected_functions e join pg_proc p on p.oid=e.proc_oid
), columns as (
  select t.oid,t.relname,a.attnum,a.attname from tables t join pg_attribute a on a.attrelid=t.oid
  where a.attnum>0 and not a.attisdropped
), column_policy as (
  select r.oid as role_oid,c.oid as table_oid,c.attnum,p.privilege,
    case when p.privilege='SELECT' then
      (r.kind='reader' and ((c.relname='admin_audit_control' and c.attname in ('deployment','owner_id','generation'))
        or (c.relname='admin_audit_control_receipt' and c.attname in ('deployment','owner_id','operation_id','previous_generation','new_generation','action','control_role'))
        or (c.relname='admin_audit_revoker_binding' and c.attname in ('login_name','login_oid','deployment','owner_id','enabled'))))
      or (r.kind='revoker' and ((c.relname='admin_audit_control' and c.attname in ('deployment','owner_id','generation','enabled'))
        or (c.relname='admin_audit_revoker_binding' and c.attname in ('login_name','login_oid','deployment','owner_id','enabled'))))
    when p.privilege='UPDATE' then r.kind='revoker' and ((c.relname='admin_audit_control' and c.attname in ('generation','enabled'))
        or (c.relname='admin_audit_revoker_binding' and c.attname='enabled'))
    when p.privilege='INSERT' then r.kind='revoker' and c.relname='admin_audit_control_receipt'
        and c.attname in ('deployment','operation_id','owner_id','previous_generation','new_generation','action','control_role')
    else false end as allowed
  from roles r cross join columns c cross join (values ('SELECT'),('INSERT'),('UPDATE'),('REFERENCES')) p(privilege)
  where r.kind in ('reader','revoker')
), expected_guards(table_name,trigger_name,fn_name,trigger_type) as (
  values ('admin_audit_control','admin_audit_control_guard_row','admin_audit_control_guard',27),
    ('admin_audit_control','admin_audit_control_no_truncate','admin_audit_control_receipt_immutable',34),
    ('admin_audit_control_receipt','admin_audit_control_receipt_no_change','admin_audit_control_receipt_immutable',58)
)
select not pg_is_in_recovery() as primary,
  ((select count(*)=3 from roles) and not exists (
    select 1 from roles r where r.rolsuper or r.rolcreaterole or r.rolcreatedb or r.rolreplication or r.rolbypassrls
      or r.rolcanlogin<>(r.kind='offline')
      or exists (select 1 from pg_auth_members m where m.member=r.oid or m.roleid=r.oid)
  )) as roles,
  ((select count(*)=1 from ns) and not exists (
    select 1 from roles r cross join ns n
    where has_schema_privilege(r.oid,n.oid,'CREATE') or not has_schema_privilege(r.oid,n.oid,'USAGE')
       or has_database_privilege(r.oid,current_database(),'CREATE')
  )) as schema,
  ((select count(*)=4 from tables) and not exists (
    select 1 from tables t cross join roles r
    where t.relkind<>'r' or t.relowner=r.oid
      or (r.kind='offline' and (
        has_table_privilege(r.oid,t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        or has_any_column_privilege(r.oid,t.oid,'SELECT,INSERT,UPDATE,REFERENCES')))
      or (r.kind='reader' and (
        has_table_privilege(r.oid,t.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        or has_any_column_privilege(r.oid,t.oid,'INSERT,UPDATE,REFERENCES')))
  )) as tables,
  ((select count(*)=2 from funcs) and not exists (
    select 1 from funcs f
    where not f.prosecdef or f.prokind<>'f' or f.provolatile::text<>f.volatility
      or f.proconfig is distinct from array['search_path=pg_catalog, pg_temp']::text[]
      or not exists(select 1 from roles r where r.kind=f.kind and r.oid=f.proowner)
      or not exists(select 1 from roles r where r.kind='offline' and has_function_privilege(r.oid,f.oid,'EXECUTE')
        and not has_function_privilege(r.oid,f.oid,'EXECUTE WITH GRANT OPTION'))
      or exists(select 1 from aclexplode(coalesce(f.proacl,acldefault('f',f.proowner))) a
        where a.privilege_type='EXECUTE' and (a.grantee<>f.proowner
          and (a.is_grantable or not exists(select 1 from roles r where r.kind='offline' and r.oid=a.grantee))))
  )) as functions,
  ((select count(*)=4 from tables) and (select count(*)=3 from roles) and not exists (
    select 1 from column_policy p where has_column_privilege(p.role_oid,p.table_oid,p.attnum,p.privilege) is distinct from p.allowed
      or has_column_privilege(p.role_oid,p.table_oid,p.attnum,p.privilege||' WITH GRANT OPTION')
  ) and not exists (
    select 1 from roles r cross join tables t where r.kind in ('reader','revoker')
      and has_table_privilege(r.oid,t.oid,'DELETE,TRUNCATE,TRIGGER,REFERENCES')
  )) as definer_privileges,
  (not exists (
    select 1 from expected_guards e where not exists (
      select 1 from tables t join pg_trigger g on g.tgrelid=t.oid join pg_proc p on p.oid=g.tgfoid
        join ns n on p.pronamespace=n.oid
      where t.relname=e.table_name and g.tgname=e.trigger_name and not g.tgisinternal
        and g.tgenabled in ('O','A') and g.tgtype::integer=e.trigger_type
        and g.tgqual is null and g.tgnargs=0 and g.tgattr::text='' and p.proname=e.fn_name
    )
  ) and not exists (
    select 1 from tables t join pg_trigger g on g.tgrelid=t.oid
    where not g.tgisinternal and not exists (select 1 from expected_guards e where e.table_name=t.relname and e.trigger_name=g.tgname)
  )) as guards
`;

/** Internal catalog reader. Caller must establish dedicated offline authority,
 * primary connection and a read-only transaction before invoking this function.
 */
export async function readAdminAuditControlCatalog(q:Queryable,config:readonly string[]):Promise<AuditControlPreflightResult>{
  const result=await q.one<Record<Check,boolean>>(catalogSql,[...config]);
  if(!result||!checks.every(k=>typeof result[k]==='boolean'))return unavailable();
  const blocked=checks.filter(k=>!result[k]);
  return blocked.length?{status:'blocked',checks:blocked}:{status:'checks_passed'};
}

/** Offline diagnostic only; passing these checks does not authorize activation.
 * Run through the dedicated control login, never a production runtime pool.
 */
export function createAdminAuditControlPreflight(db:Db,o:AuditControlPreflightOptions|null){
  const valid=!!o&&o.enabled===true&&o.sandbox===false&&role(o.controlRole)&&role(o.revokerOwnerRole)&&role(o.readerOwnerRole)
    &&new Set([o.controlRole,o.revokerOwnerRole,o.readerOwnerRole]).size===3;
  const config=valid&&o?[o.controlRole,o.revokerOwnerRole,o.readerOwnerRole]:null;
  return async():Promise<AuditControlPreflightResult>=>{
    if(!config||db.driver!=='pg')return unavailable();
    try{
      return await db.tx(async q=>{
        await q.query('set transaction read only');
        await q.query('set local search_path = pg_catalog, pg_temp');
        await q.query("set local statement_timeout = '3000ms'");
        await q.query("set local lock_timeout = '1000ms'");
        const caller=await q.one<{login:string;effective:string}>('select session_user::text as login,current_user::text as effective');
        if(!caller||caller.login!==config[0]||caller.effective!==config[0])return unavailable();
        return await readAdminAuditControlCatalog(q,config);
      });
    }catch{return unavailable();}
  };
}
