import {ltvCapabilityValid,type ObservedLtvCapability} from "./observedLtvView.ts";

export const LTV_DISCOVERY_PATH="/api/admin/analytics/observed-ltv/capability";
const MAX_LEASE_MS=60_000;
const REQUEST_MS=12_000;
export interface LtvDiscoveryFence {
  requestGeneration:number; currentGeneration:number;
  requestToken:string|null; currentToken:string|null;
  requestParentEpoch:string; currentParentEpoch:string;
  foreground:boolean; online:boolean;
  startedMs:number; nowMs:number; monotonicStart:number; monotonicNow:number;
}
export interface LtvCapabilityLease {
  capability:ObservedLtvCapability;
  receivedMs:number;
  monotonicReceived:number;
  durationMs:number;
}
const digest=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{64}$/.test(v);
function object(v:unknown):Record<string,unknown>{
  if(!v||typeof v!=="object"||Array.isArray(v))throw new Error("invalid capability");
  return v as Record<string,unknown>;
}
function exact(v:Record<string,unknown>,keys:readonly string[]){
  if(Object.keys(v).length!==keys.length||keys.some(k=>!Object.prototype.hasOwnProperty.call(v,k)))
    throw new Error("unexpected capability fields");
}
export function ltvDiscoveryApplicable(f:LtvDiscoveryFence):boolean{
  return f.requestGeneration===f.currentGeneration&&!!f.requestToken&&f.requestToken===f.currentToken&&
    !!f.requestParentEpoch&&f.requestParentEpoch===f.currentParentEpoch&&f.foreground&&f.online&&
    Number.isSafeInteger(f.startedMs)&&Number.isSafeInteger(f.nowMs)&&f.nowMs>=f.startedMs&&
    f.nowMs-f.startedMs<REQUEST_MS&&Number.isFinite(f.monotonicStart)&&Number.isFinite(f.monotonicNow)&&
    f.monotonicNow>=f.monotonicStart&&f.monotonicNow-f.monotonicStart<REQUEST_MS;
}
/** Metadata is not a bearer grant. Bind it only to the token of the request
 * that actually received it. No server token or arbitrary fields accepted.
 */
export function decodeLtvCapability(value:unknown,fence:LtvDiscoveryFence):LtvCapabilityLease|null{
  if(!ltvDiscoveryApplicable(fence)||!fence.requestToken)throw new Error("obsolete capability response");
  const v=object(value);
  if(v.status==="unavailable"){exact(v,["status"]);return null;}
  exact(v,["status","scopeKey","generation","releaseId","cohortStart","cohortEnd","observedThrough","validUntilMs"]);
  if(v.status!=="available"||!digest(v.scopeKey)||!digest(v.generation)||
    typeof v.releaseId!=="string"||typeof v.cohortStart!=="string"||
    typeof v.cohortEnd!=="string"||typeof v.observedThrough!=="string"||
    typeof v.validUntilMs!=="number"||!Number.isSafeInteger(v.validUntilMs))
    throw new Error("invalid capability metadata");
  // Never extend a server expiry. Conservative request-start bound also
  // prevents a clock-ahead server from extending the local presentation lease.
  const validUntilMs=Math.min(v.validUntilMs,fence.startedMs+MAX_LEASE_MS);
  const capability:ObservedLtvCapability={scopeKey:v.scopeKey,generation:v.generation,
    releaseId:v.releaseId,cohortStart:v.cohortStart,cohortEnd:v.cohortEnd,
    observedThrough:v.observedThrough,sessionToken:fence.requestToken,validUntilMs};
  if(!ltvCapabilityValid(capability,fence.currentToken,fence.nowMs))
    throw new Error("expired or invalid capability");
  const elapsed=Math.max(fence.nowMs-fence.startedMs,fence.monotonicNow-fence.monotonicStart);
  const durationMs=Math.min(validUntilMs-fence.nowMs,MAX_LEASE_MS-elapsed);
  if(durationMs<=0)throw new Error("expired capability lease");
  capability.validUntilMs=fence.nowMs+durationMs;
  // Copy only the known metadata; no DTO references retained.
  return {capability,receivedMs:fence.nowMs,monotonicReceived:fence.monotonicNow,durationMs};
}
export function ltvLeaseApplicable(lease:LtvCapabilityLease|null,token:string|null,nowMs:number,
  monotonicNow:number,foreground:boolean,online:boolean):boolean{
  return !!lease&&foreground&&online&&ltvCapabilityValid(lease.capability,token,nowMs)&&
    Number.isFinite(monotonicNow)&&Number.isFinite(lease.monotonicReceived)&&
    nowMs>=lease.receivedMs&&monotonicNow>=lease.monotonicReceived&&
    monotonicNow-lease.monotonicReceived<lease.durationMs;
}
