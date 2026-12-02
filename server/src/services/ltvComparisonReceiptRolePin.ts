import type {Db,Queryable} from "../db/index.ts";
import {createLtvReceiptExecution,type LtvReceiptExecutionAuthority,type LtvReceiptExecutionPolicy} from "../ops/ltvComparisonReceiptExecution.ts";

type Lane="reader"|"budget"|"guard";
export type LtvReceiptRoleConfig=Readonly<{
  database:string;owner:string;app:string;reader:string;budget:string;guard:string;
  systemIdentifier:string;databaseOid:string;postmasterStartedUs:string;
}>;
const names=(v:unknown):v is string=>typeof v==="string"&&/^[a-z][a-z0-9_]{0,62}$/.test(v)&&!v.startsWith("pg_")&&v!=="public";
const inventory=[
  "ltv_security.read_ltv_comparison_receipt(text,bigint,text,text)",
  "ltv_security.reserve_ltv_receipt_budget(text,integer)",
  "ltv_security.acquire_ltv_receipt_slot(text)",
  "ltv_security.holds_ltv_receipt_slot(text,integer)",
  "ltv_security.matches_ltv_receipt_primary(text,text,text)"
] as const;
const laneFunctions={reader:[inventory[0],inventory[4]],budget:[inventory[1],inventory[4]],guard:[inventory[2],inventory[3],inventory[4]]};
const laneQueries:Record<Lane,Readonly<Record<string,number>>>={
  reader:{
    "select not pg_is_in_recovery() as primary":0,
    "select ltv_security.read_ltv_comparison_receipt($1,$2::bigint,$3,$4) as generation":4
  },
  budget:{
    "select not pg_is_in_recovery() as primary":0,
    "select ltv_security.reserve_ltv_receipt_budget($1,$2::integer) as reserved":2
  },
  guard:{
    "select ltv_security.acquire_ltv_receipt_slot($1) as slot, pg_backend_pid() as backend":1,
    "select pg_backend_pid()=$3::integer and ltv_security.holds_ltv_receipt_slot($1,$2::integer) as ok":3
  }
};
const settings={
  reader:["set transaction read only","set local statement_timeout = '5s'"],
  budget:["set local statement_timeout = '5s'","set local lock_timeout = '2s'"],
  guard:["set transaction isolation level read committed","set local statement_timeout = '5s'",
    "set local lock_timeout = '2s'","set local idle_in_transaction_session_timeout = '180s'"]
};
const pinSql=`
with ns as (select oid,nspowner from pg_catalog.pg_namespace where nspname='ltv_security'),
role_state as (select oid,rolsuper,rolcreaterole,rolcreatedb,rolreplication,rolbypassrls,rolcanlogin
 from pg_catalog.pg_roles where rolname=current_user)
select current_database()=$1 and session_user=$2 and current_user=$2
 and not pg_catalog.pg_is_in_recovery()
 and (select count(*)=1 and coalesce(bool_and(rolcanlogin and not rolsuper and not rolcreaterole
   and not rolcreatedb and not rolreplication and not rolbypassrls
   and not exists(select 1 from pg_catalog.pg_roles m where m.oid<>r.oid
     and pg_catalog.pg_has_role(r.oid,m.oid,'MEMBER'))),false) from role_state r)
 and exists(select 1 from ns where nspowner=pg_catalog.to_regrole($3)
   and pg_catalog.has_schema_privilege(current_user,oid,'USAGE')
   and not pg_catalog.has_schema_privilege(current_user,oid,'CREATE')
   and not pg_catalog.has_schema_privilege(current_user,oid,'USAGE WITH GRANT OPTION'))
 and (select count(*)=5 from unnest($4::text[]) x(sig)
   join pg_catalog.pg_proc p on p.oid=pg_catalog.to_regprocedure(x.sig)
   join ns on p.pronamespace=ns.oid
   where p.proowner=pg_catalog.to_regrole($3) and p.prosecdef and p.prokind='f'
   and p.proconfig=array['search_path=pg_catalog, pg_temp']::text[]
   and not pg_catalog.has_function_privilege($5::name,p.oid,'EXECUTE'))
 and not exists(select 1 from pg_catalog.pg_proc p join ns on p.pronamespace=ns.oid
   where pg_catalog.has_function_privilege(current_user,p.oid,'EXECUTE')
    is distinct from (p.oid in (select pg_catalog.to_regprocedure(s)::oid from unnest($6::text[]) x(s)))
   or pg_catalog.has_function_privilege(current_user,p.oid,'EXECUTE WITH GRANT OPTION'))
 and not exists(select 1 from pg_catalog.pg_class c join ns on c.relnamespace=ns.oid
   where case when c.relkind in ('r','p','v','m','f') then
     pg_catalog.has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     or pg_catalog.has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
   when c.relkind='S' then pg_catalog.has_sequence_privilege(current_user,c.oid,'USAGE,SELECT,UPDATE')
   else false end) as ok
`;
const boundedDecimal=(v:unknown,min:bigint,max:bigint):v is string=>
  typeof v==="string"&&/^-?[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)>=min&&BigInt(v)<=max;
