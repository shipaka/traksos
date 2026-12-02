import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {publicationFunctions,publicationRoleKinds,publicationTables,publicationColumns,publicationKeys,
  publicationCheckCounts,publicationGuards,publicationColumnGrants,type PublicationRoles} from './adminAuditPublicationCatalogManifest.ts';

export interface PublicationCatalogOptions {enabled:boolean;sandbox:boolean;roles:PublicationRoles}
const groups=['roles','tables','columns','keys','checks','privileges','functions','guards'] as const;
type Group=typeof groups[number];
export type PublicationCatalogResult={status:'checks_passed'}|{status:'blocked';groups:Group[]}|{status:'unavailable'};
const unavailable=():PublicationCatalogResult=>({status:'unavailable'});
const role=(x:unknown):x is string=>typeof x==='string'&&/^[a-z][a-z0-9_]{0,62}$/.test(x);
const allTables=['admin_audit_control','admin_audit_trusted_key','admin_audit_control_receipt','admin_audit_revoker_binding',
  ...Object.keys(publicationTables)];
const signatures=publicationFunctions.map(f=>'public.'+f.name+'('+f.args+')');
const catalogSql=`
with expected_roles as (
  select * from jsonb_to_recordset($1::jsonb) as e(kind text,role_name text)
), roles as (
  select r.*,e.kind from pg_roles r join expected_roles e on r.rolname::text=e.role_name
), ns as (select oid from pg_namespace where nspname='public'),
tables as (
  select c.*,c.relname::text as table_name from pg_class c join ns n on c.relnamespace=n.oid
  where c.relname::text=any($2::text[])
), target as (select * from tables where table_name=any($3::text[])),
expected_columns as (
  select * from jsonb_to_recordset($4::jsonb) as e(table_name text,column_name text,type_name text,has_default boolean)
), actual_columns as (
  select t.table_name,a.attname::text as column_name,p.typname::text as type_name,a.atthasdef as has_default
  from target t join pg_attribute a on a.attrelid=t.oid join pg_type p on p.oid=a.atttypid
  where a.attnum>0 and not a.attisdropped
), expected_keys as (
  select * from jsonb_to_recordset($5::jsonb) as e(table_name text,kind text,columns text[],ref_table text,ref_columns text[])
), key_rows as (
  select t.table_name,c.contype::text as kind,
    array(select a.attname::text from unnest(c.conkey) with ordinality k(num,pos)
      join pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.num order by k.pos) as columns,
    case when c.contype='f' then ref.table_name end as ref_table,
    case when c.contype='f' then array(select a.attname::text from unnest(c.confkey) with ordinality k(num,pos)
      join pg_attribute a on a.attrelid=c.confrelid and a.attnum=k.num order by k.pos) end as ref_columns,
    c.convalidated and not c.condeferrable and not c.condeferred and c.conislocal and c.coninhcount=0 and
    case when c.contype='f' then ref.oid is not null and c.confupdtype='a' and c.confdeltype='a' and c.confmatchtype='s'
      else coalesce(i.indisvalid and i.indisready and i.indislive and i.indisunique and i.indimmediate
        and i.indrelid=t.oid and i.indpred is null and i.indexprs is null
        and i.indnkeyatts=cardinality(c.conkey) and i.indnatts=cardinality(c.conkey)
        and array(select unnest(i.indkey::smallint[]))=array(select unnest(c.conkey))
        and (c.contype<>'p' or i.indisprimary),false) end as valid
  from target t join pg_constraint c on c.conrelid=t.oid
  left join tables ref on ref.oid=c.confrelid left join pg_index i on i.indexrelid=c.conindid
  where c.contype in ('p','u','f')
), actual_keys as (select table_name,kind,columns,ref_table,ref_columns from key_rows),
expected_checks as (select * from jsonb_to_recordset($6::jsonb) as e(table_name text,n integer)),
actual_checks as (
  select t.table_name,count(c.oid)::integer as n from target t
  left join pg_constraint c on c.conrelid=t.oid and c.contype='c' group by t.table_name
), grants as (
  select * from jsonb_to_recordset($7::jsonb) as e(role_kind text,table_name text,column_name text,privilege text)
), matrix as (
  select r.oid as role_oid,r.kind,t.oid as table_oid,t.table_name,a.attnum,a.attname::text as column_name,v.privilege,
    exists(select 1 from grants g where g.role_kind=r.kind and g.table_name=t.table_name
      and g.column_name=a.attname::text and g.privilege=v.privilege) as allowed
  from roles r cross join tables t join pg_attribute a on a.attrelid=t.oid
  cross join (values('SELECT'),('INSERT'),('UPDATE'),('REFERENCES')) v(privilege)
  where r.kind<>'tableOwner' and a.attnum>0 and not a.attisdropped
), expected_guards as (
  select * from jsonb_to_recordset($8::jsonb) as e(name text,signature text,type integer)
)
select
  ((select count(*) from roles)=cardinality($9::text[]) and not exists(
    select 1 from roles r where r.rolsuper or r.rolcreaterole or r.rolcreatedb or r.rolreplication or r.rolbypassrls
      or r.rolcanlogin<>(r.kind in ('auditor','publisher','approver','runtime'))
      or exists(select 1 from pg_auth_members m where m.member=r.oid or m.roleid=r.oid)
      or has_database_privilege(r.oid,current_database(),'CREATE')
      or exists(select 1 from ns n where has_schema_privilege(r.oid,n.oid,'CREATE')
        or not has_schema_privilege(r.oid,n.oid,'USAGE'))
  )) as roles,
  ((select count(*) from tables)=cardinality($2::text[]) and not exists(
    select 1 from target t where t.relkind<>'r' or t.relpersistence<>'p' or t.relispartition
      or t.relrowsecurity or t.relforcerowsecurity or t.relowner<>(select oid from roles where kind='tableOwner')
      or exists(select 1 from pg_inherits h where h.inhrelid=t.oid or h.inhparent=t.oid)
      or exists(select 1 from pg_rewrite w where w.ev_class=t.oid)
  ) and not exists(select 1 from tables t join roles r on r.oid=t.relowner where r.kind<>'tableOwner')) as tables,
  (not exists((select * from expected_columns except all select * from actual_columns)
    union all (select * from actual_columns except all select * from expected_columns))
    and not exists(select 1 from target t join pg_attribute a on a.attrelid=t.oid
      join pg_type p on p.oid=a.atttypid join pg_namespace n on n.oid=p.typnamespace
      left join pg_attrdef d on d.adrelid=t.oid and d.adnum=a.attnum
      where a.attnum>0 and not a.attisdropped and (not a.attnotnull or n.nspname<>'pg_catalog'
        or a.atttypmod<>-1 or a.attidentity<>'' or a.attgenerated<>'' or a.attinhcount<>0
        or (a.atthasdef and pg_get_expr(d.adbin,d.adrelid) is distinct from 'false')))) as columns,
  (not exists((select * from expected_keys except all select * from actual_keys)
    union all (select * from actual_keys except all select * from expected_keys))
    and not exists(select 1 from key_rows where valid is distinct from true)) as keys,
  (not exists((select * from expected_checks except all select * from actual_checks)
    union all (select * from actual_checks except all select * from expected_checks))
    and not exists(select 1 from target t join pg_constraint c on c.conrelid=t.oid
      where c.contype='x' or (c.contype='c' and (not c.convalidated or not c.conislocal or c.coninhcount<>0)))) as checks,
  (not exists(select 1 from matrix m where
      has_column_privilege(m.role_oid,m.table_oid,m.attnum,m.privilege) is distinct from m.allowed
      or has_column_privilege(m.role_oid,m.table_oid,m.attnum,m.privilege||' WITH GRANT OPTION'))
    and not exists(select 1 from roles r cross join tables t where r.kind<>'tableOwner'
      and has_table_privilege(r.oid,t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
    and not exists(select 1 from tables t cross join lateral aclexplode(coalesce(t.relacl,acldefault('r',t.relowner))) a
      where a.grantee=0)
    and not exists(select 1 from tables t join pg_attribute a on a.attrelid=t.oid
      cross join lateral aclexplode(a.attacl) acl where acl.grantee=0)) as privileges,
  (not exists(select 1 from expected_guards e where not exists(
    select 1 from target t join pg_trigger g on g.tgrelid=t.oid
      where t.table_name='admin_audit_publication_approval' and g.tgname=e.name and not g.tgisinternal
        and g.tgfoid=to_regprocedure(e.signature) and g.tgtype::integer=e.type
        and g.tgenabled in ('O','A') and g.tgqual is null and g.tgnargs=0 and g.tgattr::text=''
  )) and not exists(select 1 from target t join pg_trigger g on g.tgrelid=t.oid where not g.tgisinternal
    and not (t.table_name='admin_audit_publication_approval' and exists(
      select 1 from expected_guards e where e.name=g.tgname)))) as guards
`;
interface FunctionRow {
  signature:string;body:string|null;name:string|null;owner:string|null;language:string|null;kind:string|null;
  definer:boolean|null;volatility:string|null;returns:string|null;returns_set:boolean|null;strict:boolean|null;
  leakproof:boolean|null;parallel:string|null;config:string[]|null;defaults:number|null;variadic:string|null;
  output:string|null;output_type:string|null;allowed:boolean|null;overloads:number;
}
const functionSql=`
select e.signature,p.prosrc as body,p.proname::text as name,r.rolname::text as owner,l.lanname::text as language,
  p.prokind::text as kind,p.prosecdef as definer,p.provolatile::text as volatility,t.typname::text as returns,
  p.proretset as returns_set,p.proisstrict as strict,p.proleakproof as leakproof,p.proparallel::text as parallel,
  p.proconfig as config,p.pronargdefaults::integer as defaults,p.provariadic::text as variadic,
  case when p.proretset and p.proargmodes[array_length(p.proargmodes,1)]='t' then p.proargnames[array_length(p.proargnames,1)] end as output,
  case when p.proretset then (select typname::text from pg_type where oid=p.proallargtypes[array_length(p.proallargtypes,1)]) end as output_type,
  (p.oid is not null and not exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    where a.privilege_type='EXECUTE' and a.grantee<>p.proowner
      and (e.caller is null or a.grantee is distinct from (select oid from pg_roles where rolname=e.caller) or a.is_grantable))
    and (e.caller is null or (has_function_privilege(e.caller,p.oid,'EXECUTE')
      and not has_function_privilege(e.caller,p.oid,'EXECUTE WITH GRANT OPTION')))) as allowed,
  (select count(*)::integer from pg_proc x where x.pronamespace=p.pronamespace and x.proname=p.proname) as overloads
from jsonb_to_recordset($1::jsonb) as e(signature text,caller text)
left join pg_proc p on p.oid=to_regprocedure(e.signature)
left join pg_roles r on r.oid=p.proowner left join pg_language l on l.oid=p.prolang
left join pg_type t on t.oid=p.prorettype
`;
function matches(row:FunctionRow,f:typeof publicationFunctions[number],roles:PublicationRoles){
  const guard=f.caller===null;
  const path=guard?'pg_catalog':'pg_catalog,pg_temp';
  return row.name===f.name&&row.owner===roles[f.owner]&&typeof row.body==='string'&&row.body.length<=65536&&
    createHash('sha256').update(row.body,'utf8').digest('hex')===f.digest&&row.language==='plpgsql'&&row.kind==='f'&&
    row.definer===!guard&&row.volatility==='v'&&row.returns===(guard?'trigger':'record')&&row.returns_set===!guard&&
    row.strict===false&&row.leakproof===false&&row.parallel==='u'&&row.defaults===0&&row.variadic==='0'&&
    Array.isArray(row.config)&&row.config.length===1&&row.config[0].replace(/ /g,'')==='search_path='+path&&
    row.output===f.output&&row.output_type===(guard?null:f.output==='matches'?'bool':'text')&&row.allowed===true&&row.overloads===1;
}
export async function readAdminAuditPublicationCatalog(q:Queryable,roles:PublicationRoles):Promise<PublicationCatalogResult>{
  const expected=publicationRoleKinds.map(kind=>({kind,role_name:roles[kind]}));
  const result=await q.one<Record<Exclude<Group,'functions'>,boolean>>(catalogSql,[JSON.stringify(expected),allTables,
    Object.keys(publicationTables),JSON.stringify(publicationColumns),JSON.stringify(publicationKeys),
    JSON.stringify(publicationCheckCounts),JSON.stringify(publicationColumnGrants),JSON.stringify(publicationGuards),publicationRoleKinds]);
  if(!result||!groups.filter(g=>g!=='functions').every(g=>typeof result[g]==='boolean'))return unavailable();
  const rows=await q.query<FunctionRow>(functionSql,[JSON.stringify(publicationFunctions.map((f,i)=>({
    signature:signatures[i],caller:f.caller===null?null:roles[f.caller]
  })))]);
  if(!Array.isArray(rows)||rows.length!==signatures.length||new Set(rows.map(r=>r?.signature)).size!==signatures.length||
    !rows.every(r=>r&&signatures.includes(r.signature)))return unavailable();
  const functionsOk=publicationFunctions.every((f,i)=>matches(rows.find(r=>r.signature===signatures[i])!,f,roles));
  const blocked=groups.filter(g=>g==='functions'?!functionsOk:!result[g]);
  return blocked.length?{status:'blocked',groups:blocked}:{status:'checks_passed'};
}
/** Separate offline catalog evidence. Never mounts or authorizes activation. */
export function createAdminAuditPublicationCatalog(db:Db,o:PublicationCatalogOptions|null){
  const valid=!!o&&o.enabled===true&&o.sandbox===false&&!!o.roles&&
    publicationRoleKinds.every(k=>role(o.roles[k]))&&new Set(publicationRoleKinds.map(k=>o.roles[k])).size===publicationRoleKinds.length;
  const roles=valid&&o?{...o.roles}:null;
  return async():Promise<PublicationCatalogResult>=>{
    if(!roles||db.driver!=='pg')return unavailable();
    try{return await db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      await q.query('set local search_path = pg_catalog, pg_temp');
      await q.query("set local statement_timeout = '3000ms'");
      await q.query("set local lock_timeout = '1000ms'");
      const c=await q.one<{login:string;effective:string;primary:boolean}>(
        'select session_user::text as login,current_user::text as effective,not pg_is_in_recovery() as primary');
      if(!c||c.login!==roles.auditor||c.effective!==roles.auditor||c.primary!==true)return unavailable();
      return readAdminAuditPublicationCatalog(q,roles);
    });}catch{return unavailable();}
  };
}
