import type {Db,Queryable} from "../db/index.ts";
import {copyLtvComparisonRoles,inspectLtvComparisonRolesInSnapshot,type LtvComparisonRoles,type LtvComparisonPreflight} from "./ltvComparisonRolePreflight.ts";
import {inspectLtvComparisonFunctionIntegrityInSnapshot,type LtvComparisonFunctionIntegrity} from "./ltvComparisonFunctionIntegrity.ts";

import {inspectLtvComparisonStorageInSnapshot,type LtvComparisonStorageResult} from "./ltvComparisonStorageIntegrity.ts";

export type LtvCatalogIdentity=Readonly<{database:string;login:string;effectiveRole:string}>;
export type LtvCatalogAccess=Readonly<{allowed:(identity:LtvCatalogIdentity,roles:LtvComparisonRoles)=>Promise<boolean>}>;
type Blocked=Extract<LtvComparisonPreflight|LtvComparisonFunctionIntegrity|LtvComparisonStorageResult,{status:"blocked"}>;
export type LtvCatalogResult=Blocked|{status:"blocked";reason:"authority"|"busy"|"identity"}|
  {status:"catalog_matches";functions:number;relations:number;columns:number;keyConstraints:number;immutableTriggers:number};

const safeName=(v:unknown):v is string=>typeof v==="string"&&/^[a-z][a-z0-9_]{0,62}$/.test(v)&&!v.startsWith("pg_")&&v!=="public";
const identitySql=`
select pg_catalog.current_database()=$1 and session_user::text=$2 and current_user::text=$3
  and not pg_catalog.pg_is_in_recovery()
  and current_setting('transaction_isolation')='repeatable read'
  and current_setting('transaction_read_only')='on' as ok
`;
async function identityMatches(q:Queryable,p:LtvCatalogIdentity):Promise<boolean>{
  const rows=await q.query<{ok:unknown}>(identitySql,[p.database,p.login,p.effectiveRole]);
  return rows.length===1&&rows[0].ok===true;
}

/** Operator-only candidate. The same snapshot must pass T, U and W.
 * Not an activation gate, DDL fence, or authorization provider. */
export function createLtvComparisonCatalogPreflight(db:Db,identity:LtvCatalogIdentity,roles:LtvComparisonRoles,access:LtvCatalogAccess):
  {inspect:()=>Promise<LtvCatalogResult>}{
  const pinned=Object.freeze({database:identity.database,login:identity.login,effectiveRole:identity.effectiveRole});
  const rolePin=copyLtvComparisonRoles(roles);
  const allowed=access.allowed.bind(access);
  let busy=false;
  async function inspect():Promise<LtvCatalogResult>{
    if(!rolePin||![pinned.database,pinned.login,pinned.effectiveRole].every(safeName)||
      pinned.login!==pinned.effectiveRole||Object.values(rolePin).includes(pinned.login))
      return {status:"blocked",reason:"configuration"};
    if(db.driver!=="pg")return {status:"blocked",reason:"database"};
    if(busy)return {status:"blocked",reason:"busy"};
    busy=true;
    try{
      if(await allowed(pinned,rolePin)!==true)return {status:"blocked",reason:"authority"};
      const result=await db.tx(async(q):Promise<LtvCatalogResult>=>{
        await q.query("set transaction isolation level repeatable read, read only");
        await q.query("set local statement_timeout = '5s'");
        await q.query("set local lock_timeout = '2s'");
        if(!await identityMatches(q,pinned))return {status:"blocked",reason:"identity"};
        // Recheck even if Db.tx repeats a serialization-failed transaction.
        if(await allowed(pinned,rolePin)!==true)return {status:"blocked",reason:"authority"};
        const acl=await inspectLtvComparisonRolesInSnapshot(q,rolePin);
        if(acl.status!=="catalog_matches")return acl;
        const bodies=await inspectLtvComparisonFunctionIntegrityInSnapshot(q,rolePin.owner);
        if(bodies.status!=="catalog_matches")return bodies;
        if(acl.functions!==bodies.functions)return {status:"blocked",reason:"function"};
        const storage=await inspectLtvComparisonStorageInSnapshot(q,rolePin.owner);
        if(storage.status!=="catalog_matches")return storage;
        if(acl.relations!==storage.relations)return {status:"blocked",reason:"columns"};
        if(!await identityMatches(q,pinned))return {status:"blocked",reason:"identity"};
        return {status:"catalog_matches",functions:acl.functions,relations:storage.relations,
          columns:storage.columns,keyConstraints:storage.keyConstraints,immutableTriggers:storage.immutableTriggers};
      });
      // Do not disclose diagnostics from a now unauthorized observation.
      if(await allowed(pinned,rolePin)!==true)return {status:"blocked",reason:"authority"};
      return result;
    }catch{return {status:"blocked",reason:"database"};}
    finally{busy=false;}
  }
  return {inspect};
}
