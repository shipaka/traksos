import {sameStoTimeContext,type StoTimeCommandContext,type StoTimeCommandCoordinator,
  type StoTimeCommand,type StoTimeSnapshot} from './stoEmployeeTimeCommand.ts';
import {type StoCorrectionCommand} from './stoEmployeeTimeCorrection.ts';
import {type StoTimeRecovery,type StoRecoveryFence,type StoRecoveryEnvelope} from './stoEmployeeTimeRecovery.ts';

type Command=Readonly<StoTimeCommand|StoCorrectionCommand>;
type Attempt={command:Command;attempt:number};
export type StoDurableCapability={recovery:StoTimeRecovery;fence:(context:StoTimeCommandContext)=>StoRecoveryFence};
type Current=()=>boolean;
type Send=(command:Command)=>Promise<unknown>;
const dispatched=new WeakMap<StoTimeCommandCoordinator,number>();
type ReceiptLookup=(lookup:StoRecoveryEnvelope['lookup'])=>Promise<unknown>;
function current(check:Current){try{return check()===true;}catch{return false;}}
function exactFence(cap:StoDurableCapability,context:StoTimeCommandContext,check:Current){
  const f=cap.fence(context);
  if(!sameStoTimeContext(f.context,context)||!current(check)||!current(f.isCurrent))
    throw Error('recovery context unavailable');
  return {...f,isCurrent:()=>current(check)&&current(f.isCurrent)};
}
/** Only initial dispatch. Persist before network, never use a storage failure
 * as permission to send. A failed reserve can have committed; keep pending. */
export async function dispatchStoDurableAttempt(coordinator:StoTimeCommandCoordinator,context:StoTimeCommandContext,
  attempt:Attempt,cap:StoDurableCapability,check:Current,freshBeforeSend:Current,send:Send){
  const active=()=>{
    const p=coordinator.snapshot();
    return !!p&&p.phase==='sending'&&p.attempt===attempt.attempt&&p.command===attempt.command&&
      sameStoTimeContext(p.context,context)&&current(check);
  };
  if((dispatched.get(coordinator)??0)>=attempt.attempt)return false;
  if(!active())return false;
  dispatched.set(coordinator,attempt.attempt);
  try{
    if(!active()||!current(freshBeforeSend))throw Error('command no longer current');
    const f=exactFence(cap,context,active);
    await cap.recovery.reserve(attempt.command,f);
    if(!active()||!current(f.isCurrent)||!current(freshBeforeSend))
      throw Error('command no longer current');
    // Call transport synchronously after last live and freshness checks.
    const response=await send(attempt.command);
    if(!active()||!current(f.isCurrent))throw Error('command context changed');
    return coordinator.settle(attempt.attempt,response);
  }catch{coordinator.uncertain(attempt.attempt);return false;}
}
export type StoDurableRecoveryResult='empty'|'unconfirmed'|'confirmed'|'blocked';
/** Receipt-only recovery, explicit user action. The summary MUST be fetched
 * after receipt; its transport is an independently authorized T8 read. */
export async function reconcileStoDurable(coordinator:StoTimeCommandCoordinator,context:StoTimeCommandContext,
  cap:StoDurableCapability,check:Current,lookup:ReceiptLookup,readSummary:()=>Promise<StoTimeSnapshot>,
  now:()=>number):Promise<StoDurableRecoveryResult>{
  try{
    const pending=coordinator.snapshot();
    if(pending&&(pending.phase==='sending'||!sameStoTimeContext(pending.context,context)))return 'blocked';
    const unchanged=()=>current(check)&&coordinator.snapshot()===pending;
    const fence=exactFence(cap,context,unchanged);
    const result=await cap.recovery.inspect(fence,lookup,now);
    if(!current(fence.isCurrent))return 'blocked';
    if(!result)return pending?'blocked':'empty';
    if(pending&&result.receipt.requestId!==pending.command.requestId)return 'blocked';
    if(result.receipt.state!=='confirmed')return 'unconfirmed';
    if(pending&&(result.receipt.revision!==pending.command.expectedRevision+1||
      (pending.ack&&(pending.ack.revision!==result.receipt.revision||pending.ack.recordedAtMs!==result.receipt.recordedAtMs))))return 'blocked';
    const summary=await readSummary();
    if(!current(fence.isCurrent))return 'blocked';
    if(!await result.reconcile(summary,now()))return 'blocked';
    if(!current(fence.isCurrent))return 'blocked';
    if(pending&&!coordinator.reconcileRecovered(context,result.receipt,summary,now()))return 'blocked';
    return 'confirmed';
  }catch{return 'blocked';}
}
