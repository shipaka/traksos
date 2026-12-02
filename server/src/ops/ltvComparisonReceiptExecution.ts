import {performance} from "node:perf_hooks";
import type {Db} from "../db/index.ts";
import type {LtvComparisonReceiptIntent} from "../services/ltvComparisonReceipt.ts";
import {createLtvReceiptClusterGuard} from "../services/ltvComparisonReceiptClusterGuard.ts";
import {createLtvComparisonReceiptAdmission} from "../services/ltvComparisonReceiptAdmission.ts";
import {reconcileLtvComparisonReceipts,type LtvComparisonBatchResult} from "./ltvComparisonReceiptBatch.ts";

export type LtvReceiptExecutionIdentity=Readonly<{
  scopeId:string; actorDigest:string;
  /** Trusted session-specific, irreversible authority revision, never caller supplied. */
  authorityEpoch:string;
}>;
export interface LtvReceiptExecutionAuthority {
  /** Each call independently confirms the exact identity, epoch and permissions.
   * Providers should honor abort; an old epoch must never become valid again. */
  allowedBatch(identity:LtvReceiptExecutionIdentity,intents:readonly LtvComparisonReceiptIntent[],signal:AbortSignal):Promise<boolean>;
  allowed(identity:LtvReceiptExecutionIdentity,intent:LtvComparisonReceiptIntent,signal:AbortSignal):Promise<boolean>;
}
export type LtvReceiptExecutionPolicy=Readonly<{batchLimit:number;maxInFlight:number;deadlineMs:number}>;
const key=(x:unknown):x is string=>typeof x==="string"&&/^[A-Za-z0-9_.:-]{1,128}$/.test(x);
const digest=(x:unknown):x is string=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x);
const bounded=(x:number,min:number,max:number)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const unavailable=():LtvComparisonBatchResult=>({status:"unavailable"});

/** Create exactly one runner for all trusted operator requests in a process.
 * No HTTP mount. Shared-primary transaction locks supplement local admission;
 * the durable PG budget remains mandatory. */
export function createLtvReceiptExecution(readerDb:Db,budgetDb:Db,authority:LtvReceiptExecutionAuthority,
  policy:LtvReceiptExecutionPolicy,guardDb:Db){
  const {batchLimit,maxInFlight,deadlineMs}=policy;
  if(!bounded(batchLimit,1,25)||!bounded(maxInFlight,1,16)||!bounded(deadlineMs,10,120000))
    throw Error("invalid receipt execution policy");
  const actors=new Set<string>();
  const cluster=createLtvReceiptClusterGuard(guardDb);
  return {async run(identity:LtvReceiptExecutionIdentity,input:readonly LtvComparisonReceiptIntent[]):Promise<LtvComparisonBatchResult>{
    try{
      const {scopeId,actorDigest,authorityEpoch}=identity;
      if(readerDb.driver!=="pg"||budgetDb.driver!=="pg"||guardDb.driver!=="pg"||
        readerDb===budgetDb||guardDb===readerDb||guardDb===budgetDb||
        !key(scopeId)||!digest(actorDigest)||!key(authorityEpoch)||
        !Array.isArray(input)||input.length<1||input.length>batchLimit||
        actors.has(actorDigest)||actors.size>=maxInFlight)return unavailable();
      const pinned=Object.freeze({scopeId,actorDigest,authorityEpoch});
      const intents=Object.freeze(input.map(i=>Object.freeze({
        scopeId:i.scopeId,expectedGeneration:i.expectedGeneration,reviewRef:i.reviewRef,bundleId:i.bundleId
      })));
      if(intents.some(i=>i.scopeId!==scopeId))return unavailable();
      const admission=createLtvComparisonReceiptAdmission(budgetDb,pinned);
      const controller=new AbortController();
      const deadline=performance.now()+deadlineMs;
      const live=()=>!controller.signal.aborted&&performance.now()<deadline;
      actors.add(actorDigest);
      let timer:ReturnType<typeof setTimeout>|undefined;
      const expired=new Promise<LtvComparisonBatchResult>(resolve=>{
        timer=setTimeout(()=>{controller.abort();resolve(unavailable());},deadlineMs);
      });
      const work=Promise.resolve().then(async()=>{
        const result=await cluster.run(actorDigest,live,async held=>{
          const fence=async()=>live()&&await held()&&live();
          return reconcileLtvComparisonReceipts(readerDb,intents,{
            allowedBatch:async items=>await fence()&&await authority.allowedBatch(pinned,items,controller.signal)===true&&await fence(),
            allowed:async item=>await fence()&&await authority.allowed(pinned,item,controller.signal)===true&&await fence()
          },batchLimit,{
            reserve:async items=>await fence()&&await admission.reserve(items)===true&&await fence()
          });
        });
        return live()&&result!==null?result:unavailable();
      }).catch(()=>unavailable()).finally(()=>{
        if(timer!==undefined)clearTimeout(timer);
        // Keep the slot even after caller timeout until the actual operation
        // settles. A driver or provider that never settles requires intervention.
        actors.delete(actorDigest);
      });
      return await Promise.race([work,expired]);
    }catch{return unavailable();}
  }};
}
