// P9-11: evidence about the existing waiting_part status, not a second status machine.
export const waitReasons = ['supplier','delivery','stock','compatibility','customer_decision','other','unknown'] as const;
export type WaitReason = typeof waitReasons[number];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isWaitId = (v:unknown): v is string => typeof v === 'string' && uuid.test(v);
export type WaitDetails = {intervalId:string; requestId:string; expectedRevision:number; reason:WaitReason; forecastAt:string|null};
export function parseWaitDetails(input:unknown):WaitDetails {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('invalid details');
  const v=input as Record<string,unknown>;
  const keys=['intervalId','requestId','expectedRevision','reason','forecastAt'];
  if(Object.keys(v).length!==keys.length || keys.some(k=>!Object.hasOwn(v,k)) ||
     !isWaitId(v.intervalId)||!isWaitId(v.requestId)||typeof v.expectedRevision!=='number'||
     !Number.isSafeInteger(v.expectedRevision)||v.expectedRevision<0||v.expectedRevision>=2147483647||
     !waitReasons.includes(v.reason as WaitReason)) throw new Error('invalid details');
  const f=v.forecastAt;
  if(f!==null&&(typeof f!=='string'||!Number.isFinite(Date.parse(f))||new Date(f).toISOString()!==f))
    throw new Error('invalid forecast');
  return {intervalId:v.intervalId,requestId:v.requestId,expectedRevision:v.expectedRevision,reason:v.reason as WaitReason,forecastAt:f};
}
export function waitDuration(start:Date,end:Date|null,observedAt:Date):number {
  const a=start.getTime(), b=(end??observedAt).getTime(), now=observedAt.getTime();
  if(![a,b,now].every(Number.isFinite)||b<a||b>now)throw new Error('invalid interval');
  return b-a;
}
export function currentWaitState(status:string,openCount:number):'recorded'|'unknown'|'not_waiting' {
  if(!Number.isInteger(openCount)||openCount<0||openCount>1||
      (status!=='waiting_part'&&openCount!==0))throw new Error('inconsistent interval');
  return status==='waiting_part'?(openCount===1?'recorded':'unknown'):'not_waiting';
}
