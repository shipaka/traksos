import { type ConnectivityNote, confirmsNote, canTransmit } from './roadConnectivityNote.ts';
export type RoadCapability={enabled:boolean;maxAgeMs:number};
export function decodeRoadCapability(raw:unknown):RoadCapability|null {
  if(!raw||typeof raw!=='object')return null;
  const v=raw as Record<string,unknown>;
  return typeof v.enabled==='boolean'&&typeof v.maxAgeMs==='number'&&
    Number.isSafeInteger(v.maxAgeMs)&&v.maxAgeMs>0 ? {enabled:v.enabled,maxAgeMs:v.maxAgeMs}:null;
}
/** Receipt first, then at most one exact write. Never replay a different ID.
 * A missing receipt is not itself proof of delivery or of permanent absence. */
export async function syncRoadNote(note:ConnectivityNote,cap:RoadCapability,
  lookup:()=>Promise<unknown>,write:()=>Promise<unknown>,stillCurrent:()=>boolean,
  now:()=>number=Date.now):Promise<unknown>{
  if(!stillCurrent())throw new Error('Session changed');
  const prior=await lookup();
  if(!stillCurrent())throw new Error('Session changed');
  if(confirmsNote(prior,note))return prior;
  if(!prior||typeof prior!=='object'||(prior as Record<string,unknown>).status!=='not_recorded')
    throw new Error('Unconfirmed receipt');
  if(!cap.enabled||!canTransmit(note,now(),cap.maxAgeMs))throw new Error('New note not allowed');
  const ack=await write();
  if(!stillCurrent()||!confirmsNote(ack,note))throw new Error('Unconfirmed receipt');
  return ack;
}

export type RoadSendMode='receipt_only'|'receipt_then_write';
export type RoadReceiptOutcome=Readonly<
  {kind:'recorded';receipt:unknown}|
  {kind:'not_confirmed';reason:'receipt_only'|'policy'|'expired_or_future'}>;
export function explicitMissing(raw:unknown):boolean{
  return !!raw&&typeof raw==='object'&&!Array.isArray(raw)&&
    Object.keys(raw).length===1&&(raw as Record<string,unknown>).status==='not_recorded';
}
/** A stale observation may still have a committed receipt. Never interpret
 * not_recorded as permanent absence: a prior write may still be in flight.
 * Before any new POST obtain current policy, then recheck scope and age.
 */
export async function resolveRoadReceipt(note:ConnectivityNote,mode:RoadSendMode,
  lookup:()=>Promise<unknown>,readCapability:()=>Promise<unknown>,write:()=>Promise<unknown>,
  stillCurrent:()=>boolean,now:()=>number=Date.now):Promise<RoadReceiptOutcome>{
  if(mode!=='receipt_only'&&mode!=='receipt_then_write')throw Error('Invalid receipt mode');
  if(!stillCurrent())throw Error('Session changed');
  const prior=await lookup();
  if(!stillCurrent())throw Error('Session changed');
  if(confirmsNote(prior,note))return {kind:'recorded',receipt:prior};
  if(!explicitMissing(prior))throw Error('Unconfirmed receipt');
  if(mode==='receipt_only')return {kind:'not_confirmed',reason:'receipt_only'};
  const cap=decodeRoadCapability(await readCapability());
  if(!stillCurrent())throw Error('Session changed');
  if(!cap?.enabled)return {kind:'not_confirmed',reason:'policy'};
  if(!canTransmit(note,now(),cap.maxAgeMs))return {kind:'not_confirmed',reason:'expired_or_future'};
  const ack=await write();
  if(!stillCurrent()||!confirmsNote(ack,note))throw Error('Unconfirmed receipt');
  return {kind:'recorded',receipt:ack};
}
