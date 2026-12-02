// Dedicated capability response. Server bindings are not bearer tokens;
// keep them in memory only, independent of the local never-reused generation.
export type IncidentBatchCapability={actorId:string;runBinding:string|null;receiptBinding:string|null};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const hex=/^[a-f0-9]{64}$/;
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(v,k));
const binding=(v:unknown):v is string|null=>v===null||(typeof v==='string'&&hex.test(v));
export function decodeIncidentBatchCapability(v:unknown,actorId:string):IncidentBatchCapability|null{
  if(!uuid.test(actorId)||!obj(v)||v.status!=='available'||
    !exact(v,['status','actorId','runBinding','receiptBinding'])||v.actorId!==actorId||
    !binding(v.runBinding)||!binding(v.receiptBinding)||(!v.runBinding&&!v.receiptBinding))return null;
  return {actorId,runBinding:v.runBinding,receiptBinding:v.receiptBinding};
}
