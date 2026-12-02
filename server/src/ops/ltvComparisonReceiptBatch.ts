import type {Db} from "../db/index.ts";
import {readLtvComparisonReceipt,type LtvComparisonReceiptIntent,
  type LtvComparisonReceipt,type LtvComparisonReceiptAccess} from "../services/ltvComparisonReceipt.ts";
import type {LtvComparisonReceiptAdmission} from "../services/ltvComparisonReceiptAdmission.ts";

export interface LtvComparisonBatchAccess extends LtvComparisonReceiptAccess {
  /** Live independent operator permission for the entire exact prepared batch. */
  allowedBatch(intents:readonly LtvComparisonReceiptIntent[]):Promise<boolean>;
}
export type LtvComparisonBatchResult=
  | {status:"observed";receipts:readonly LtvComparisonReceipt[]}
  | {status:"unavailable"};
const unavailable=():LtvComparisonBatchResult=>({status:"unavailable"});
const key=(x:unknown):x is string=>typeof x==="string"&&/^[A-Za-z0-9_.:-]{1,128}$/.test(x);
function prepare(input:readonly LtvComparisonReceiptIntent[],limit:number):readonly LtvComparisonReceiptIntent[]|null{
  if(!Number.isSafeInteger(limit)||limit<1||limit>25||!Array.isArray(input)||
    input.length<1||input.length>limit)return null;
  const refs=new Set<string>(),generations=new Set<string>(),bundles=new Set<string>();
  const result:LtvComparisonReceiptIntent[]=[];
  for(const entry of input){
    if(!entry||typeof entry!=="object"||Array.isArray(entry))return null;
    const {scopeId,reviewRef,expectedGeneration,bundleId}=entry;
    if(!key(scopeId)||!key(reviewRef)||typeof expectedGeneration!=="string"||
      expectedGeneration.length>19||!/^(0|[1-9][0-9]*)$/.test(expectedGeneration)||
      BigInt(expectedGeneration)>=9223372036854775807n||
      (bundleId!==null&&!key(bundleId)))return null;
    if(result.length&&scopeId!==result[0].scopeId)return null;
    // One immutable event per reference, generation and selected bundle.
    // Conflicting or duplicate intents require operator review, not dedup by guessing.
    if(refs.has(reviewRef)||generations.has(expectedGeneration)||
      (bundleId!==null&&bundles.has(bundleId)))return null;
    refs.add(reviewRef);generations.add(expectedGeneration);
    if(bundleId!==null)bundles.add(bundleId);
    result.push(Object.freeze({scopeId,reviewRef,expectedGeneration,bundleId}));
  }
  return Object.freeze(result);
}
/** Internal operator tool, no browser/HTTP entrypoint. A batch is an ordered
 * collection of historical observations, never a transactional snapshot of
 * current publication or a retry command. The limit requires explicit policy. */
export async function reconcileLtvComparisonReceipts(db:Db,input:readonly LtvComparisonReceiptIntent[],
  access:LtvComparisonBatchAccess,limit:number,admission:LtvComparisonReceiptAdmission):Promise<LtvComparisonBatchResult>{
  try{
    const intents=prepare(input,limit);
    if(db.driver!=="pg"||!intents)return unavailable();
    const fence=async()=>{
      if(await access.allowedBatch(intents)!==true)return false;
      for(const intent of intents)if(await access.allowed(intent)!==true)return false;
      return await access.allowedBatch(intents)===true;
    };
    if(!await fence())return unavailable();
    if(!admission||await admission.reserve(intents)!==true)return unavailable();
    if(!await fence())return unavailable();
    const receipts:LtvComparisonReceipt[]=[];
    for(const intent of intents){
      if(await access.allowedBatch(intents)!==true)return unavailable();
      receipts.push(Object.freeze(await readLtvComparisonReceipt(db,intent,access)));
    }
    if(!await fence())return unavailable();
    return {status:"observed",receipts:Object.freeze(receipts)};
  }catch{return unavailable();}
}
