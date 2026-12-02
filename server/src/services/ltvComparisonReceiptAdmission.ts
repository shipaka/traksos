import type {Db} from "../db/index.ts";
import type {LtvComparisonReceiptIntent} from "./ltvComparisonReceipt.ts";

export interface LtvComparisonReceiptAdmission {
  reserve(intents:readonly LtvComparisonReceiptIntent[]):Promise<boolean>;
}
export type LtvComparisonReceiptBudgetIdentity=Readonly<{
  scopeId:string;
  /** Stable server-derived pseudonym for the same operator across scopes.
   * Must not be chosen by the caller or rotated per request. */
  actorDigest:string;
}>;
const key=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_.:-]{1,128}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{64}$/.test(v);

/** Dedicated budget connection only. No fallback or automatic refund.
 * This is rate admission, not historical authorization. */
export function createLtvComparisonReceiptAdmission(db:Db,identity:LtvComparisonReceiptBudgetIdentity):
  LtvComparisonReceiptAdmission{
  const {scopeId,actorDigest}=identity;
  if(!key(scopeId)||!digest(actorDigest))throw Error("invalid receipt budget identity");
  return {async reserve(intents){
    try{
      if(db.driver!=="pg"||!Array.isArray(intents)||intents.length<1||intents.length>25||
        !intents.every(i=>i&&i.scopeId===scopeId))return false;
      const cost=intents.length;
      return await db.tx(async q=>{
        await q.query("set local statement_timeout = '5s'");
        await q.query("set local lock_timeout = '2s'");
        const primary=await q.one<{primary:boolean}>("select not pg_is_in_recovery() as primary");
        if(primary?.primary!==true)return false;
        const row=await q.one<{reserved:unknown}>(
          "select ltv_security.reserve_ltv_receipt_budget($1,$2::integer) as reserved",[actorDigest,cost]);
        return row?.reserved===true;
      });
    }catch{return false;}
  }};
}
