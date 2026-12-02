import type {Db} from "../db/index.ts";

export type LtvComparisonReceiptIntent=Readonly<{
  scopeId:string; expectedGeneration:string; reviewRef:string; bundleId:string|null;
}>;
export type LtvComparisonReceipt={status:"recorded";generation:string}|{status:"not_confirmed"};
export interface LtvComparisonReceiptAccess {
  /** Independent live historical authority for this exact intent. */
  allowed(intent:LtvComparisonReceiptIntent):Promise<boolean>;
}
const key=(x:unknown):x is string=>typeof x==="string"&&/^[A-Za-z0-9_.:-]{1,128}$/.test(x);
const max=9223372036854775807n;
const canonical=(x:unknown):x is string=>typeof x==="string"&&x.length<=19&&/^(0|[1-9][0-9]*)$/.test(x);
function parse(input:LtvComparisonReceiptIntent):LtvComparisonReceiptIntent|null{
  if(!input||typeof input!=="object"||Array.isArray(input))return null;
  const {scopeId,expectedGeneration,reviewRef,bundleId}=input;
  if(!key(scopeId)||!key(reviewRef)||!canonical(expectedGeneration)||
    BigInt(expectedGeneration)>=max||(bundleId!==null&&!key(bundleId)))return null;
  return Object.freeze({scopeId,expectedGeneration,reviewRef,bundleId});
}
const unknownReceipt=():LtvComparisonReceipt=>({status:"not_confirmed"});
/** Read-only reconciliation; never retries a write or asserts current visibility. */
export async function readLtvComparisonReceipt(db:Db,input:LtvComparisonReceiptIntent,
  access:LtvComparisonReceiptAccess):Promise<LtvComparisonReceipt>{
  try{
    const intent=parse(input);
    if(db.driver!=="pg"||!intent||await access.allowed(intent)!==true)return unknownReceipt();
    const generation=await db.tx(async q=>{
      await q.query("set transaction read only");
      await q.query("set local statement_timeout = '5s'");
      const primary=await q.one<{primary:boolean}>("select not pg_is_in_recovery() as primary");
      if(primary?.primary!==true)return null;
      const row=await q.one<{generation:unknown}>(
        "select ltv_security.read_ltv_comparison_receipt($1,$2::bigint,$3,$4) as generation",
        [intent.scopeId,intent.expectedGeneration,intent.bundleId,intent.reviewRef]);
      return row?.generation??null;
    });
    if(await access.allowed(intent)!==true||!canonical(generation)||
       BigInt(generation)!==BigInt(intent.expectedGeneration)+1n)return unknownReceipt();
    return {status:"recorded",generation};
  }catch{return unknownReceipt();}
}
