import type {Db} from "../db/index.ts";
import type {LtvCohortScope} from "./ltvCohortSnapshot.ts";
import type {LtvPaymentObservation} from "./ltvPaymentObservation.ts";
import type {LtvObservedInvoiceReview} from "./ltvPaymentObservationReview.ts";
import type {LtvObservationReviewSource} from "./ltvObservationReviewSource.ts";
import type {LtvInventory} from "./ltvInventoryReconciliation.ts";
import {collectLtvObservationComparison,type LtvComparisonAuthority,type LtvComparisonInventorySource,
  type LtvComparisonPin,type LtvComparisonCollection} from "./ltvObservationComparisonCollector.ts";

const keys=["scopeId","releaseId","methodologyRevision","currency","cohortStart","cohortEnd","observedThrough"] as const;
const hash=(v:unknown)=>typeof v==="string"&&/^[0-9a-f]{64}$/.test(v);
const key=(v:unknown)=>typeof v==="string"&&/^[A-Za-z0-9_.:-]{1,128}$/.test(v);
const limit=(v:number,max:number)=>Number.isSafeInteger(v)&&v>=1&&v<=max;
export interface LtvComparisonInternalAccess {
  /** Live independent authorization for this fixed scope and observation;
   * never a boolean sourced from browser or a caller-provided identity. */
  allowed(scope:Readonly<LtvCohortScope>,digest:string):Promise<boolean>;
}
const sql={
  pin:"select ltv_security.read_ltv_comparison_pin($1::jsonb,$2) as value",
  reviews:"select ltv_security.read_ltv_comparison_reviews($1::jsonb,$2,$3,$4) as value",
  inventory:"select ltv_security.read_ltv_comparison_inventory($1::jsonb,$2,$3,$4,$5,$6) as value"
} as const;
/** Candidate dedicated internal PG reader. No public mount or writes.
 * P validates exact pins, row commitments, membership and final authority. */
export function createLtvComparisonPg(db:Db,fixedScope:LtvCohortScope,digest:string,access:LtvComparisonInternalAccess):
  {authority:LtvComparisonAuthority;reviews:LtvObservationReviewSource;inventory:LtvComparisonInventorySource}{
  const scope=Object.freeze(Object.fromEntries(keys.map(k=>[k,fixedScope[k]])) as unknown as LtvCohortScope);
  if(!hash(digest)||!keys.every(k=>key(scope[k]))||scope.currency!=="RUB")throw Error("invalid fixed scope");
  async function read(s:Readonly<LtvCohortScope>,d:string,kind:keyof typeof sql,tail:unknown[]):Promise<unknown>{
    if(db.driver!=="pg"||d!==digest||!keys.every(k=>s[k]===scope[k])||
      await access.allowed(scope,digest)!==true)throw Error("comparison unavailable");
    const result=await db.tx(async q=>{
      await q.query("set transaction read only");
      await q.query("set local statement_timeout = '5s'");
      const primary=await q.one<{primary:boolean}>("select not pg_is_in_recovery() as primary");
      if(primary?.primary!==true)throw Error("comparison unavailable");
      const row=await q.one<{value:unknown}>(sql[kind],[JSON.stringify(scope),digest,...tail]);
      return row?.value??null;
    });
    if(await access.allowed(scope,digest)!==true)throw Error("comparison unavailable");
    return result;
  }
  return {
    authority:{async current(s,d){
      const v=await read(s,d,"pin",[]);
      if(v===null)return null;
      if(typeof v!=="object"||Array.isArray(v))throw Error("invalid pin");
      return v as LtvComparisonPin;
    }},
    reviews:{async read(s,revision,d,n){
      if(!key(revision)||!limit(n,2001))throw Error("invalid review request");
      const v=await read(s,d,"reviews",[revision,n]);
      if(!Array.isArray(v)||v.length>=n||Buffer.byteLength(JSON.stringify(v),"utf8")>2097152)
        throw Error("invalid review response");
      return v as LtvObservedInvoiceReview[];
    }},
    inventory:{async read(s,revision,l){
      if(!key(revision)||!limit(l.members,5001)||!limit(l.revenue,20001)||!limit(l.costs,20001)||
        l.revenue+l.costs>20002)throw Error("invalid inventory request");
      const v=await read(s,digest,"inventory",[revision,l.members,l.revenue,l.costs]);
      if(!v||typeof v!=="object"||Array.isArray(v))throw Error("invalid inventory response");
      const i=v as LtvInventory;
      if(i.revision!==revision||!Array.isArray(i.members)||!Array.isArray(i.revenue)||!Array.isArray(i.costs)||
        i.members.length>=l.members||i.revenue.length>=l.revenue||i.costs.length>=l.costs||
        Buffer.byteLength(JSON.stringify(i),"utf8")>6291456)throw Error("invalid inventory response");
      return i;
    }}
  };
}
export async function collectLtvObservationComparisonPg(db:Db,observation:LtvPaymentObservation,
  expectedDigest:string,access:LtvComparisonInternalAccess,now:()=>number=Date.now):Promise<LtvComparisonCollection>{
  try{
    const p=createLtvComparisonPg(db,observation.scope,expectedDigest,access);
    return await collectLtvObservationComparison(observation,expectedDigest,p.authority,p.reviews,p.inventory,now);
  }catch{return {status:"unavailable",reason:"source_unavailable"};}
}
