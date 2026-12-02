import type {Db} from '../db/index.ts';

type Column=readonly [name:string,type:string,notNull:boolean];
const manifest:Readonly<Record<string,readonly Column[]>>=Object.freeze({
  fleet_lease_preference_grants:[
    ['grant_revision','uuid',true],['authority_epoch','uuid',true],
    ['organization_id','uuid',true],['recipient_id','uuid',true],['membership_id','uuid',true],
    ['approval_evidence_id','text',true],['vehicle_manifest','jsonb',true],
    ['issued_at','timestamp with time zone',true],['revoked_at','timestamp with time zone',false]
  ],
  fleet_lease_reminder_preferences:[
    ['organization_id','text',true],['recipient_id','uuid',true],['authority_epoch','text',true],
    ['revision','uuid',true],['enabled','boolean',true],['lead_days','integer[]',true],
    ['updated_at','timestamp with time zone',true]
  ],
  fleet_lease_reminder_receipts:[
    ['receipt_key','text',true],['created_at','timestamp with time zone',true]
  ],
  fleet_lease_reminder_queue:[
    ['business_day','date',true],['grant_revision','uuid',true],['organization_id','uuid',true],
    ['recipient_id','uuid',true],['authority_epoch','uuid',true],['state','text',true],
    ['attempts','integer',true],['available_at','timestamp with time zone',true],
    ['claim_token','uuid',false],['lease_until','timestamp with time zone',false]
  ]
});
const names=Object.keys(manifest);
type Policy={enabled?:boolean;database:string;schema:string;runtimeRole:string;allowInspection:()=>boolean};
type Identity={database_name:unknown;login_role:unknown;effective_role:unknown;primary:unknown;
  safe_role:unknown;schema_usable:unknown};
type CatalogRow={relation_name:string;column_name:string;column_type:string;not_null:boolean;
  exact_resolution:boolean;ordinary:boolean;runtime_not_owner:boolean;no_rls:boolean;
  receipt_safe:boolean;generated:string;identity_kind:string};
const name=(v:unknown):v is string=>typeof v==='string'&&/^[a-z_][a-z0-9_]{0,62}$/.test(v);

const identitySql=`select current_database()::text as database_name,session_user::text as login_role,
  current_user::text as effective_role,not pg_is_in_recovery() as primary,
  exists(select 1 from pg_catalog.pg_roles r where r.rolname=current_user
    and not (r.rolsuper or r.rolcreaterole or r.rolcreatedb or r.rolreplication or r.rolbypassrls)) as safe_role,
  pg_catalog.has_schema_privilege(current_user,$1,'USAGE') as schema_usable`;
const catalogSql=`select c.relname::text as relation_name,a.attname::text as column_name,
  pg_catalog.format_type(a.atttypid,a.atttypmod) as column_type,a.attnotnull as not_null,
  pg_catalog.to_regclass(c.relname::text)=c.oid as exact_resolution,
  c.relkind='r' and c.relpersistence='p' and not c.relispartition as ordinary,
  not pg_catalog.pg_has_role(current_user,c.relowner,'MEMBER') as runtime_not_owner,
  not (c.relrowsecurity or c.relforcerowsecurity) as no_rls,
  case when c.relname='fleet_lease_reminder_receipts' then
    not (pg_catalog.has_table_privilege(current_user,c.oid,'UPDATE,DELETE,TRUNCATE,TRIGGER')
      or pg_catalog.has_any_column_privilege(current_user,c.oid,'UPDATE'))
    else true end as receipt_safe,
  a.attgenerated::text as generated,a.attidentity::text as identity_kind
from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
join pg_catalog.pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped
where n.nspname=$1 and c.relname=any($2::text[])
order by c.relname,a.attnum`;
function exact(rows:CatalogRow[]):boolean{
  const expected=new Map<string,Column>();
  for(const [table,cols] of Object.entries(manifest))
    for(const col of cols)expected.set(table+'.'+col[0],col);
  if(!Array.isArray(rows)||rows.length!==expected.size)return false;
  for(const r of rows){
    if(!r||typeof r.relation_name!=='string'||typeof r.column_name!=='string')return false;
    const key=r.relation_name+'.'+r.column_name,c=expected.get(key);
    if(!c||r.column_type!==c[1]||r.not_null!==c[2]||r.exact_resolution!==true||
      r.ordinary!==true||r.runtime_not_owner!==true||r.no_rls!==true||r.receipt_safe!==true||
      r.generated!==''||r.identity_kind!=='')return false;
    expected.delete(key);
  }
  return expected.size===0;
}
/** Candidate worker storage baseline only. Not a complete DDL, privileges,
 * canonical data, or deployment attestation. Never mutates the database.
 */
export function createFleetLeaseReminderStoragePreflight(db:Db,o?:Policy){
  if(o?.enabled!==true)return null;
  if(db.driver!=='pg'||!name(o.database)||!name(o.schema)||!name(o.runtimeRole)||
    typeof o.allowInspection!=='function')throw Error('lease reminder storage policy');
  const {database,schema,runtimeRole,allowInspection}=o;
  function gate(){try{return allowInspection()===true;}catch{return false;}}
  let busy=false;
  async function check():Promise<boolean>{
    if(busy||!gate())return false;
    busy=true;
    try{
      const result=await db.tx(async q=>{
        await q.query('set transaction isolation level repeatable read read only');
        await q.query("set local statement_timeout = '3000ms'");
        await q.query("set local lock_timeout = '500ms'");
        if(!gate())return false;
        const i=await q.one<Identity>(identitySql,[schema]);
        if(!i||i.database_name!==database||i.login_role!==runtimeRole||i.effective_role!==runtimeRole||
          i.primary!==true||i.safe_role!==true||i.schema_usable!==true||!gate())return false;
        const rows=await q.query<CatalogRow>(catalogSql,[schema,[...names]]);
        return gate()&&exact(rows);
      });
      return result===true&&gate();
    }catch{return false;}
    finally{busy=false;}
  }
  return {check};
}
