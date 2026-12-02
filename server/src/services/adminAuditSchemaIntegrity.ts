import type {Db,Queryable} from '../db/index.ts';

export interface AuditSchemaIntegrityOptions {
  enabled:boolean;sandbox:boolean;controlRole:string;
}
const checks=['tables','columns','keys','check_constraints'] as const;
type Check=typeof checks[number];
export type AuditSchemaIntegrityResult=
  | {status:'checks_passed'}
  | {status:'blocked';checks:Check[]}
  | {status:'unavailable'};

// Candidate schema from docs/sql/admin_audit_protected_store.sql,
// admin_audit_control_guard.sql and admin_audit_control_revoker.sql (T21).
// Exact columns including types, NOT NULL and default presence. The default
// and CHECK expressions themselves are deliberately not asserted here.
const tables={
  admin_audit_trusted_key:{deployment:'text',key_id:'text',fingerprint:'text',enabled:'bool'},
  admin_audit_control:{deployment:'text',owner_id:'uuid',generation:'int8',enabled:'bool',
    window:'jsonb',key_id:'text',attestation:'jsonb'},
  admin_audit_control_receipt:{deployment:'text',operation_id:'uuid',owner_id:'uuid',
    previous_generation:'int8',new_generation:'int8',action:'text',control_role:'text',created_at:'timestamptz'},
  admin_audit_revoker_binding:{login_name:'name',login_oid:'oid',deployment:'text',owner_id:'uuid',enabled:'bool'}
} as const;
const tableNames=Object.keys(tables);
const defaults=new Set(['admin_audit_trusted_key.enabled','admin_audit_control.enabled',
  'admin_audit_control_receipt.created_at','admin_audit_revoker_binding.enabled']);
const expectedColumns=Object.entries(tables).flatMap(([table_name,columns])=>
  Object.entries(columns).map(([column_name,type_name])=>({table_name,column_name,type_name,
    not_null:true,has_default:defaults.has(table_name+'.'+column_name)})));
function key(table_name:string,kind:'p'|'u'|'f',columns:string[],ref_table:string|null=null,ref_columns:string[]|null=null){
  return {table_name,kind,columns,ref_table,ref_columns};
}
const expectedKeys=[
  key('admin_audit_trusted_key','p',['deployment','key_id']),
  key('admin_audit_control','p',['deployment']),
  key('admin_audit_control','f',['deployment','key_id'],'admin_audit_trusted_key',['deployment','key_id']),
  key('admin_audit_control_receipt','p',['deployment','operation_id']),
  key('admin_audit_control_receipt','u',['deployment','new_generation']),
  key('admin_audit_control_receipt','f',['deployment'],'admin_audit_control',['deployment']),
  key('admin_audit_revoker_binding','p',['login_name']),
  key('admin_audit_revoker_binding','u',['login_oid']),
  key('admin_audit_revoker_binding','f',['deployment'],'admin_audit_control',['deployment'])
];
const expectedChecks=[{table_name:'admin_audit_trusted_key',n:3},{table_name:'admin_audit_control',n:4},
  {table_name:'admin_audit_control_receipt',n:3},{table_name:'admin_audit_revoker_binding',n:0}];

