import {sameStoTimeContext,type StoTimeCommandContext,type StoTimeCommandCoordinator} from './stoEmployeeTimeCommand.ts';
import {type StoTimeRecovery,type StoRecoverySessionFence,type StoRecoveryDiscoveryGrant} from './stoEmployeeTimeRecovery.ts';

export type StoRecoveryDiscoveryResult={kind:'empty'}|{kind:'blocked'}|
  {kind:'same-booking'|'other-booking';context:Readonly<StoTimeCommandContext>};
type Input={
  recovery:StoTimeRecovery;session:StoRecoverySessionFence;
  authorize:StoRecoveryDiscoveryGrant;
  coordinator:StoTimeCommandCoordinator;
  displayed:StoTimeCommandContext|null;
  isCurrent:()=>boolean;
};
/** Explicit parent action, not an automatic navigation or permission grant.
 * Scope hint is only available to the current session controller. Changes
 * to coordinator, view, bearer or session must invalidate its live predicate. */
export async function discoverStoPendingBooking(input:Input):Promise<StoRecoveryDiscoveryResult>{
  try{
    const pending=input.coordinator.snapshot();
    if(pending?.phase==='sending'||input.isCurrent()!==true)return {kind:'blocked'};
    const fixed={...input.session},displayed=input.displayed?Object.freeze({...input.displayed}):null;
    const current=()=>input.isCurrent()===true&&fixed.isCurrent()===true&&input.coordinator.snapshot()===pending;
    const context=await input.recovery.discover({...fixed,isCurrent:current},input.authorize);
    if(!current())return {kind:'blocked'};
    if(!context)return pending?{kind:'blocked'}:{kind:'empty'};
    // If a memory command belongs elsewhere, do not erase or reassign it.
    // The parent may route to the durable booking only for explicit review.
    if(pending&&!sameStoTimeContext(pending.context,context))return {kind:'blocked'};
    return {kind:displayed&&sameStoTimeContext(displayed,context)?'same-booking':'other-booking',context};
  }catch{return {kind:'blocked'};}
}
