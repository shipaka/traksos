import type {Db} from '../db/index.ts';

// Literal source from docs/sql/fleet_lease_preference_grants_candidate.sql.
// Do not normalize whitespace or accept a digest supplied by the runtime.
export const expectedGrantGuardSource="\nbegin\n  if TG_OP = 'INSERT' then\n    if NEW.revoked_at is not null then\n      raise exception 'preference grant must start live';\n    end if;\n    return NEW;\n  end if;\n  if TG_OP = 'DELETE' or TG_OP = 'TRUNCATE' then\n    raise exception 'preference grant history is immutable';\n  end if;\n  if OLD.revoked_at is not null or NEW.revoked_at is null or\n     (to_jsonb(NEW) - 'revoked_at') is distinct from (to_jsonb(OLD) - 'revoked_at') then\n    raise exception 'only irreversible preference grant revocation is allowed';\n  end if;\n  return NEW;\nend;\n";
type Policy={enabled?:boolean;database:string;schema:string;runtimeRole:string;allowInspection:()=>boolean};
type Row={name:string;trigger_type:number;enabled:string;source:string;function_name:string;
  function_schema:string;safe_function:boolean;safe_trigger:boolean;exact_relation:boolean;owner_separate:boolean};
const name=(v:unknown):v is string=>typeof v==='string'&&/^[a-z_][a-z0-9_]{0,62}$/.test(v);
const sql=`select g.tgname::text as name,g.tgtype::integer as trigger_type,g.tgenabled::text as enabled,
  f.prosrc as source,f.proname::text as function_name,fn.nspname::text as function_schema,
  (l.lanname='plpgsql' and f.prokind='f' and f.pronargs=0
    and f.prorettype='pg_catalog.trigger'::regtype and not f.proretset
    and not f.prosecdef and not f.proisstrict and f.provolatile='v'
    and f.proconfig is null) as safe_function,
  (g.tgnargs=0 and g.tgqual is null and g.tgconstraint=0 and g.tgattr::text=''
    and g.tgoldtable is null and g.tgnewtable is null) as safe_trigger,
  pg_catalog.to_regclass(t.relname::text)=t.oid as exact_relation,
  not pg_catalog.pg_has_role(current_user,f.proowner,'MEMBER') as owner_separate
from pg_catalog.pg_trigger g join pg_catalog.pg_class t on t.oid=g.tgrelid
join pg_catalog.pg_namespace n on n.oid=t.relnamespace
join pg_catalog.pg_proc f on f.oid=g.tgfoid
join pg_catalog.pg_namespace fn on fn.oid=f.pronamespace
join pg_catalog.pg_language l on l.oid=f.prolang
where n.nspname=$1 and t.relname='fleet_lease_preference_grants' and not g.tgisinternal
order by g.tgname`;
const triggers=new Map([
  ['fleet_lease_preference_grants_row_guard',31],
  ['fleet_lease_preference_grants_truncate_guard',34]
]);
function exact(rows:Row[],schema:string):boolean{
  if(!Array.isArray(rows)||rows.length!==triggers.size)return false;
  const seen=new Set<string>();
  for(const r of rows){
    if(!r||seen.has(r.name)||!triggers.has(r.name)||triggers.get(r.name)!==r.trigger_type||
      r.enabled!=='O'||r.source!==expectedGrantGuardSource||
      r.function_name!=='fleet_lease_preference_grants_guard'||r.function_schema!==schema||
      r.safe_function!==true||r.safe_trigger!==true||r.exact_relation!==true||r.owner_separate!==true)return false;
    seen.add(r.name);
  }
  return seen.size===triggers.size;
}
/** Candidate grant-history protection only. Actual canonical writers and
 * deployment control remain independent requirements. No application reads. */
export function createFleetLeaseReminderGrantIntegrity(db:Db,o?:Policy){
  if(o?.enabled!==true)return null;
  if(db.driver!=='pg'||!name(o.database)||!name(o.schema)||!name(o.runtimeRole)||
    typeof o.allowInspection!=='function')throw Error('lease reminder grant integrity policy');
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
        const id=await q.one<{db:string;login:string;role:string;primary:boolean;origin:boolean}>(
          "select current_database()::text as db,session_user::text as login,current_user::text as role,not pg_is_in_recovery() as primary,current_setting('session_replication_role')='origin' as origin");
        if(!id||id.db!==database||id.login!==runtimeRole||id.role!==runtimeRole||
          id.primary!==true||id.origin!==true||!gate())return false;
        return exact(await q.query<Row>(sql,[schema]),schema)&&gate();
      });
      return result===true&&gate();
    }catch{return false;}
    finally{busy=false;}
  }
  return {check};
}
