import type {Db,Queryable} from "../db/index.ts";
import {ltvComparisonFunctionManifest} from "./ltvComparisonFunctionManifest.ts";

export type LtvComparisonFunctionIntegrity =
  | {status:"catalog_matches";functions:number}
  | {status:"blocked";reason:"configuration"|"database"|"function";object?:string};

const checkSql=`
select count(*)=1 and coalesce(bool_and(
 p.oid=pg_catalog.to_regprocedure($1)
 and p.proowner=pg_catalog.to_regrole($2)
 and p.prokind='f' and p.prosecdef and not p.proisstrict and not p.proretset
 and not p.proleakproof and p.provolatile='v' and p.proparallel='u'
 and p.pronargdefaults=0 and p.provariadic=0 and p.prosupport=0
 and p.proargmodes is null and p.proallargtypes is null
 and p.proargnames=$3::text[]
 and p.prorettype=pg_catalog.to_regtype($4)
 and l.lanname=$5 and p.proconfig=array['search_path=pg_catalog, pg_temp']::text[]
 and pg_catalog.convert_to(p.prosrc,'UTF8')=pg_catalog.convert_to($6,'UTF8')
),false) as ok
from pg_catalog.pg_proc p
join pg_catalog.pg_namespace n on n.oid=p.pronamespace
join pg_catalog.pg_language l on l.oid=p.prolang
where n.nspname='ltv_security' and p.proname=$7
`;

const safeOwner=(owner:unknown):owner is string=>typeof owner==="string"&&/^[a-z][a-z0-9_]{0,62}$/.test(owner)&&!owner.startsWith("pg_")&&owner!=="public";

/** Internal helper: caller owns the primary read-only catalog transaction. */
export async function inspectLtvComparisonFunctionIntegrityInSnapshot(q:Queryable,owner:string):Promise<LtvComparisonFunctionIntegrity>{
  if(!safeOwner(owner))return {status:"blocked",reason:"configuration"};
  for(const entry of ltvComparisonFunctionManifest){
    const rows=await q.query<{ok:unknown}>(checkSql,[
      entry.signature,owner,[...entry.argNames],entry.resultType,entry.language,entry.body,entry.name
    ]);
    if(rows.length!==1||rows[0].ok!==true)
      return {status:"blocked",reason:"function",object:entry.name};
  }
  return {status:"catalog_matches",functions:ltvComparisonFunctionManifest.length};
}

/** Exact source/metadata snapshot of Q/R/S. No DDL, no data reads. */
export async function inspectLtvComparisonFunctionIntegrity(db:Db,owner:string):Promise<LtvComparisonFunctionIntegrity>{
  if(!safeOwner(owner))return {status:"blocked",reason:"configuration"};
  if(db.driver!=="pg")return {status:"blocked",reason:"database"};
  try{
    return await db.tx(async(q):Promise<LtvComparisonFunctionIntegrity>=>{
      await q.query("set transaction isolation level repeatable read, read only");
      await q.query("set local statement_timeout = '5s'");
      const primary=await q.query<{ok:unknown}>("select not pg_catalog.pg_is_in_recovery() as ok");
      if(primary.length!==1||primary[0].ok!==true)return {status:"blocked",reason:"database"};
      return inspectLtvComparisonFunctionIntegrityInSnapshot(q,owner);
    });
  }catch{return {status:"blocked",reason:"database"};}
}
