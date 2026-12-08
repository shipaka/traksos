// #336: observation must never change the result or error of an existing call.
// No arguments, responses, errors or identities are passed to the metric sink.
import type { ProviderOperation, ProviderOutcome, TechnicalProviderMetrics } from './technicalProviderMetrics.ts';
export type ProviderObserver=Pick<TechnicalProviderMetrics,'begin'>;
export function beginProviderObservation(observer:ProviderObserver|undefined,
  operation:ProviderOperation):(outcome:ProviderOutcome)=>void {
  let finish:((outcome:ProviderOutcome)=>void)|undefined;
  try { finish=observer?.begin(operation); } catch { /* monitoring is optional */ }
  let settled=false;
  return outcome=>{
    if(settled)return;settled=true;
    try { finish?.(outcome); } catch { /* never affect the business operation */ }
  };
}
// No automatic retry, cancellation or timeout is introduced by this helper.
export async function observeProviderCall<T>(observer:ProviderObserver|undefined,
  operation:ProviderOperation,call:()=>Promise<T>,
  classifyFailure:(error:unknown)=>ProviderOutcome=classifyUnknownFailure):Promise<T>{
  const finish=beginProviderObservation(observer,operation);
  try{
    const value=await call();
    finish('completed');
    return value;
  }catch(error){
    let outcome:ProviderOutcome='ambiguous';
    try{
      const classified=classifyFailure(error);
      // A thrown call cannot be a confirmed success or a skipped delivery.
      // Keep contradictory/invalid classifications ambiguous, not healthy.
      if(classified==='rejected'||classified==='timeout'||classified==='ambiguous')
        outcome=classified;
    }catch{/* unknown remains ambiguous */}
    finish(outcome);
    throw error;
  }
}
// Explicit timeout only. AbortError can have other causes and remains ambiguous.
export function classifyUnknownFailure(error:unknown):ProviderOutcome{
  return error instanceof Error&&error.name==='TimeoutError'?'timeout':'ambiguous';
}
