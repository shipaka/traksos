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
