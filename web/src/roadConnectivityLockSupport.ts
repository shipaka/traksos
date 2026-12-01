import {type NoteScope,type ConnectivityNote,parseNote,confirmsNote} from './roadConnectivityNote.ts';
import {type LocalFence,localCurrent,requireLocalCurrent} from './roadConnectivityLocalFence.ts';
import {withRoadCommandLock,type RoadLockProvider,browserRoadLockProvider} from './roadConnectivityCommandLock.ts';
import {samePending} from './roadConnectivityRefresh.ts';
import type {RoadReceiptOutcome} from './roadConnectivitySync.ts';
export type RoadLockSupport='checking'|'available'|'readonly';
/** A successful no-op lock, or a busy lock, means the provider responded.
 * This is a compatibility hint only; each actual command still needs a lock. */
export async function probeRoadLock(scope:NoteScope,fence:LocalFence,
  provider:RoadLockProvider|undefined=browserRoadLockProvider()):Promise<Exclude<RoadLockSupport,'checking'>|null>{
  if(!localCurrent(fence))return null;
  if(!provider)return 'readonly';
  const outcome=await withRoadCommandLock(scope,fence,async()=>{},provider);
  if(!localCurrent(fence)||outcome==='cancelled')return null;
  return outcome==='completed'||outcome==='busy'?'available':'readonly';
}
export type ReadOnlyRoadReceipt='recorded'|'unconfirmed'|'changed';
/** No lock-dependent mutations. The trusted lookup is bound to the exact
 * receipt-only transport, not a generic retry command. Re-read after lookup
 * so the result cannot be attributed to a replacement local note. */
export async function inspectReadOnlyRoadReceipt(scope:NoteScope,displayed:ConnectivityNote,
  fence:LocalFence,read:()=>Promise<ConnectivityNote|null>,
  lookup:(note:ConnectivityNote)=>Promise<RoadReceiptOutcome>):Promise<ReadOnlyRoadReceipt>{
  const fixed=parseNote(displayed,scope);
  if(!fixed)throw Error('Invalid local note');
  requireLocalCurrent(fence);
  const actual=await read();
  requireLocalCurrent(fence);
  if(!samePending(fixed,actual))return 'changed';
  const outcome=await lookup(fixed);
  requireLocalCurrent(fence);
  const remaining=await read();
  requireLocalCurrent(fence);
  if(!samePending(fixed,remaining))return 'changed';
  if(outcome.kind==='recorded'&&confirmsNote(outcome.receipt,fixed))return 'recorded';
  if(outcome.kind==='not_confirmed'&&outcome.reason==='receipt_only')return 'unconfirmed';
  throw Error('Unconfirmed receipt');
}