const catalogSql=`
with protected as (
  select c.oid,c.relname::text as table_name,c.relkind,c.relpersistence,c.relispartition
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relname::text=any($1::text[])
), expected_columns as (
  select * from jsonb_to_recordset($2::jsonb) as e(table_name text,column_name text,type_name text,not_null boolean,has_default boolean)
), actual_columns as (
  select p.table_name,a.attname::text as column_name,t.typname::text as type_name,a.attnotnull as not_null,
    a.atthasdef as has_default
  from protected p join pg_attribute a on a.attrelid=p.oid
  join pg_type t on t.oid=a.atttypid join pg_namespace n on n.oid=t.typnamespace
  where a.attnum>0 and not a.attisdropped
), expected_keys as (
  select * from jsonb_to_recordset($3::jsonb) as e(table_name text,kind text,columns text[],ref_table text,ref_columns text[])
), key_rows as (
  select p.table_name,c.contype::text as kind,
    array(select a.attname::text from unnest(c.conkey) with ordinality k(attnum,pos)
      join pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.attnum order by k.pos) as columns,
    case when c.contype='f' then rp.table_name end as ref_table,
    case when c.contype='f' then array(select a.attname::text from unnest(c.confkey) with ordinality k(attnum,pos)
      join pg_attribute a on a.attrelid=c.confrelid and a.attnum=k.attnum order by k.pos) end as ref_columns,
    c.convalidated and not c.condeferrable and not c.condeferred and c.conislocal and c.coninhcount=0
      and case when c.contype='f' then rp.oid is not null and c.confupdtype='a' and c.confdeltype='a' and c.confmatchtype='s'
      else coalesce(i.indisvalid and i.indisready and i.indislive and i.indisunique and i.indimmediate
        and i.indrelid=p.oid and i.indpred is null and i.indexprs is null
        and i.indnkeyatts=cardinality(c.conkey) and i.indnatts=cardinality(c.conkey)
        and array(select unnest(i.indkey::smallint[]))=array(select unnest(c.conkey))
        and (c.contype<>'p' or i.indisprimary),false) end as valid
  from protected p join pg_constraint c on c.conrelid=p.oid
  left join protected rp on rp.oid=c.confrelid left join pg_index i on i.indexrelid=c.conindid
  where c.contype in ('p','u','f')
), actual_keys as (
  select table_name,kind,columns,ref_table,ref_columns from key_rows
), expected_checks as (
  select * from jsonb_to_recordset($4::jsonb) as e(table_name text,n integer)
), actual_checks as (
  select p.table_name,count(c.oid)::integer as n from protected p
  left join pg_constraint c on c.conrelid=p.oid and c.contype='c' group by p.table_name
)
select ((select count(*) from protected)=cardinality($1::text[]) and not exists(
  select 1 from protected p where p.relkind<>'r' or p.relpersistence<>'p' or p.relispartition
  or exists(select 1 from pg_inherits h where h.inhrelid=p.oid or h.inhparent=p.oid)
)) as tables,
(not exists((select * from expected_columns except all select * from actual_columns)
  union all (select * from actual_columns except all select * from expected_columns))
  and not exists(select 1 from protected p join pg_attribute a on a.attrelid=p.oid
    join pg_type t on t.oid=a.atttypid join pg_namespace n on n.oid=t.typnamespace
    where a.attnum>0 and not a.attisdropped and
      (n.nspname<>'pg_catalog' or a.atttypmod<>-1 or a.attidentity<>'' or a.attgenerated<>'' or a.attinhcount<>0))
) as columns,
(not exists((select * from expected_keys except all select * from actual_keys)
  union all (select * from actual_keys except all select * from expected_keys))
  and not exists(select 1 from key_rows where valid is distinct from true)
) as keys,
(not exists((select * from expected_checks except all select * from actual_checks)
  union all (select * from actual_checks except all select * from expected_checks))
  and not exists(select 1 from protected p join pg_constraint c on c.conrelid=p.oid
    where c.contype='c' and (not c.convalidated or not c.conislocal or c.coninhcount<>0))
  and not exists(select 1 from protected p join pg_constraint c on c.conrelid=p.oid where c.contype='x')
) as check_constraints
`;
const unavailable=():AuditSchemaIntegrityResult=>({status:'unavailable'});
/** Internal catalog reader. Caller must establish dedicated offline authority,
 * primary connection and a read-only transaction before invoking this function.
 */
export async function readAdminAuditSchemaCatalog(q:Queryable):Promise<AuditSchemaIntegrityResult>{
  const result=await q.one<Record<Check,boolean>>(catalogSql,[tableNames,
    JSON.stringify(expectedColumns),JSON.stringify(expectedKeys),JSON.stringify(expectedChecks)]);
  if(!result||!checks.every(k=>typeof result[k]==='boolean'))return unavailable();
  const blocked=checks.filter(k=>!result[k]);
  return blocked.length?{status:'blocked',checks:blocked}:{status:'checks_passed'};
}

/** Supplementary offline schema evidence. No grants, writes or activation. */
export function createAdminAuditSchemaIntegrity(db:Db,o:AuditSchemaIntegrityOptions|null){
  const login=o?.enabled===true&&o.sandbox===false&&typeof o.controlRole==='string'&&
    /^[a-z][a-z0-9_]{0,62}$/.test(o.controlRole)?o.controlRole:null;
  return async():Promise<AuditSchemaIntegrityResult>=>{
    if(!login||db.driver!=='pg')return unavailable();
    try{
      return await db.tx(async q=>{
        await q.query('set transaction isolation level repeatable read read only');
        await q.query('set local search_path = pg_catalog, pg_temp');
        await q.query("set local statement_timeout = '3000ms'");
        await q.query("set local lock_timeout = '1000ms'");
        const caller=await q.one<{login:string;effective:string;primary:boolean}>(
          'select session_user::text as login,current_user::text as effective,not pg_is_in_recovery() as primary');
        if(!caller||caller.login!==login||caller.effective!==login||caller.primary!==true)return unavailable();
        return await readAdminAuditSchemaCatalog(q);
      });
    }catch{return unavailable();}
  };
}
