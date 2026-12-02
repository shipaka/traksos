import type {Db} from '../db/index.ts';

type Key={table:string;columns:readonly string[];kind:'p'|'u'|'partial';predicate:string|null};
const expected:readonly Key[]=[
  {table:'fleet_lease_preference_grants',columns:['grant_revision'],kind:'p',predicate:null},
  {table:'fleet_lease_preference_grants',columns:['authority_epoch'],kind:'u',predicate:null},
  {table:'fleet_lease_preference_grants',columns:['recipient_id'],kind:'partial',predicate:'(revoked_at IS NULL)'},
  {table:'fleet_lease_reminder_preferences',columns:['organization_id','recipient_id'],kind:'p',predicate:null},
  {table:'fleet_lease_reminder_preferences',columns:['revision'],kind:'u',predicate:null},
  {table:'fleet_lease_reminder_receipts',columns:['receipt_key'],kind:'p',predicate:null},
  {table:'fleet_lease_reminder_queue',columns:['business_day','grant_revision'],kind:'p',predicate:null}
];
const tables=[...new Set(expected.map(x=>x.table))];
type Policy={enabled?:boolean;database:string;schema:string;runtimeRole:string;allowInspection:()=>boolean};
type Row={table_name:string;key_columns:string[];constraint_kind:string|null;predicate:string|null;
  index_name:string;valid:boolean;ready:boolean;live:boolean;immediate:boolean;btree:boolean;
  plain_keys:boolean;no_include:boolean;constraint_immediate:boolean;correct_resolution:boolean};
const validName=(v:unknown):v is string=>typeof v==='string'&&/^[a-z_][a-z0-9_]{0,62}$/.test(v);

const sql=`select t.relname::text as table_name, ix.relname::text as index_name,
  array(select a.attname::text from unnest(i.indkey) with ordinality as k(attnum,pos)
    join pg_catalog.pg_attribute a on a.attrelid=t.oid and a.attnum=k.attnum
    where k.pos<=i.indnkeyatts order by k.pos) as key_columns,
  c.contype::text as constraint_kind, pg_catalog.pg_get_expr(i.indpred,t.oid) as predicate,
  i.indisvalid as valid,i.indisready as ready,i.indislive as live,i.indimmediate as immediate,
  am.amname='btree' as btree,i.indexprs is null as plain_keys,
  i.indnatts=i.indnkeyatts as no_include,
  case when c.oid is null then true else
    c.convalidated and not c.condeferrable and not c.condeferred end as constraint_immediate,
  pg_catalog.to_regclass(t.relname::text)=t.oid as correct_resolution
from pg_catalog.pg_index i join pg_catalog.pg_class t on t.oid=i.indrelid
join pg_catalog.pg_namespace n on n.oid=t.relnamespace
join pg_catalog.pg_class ix on ix.oid=i.indexrelid
join pg_catalog.pg_am am on am.oid=ix.relam
left join pg_catalog.pg_constraint c on c.conindid=i.indexrelid and c.conrelid=t.oid
  and c.contype in ('p','u')
where n.nspname=$1 and t.relname=any($2::text[]) and i.indisunique
order by t.relname,ix.relname`;

function matches(r:Row,k:Key):boolean{
  return r.table_name===k.table&&Array.isArray(r.key_columns)&&
    r.key_columns.length===k.columns.length&&r.key_columns.every((v,i)=>v===k.columns[i])&&
    r.constraint_kind===(k.kind==='partial'?null:k.kind)&&r.predicate===k.predicate&&
    (k.kind!=='partial'||r.index_name==='fleet_lease_preference_grants_one_live_recipient')&&
    r.valid===true&&r.ready===true&&r.live===true&&r.immediate===true&&r.btree===true&&
    r.plain_keys===true&&r.no_include===true&&r.constraint_immediate===true&&r.correct_resolution===true;
}
/** Strict candidate baseline. Additional unique indexes can change write
 * behavior and must be reviewed rather than silently accepted. */
function exact(rows:Row[]):boolean{
  if(!Array.isArray(rows)||rows.length!==expected.length)return false;
  const remaining=[...expected],seen=new Set<string>();
  for(const r of rows){
    if(!r||!validName(r.index_name)||seen.has(r.index_name))return false;
    seen.add(r.index_name);
    const at=remaining.findIndex(k=>matches(r,k));
    if(at<0)return false;
    remaining.splice(at,1);
  }
  return remaining.length===0;
}
/** Optional read-only uniqueness baseline; not a full database attestation. */
export function createFleetLeaseReminderUniquenessPreflight(db:Db,o?:Policy){
  if(o?.enabled!==true)return null;
  if(db.driver!=='pg'||!validName(o.database)||!validName(o.schema)||!validName(o.runtimeRole)||
    typeof o.allowInspection!=='function')throw Error('lease reminder uniqueness policy');
  const {database,schema,runtimeRole,allowInspection}=o;
  let busy=false;
  function gate(){try{return allowInspection()===true;}catch{return false;}}
  async function check():Promise<boolean>{
    if(busy||!gate())return false;
    busy=true;
    try{
      const result=await db.tx(async q=>{
        await q.query('set transaction isolation level repeatable read read only');
        await q.query("set local statement_timeout = '3000ms'");
        await q.query("set local lock_timeout = '500ms'");
        if(!gate())return false;
        const id=await q.one<{db:string;login:string;role:string;primary:boolean}>(
          'select current_database()::text as db,session_user::text as login,current_user::text as role,not pg_is_in_recovery() as primary');
        if(!id||id.db!==database||id.login!==runtimeRole||id.role!==runtimeRole||id.primary!==true||!gate())return false;
        const rows=await q.query<Row>(sql,[schema,[...tables]]);
        return gate()&&exact(rows);
      });
      return result===true&&gate();
    }catch{return false;}
    finally{busy=false;}
  }
  return {check};
}
