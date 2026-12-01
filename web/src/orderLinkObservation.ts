// P12-03: client-local observation queue. No network or storage side effects.
// This is NOT a server DTO: a canonical authenticated adapter must translate it.
export type LinkScope = Readonly<{
  actorId:string; orderId:string; vehicleId:string; authorityEpoch:string;
}>;
export type LinkObservation = Readonly<{
  id:string; scope:LinkScope; reported:'weak'|'absent';
  source:'manual_site_report'; observedAt:number;
}>;
export type LinkQueue = Readonly<{
  observation:LinkObservation; receipt:Readonly<{confirmedAt:number}>|null;
}>;
export type LinkView = 'unknown'|'pending'|'confirmed'|'expired';
const TTL_MS=24*60*60*1000; // Proposed local retry lifetime, not a radio coverage TTL.
const safeId=(v:unknown):v is string=>typeof v==='string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const time=(v:unknown):v is number=>typeof v==='number' && Number.isSafeInteger(v) && v>=0;
const same=(a:LinkScope,b:LinkScope)=>a.actorId===b.actorId && a.orderId===b.orderId &&
  a.vehicleId===b.vehicleId && a.authorityEpoch===b.authorityEpoch;
function validScope(s:LinkScope):boolean {
  return !!s && safeId(s.actorId) && safeId(s.orderId) && safeId(s.vehicleId) && safeId(s.authorityEpoch);
}
function exactScope(s:LinkScope):LinkScope {
  return {actorId:s.actorId,orderId:s.orderId,vehicleId:s.vehicleId,authorityEpoch:s.authorityEpoch};
}
function validObservation(o:LinkObservation):boolean {
  return !!o && safeId(o.id) && validScope(o.scope) && o.source==='manual_site_report' &&
    (o.reported==='weak'||o.reported==='absent') && time(o.observedAt);
}
function sameObservation(a:LinkObservation,b:LinkObservation):boolean {
  return a.id===b.id && same(a.scope,b.scope) && a.reported===b.reported &&
    a.source===b.source && a.observedAt===b.observedAt;
}
function exactObservation(o:LinkObservation):LinkObservation {
  return {id:o.id,scope:exactScope(o.scope),reported:o.reported,source:o.source,observedAt:o.observedAt};
}
// Accept only an explicitly reported site observation, not browser online/offline,
// an HTTP timeout, a connectivity API, or a geolocation prediction.
export function queueLinkObservation(o:LinkObservation,scope:LinkScope,now:number):LinkQueue {
  if(!validObservation(o)||!validScope(scope)||!same(o.scope,scope)||
      !time(now)||o.observedAt>now||now-o.observedAt>=TTL_MS) throw Error('invalid site observation');
  return {observation:exactObservation(o),receipt:null};
}
// Restored state is untrusted. Do not retain unknown fields or foreign scopes.
export function restoreLinkQueue(raw:unknown,scope:LinkScope,now:number):LinkQueue|null {
  if(!raw||typeof raw!=='object'||!validScope(scope)||!time(now))return null;
  const q=raw as LinkQueue;
  if(!validObservation(q.observation)||!same(q.observation.scope,scope)||
      q.observation.observedAt>now)return null;
  if(q.receipt!==null && (!q.receipt||!time(q.receipt.confirmedAt)||
      q.receipt.confirmedAt<q.observation.observedAt||q.receipt.confirmedAt>now))return null;
  return {observation:exactObservation(q.observation),
    receipt:q.receipt===null?null:{confirmedAt:q.receipt.confirmedAt}};
}
export function linkView(raw:unknown,scope:LinkScope,now:number):LinkView {
  const q=restoreLinkQueue(raw,scope,now);
  if(!q)return 'unknown';
  if(now-q.observation.observedAt>=TTL_MS)return 'expired';
  return q.receipt?'confirmed':'pending';
}
// An authenticated adapter may send ONLY this exact pending item. Connectivity
// hints merely control when to attempt; they cannot establish site coverage.
export function pendingLinkObservation(raw:unknown,scope:LinkScope,now:number):LinkObservation|null {
  const q=restoreLinkQueue(raw,scope,now);
  return q&&linkView(q,scope,now)==='pending'?q.observation:null;
}
// Must be called only after the canonical server endpoint confirms durable
// acceptance of the exact item. A transport success/HTTP 200 alone is not proof.
// confirmedAt is the local time of receipt, not a fabricated server timestamp.
export function confirmLinkObservation(raw:unknown,scope:LinkScope,
    confirmed:LinkObservation,now:number):LinkQueue|null {
  const q=restoreLinkQueue(raw,scope,now);
  if(!q||!validObservation(confirmed)||!sameObservation(q.observation,confirmed))return null;
  if(linkView(q,scope,now)==='expired')return null;
  if(q.receipt)return q; // Idempotent duplicate acknowledgment.
  return {observation:q.observation,receipt:{confirmedAt:now}};
}