function checkedConfig(config:LtvReceiptRoleConfig):LtvReceiptRoleConfig{
  const {database,owner,app,reader,budget,guard,systemIdentifier,databaseOid,postmasterStartedUs}=config;
  if(![database,owner,app,reader,budget,guard].every(names)||
    new Set([owner,app,reader,budget,guard]).size!==5||
    !boundedDecimal(systemIdentifier,-9223372036854775808n,9223372036854775807n)||
    !boundedDecimal(databaseOid,1n,4294967295n)||
    !boundedDecimal(postmasterStartedUs,1n,9223372036854775807n))throw Error("invalid receipt role configuration");
  return Object.freeze({database,owner,app,reader,budget,guard,systemIdentifier,databaseOid,postmasterStartedUs});
}
const blocked=()=>{throw Error("receipt database lane blocked");};

/** Narrow transaction facade for the existing receipt services, not a general
 * SQL sandbox or deployment gate. Setup runs before the first catalog read. */
export function pinLtvReceiptLane(db:Db,lane:Lane,config:LtvReceiptRoleConfig):Db{
  const cfg=checkedConfig(config);
  if(db.driver!=="pg"||!Object.hasOwn(laneQueries,lane))throw Error("invalid receipt database lane");
  return {
    driver:"pg",
    query:async()=>blocked(),one:async()=>blocked(),exec:async()=>blocked(),close:async()=>blocked(),
    async tx<T>(fn:(q:Queryable)=>Promise<T>):Promise<T>{
      let entered=false;
      return db.tx(async raw=>{
        if(entered)return blocked();
        entered=true;
        for(const sql of settings[lane])await raw.query(sql);
        await raw.query("set local search_path = pg_catalog, pg_temp");
        const check=async()=>{
          const row=await raw.one<{ok:unknown}>(pinSql,
            [cfg.database,cfg[lane],cfg.owner,[...inventory],cfg.app,[...laneFunctions[lane]]]);
          if(row?.ok!==true)blocked();
          const primary=await raw.one<{ok:unknown}>(
            "select ltv_security.matches_ltv_receipt_primary($1,$2,$3) as ok",
            [cfg.systemIdentifier,cfg.databaseOid,cfg.postmasterStartedUs]);
          if(primary?.ok!==true)blocked();
        };
        await check();
        let active=true,failed=false;
        const query:Queryable["query"]=async <R>(sql:string,params:unknown[]=[]):Promise<R[]>=>{
          if(!active||failed) return blocked();
          if(settings[lane].includes(sql)&&params.length===0)return [];
          if(!Object.hasOwn(laneQueries[lane],sql)||laneQueries[lane][sql]!==params.length){
            failed=true;return blocked();
          }
          return raw.query<R>(sql,params);
        };
        try{
          const result=await fn({query,async one<R>(sql:string,params?:unknown[]){
            return (await query<R>(sql,params))[0]??null;
          }});
          active=false;
          if(failed)return blocked();
          await check();
          return result;
        }finally{active=false;}
      });
    }
  };
}

/** Internal composition only; caller owns the three separately provisioned pools. */
export function createRolePinnedLtvReceiptExecution(
  dbs:Readonly<Record<Lane,Db>>,config:LtvReceiptRoleConfig,
  authority:LtvReceiptExecutionAuthority,policy:LtvReceiptExecutionPolicy){
  const cfg=checkedConfig(config);
  if(new Set([dbs.reader,dbs.budget,dbs.guard]).size!==3)throw Error("receipt lanes must be distinct");
  return createLtvReceiptExecution(pinLtvReceiptLane(dbs.reader,"reader",cfg),
    pinLtvReceiptLane(dbs.budget,"budget",cfg),authority,policy,pinLtvReceiptLane(dbs.guard,"guard",cfg));
}
