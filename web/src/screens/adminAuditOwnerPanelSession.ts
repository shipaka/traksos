import {adminAuditSignalView,type AuditCardScope} from './adminAuditSignalView.ts';
import type {AuditLifecycleSnapshot} from './adminAuditSignalLifecycle.ts';

export type OwnerPanelSession={generation:string;bearer:string};
const marker=(s:unknown):s is string=>typeof s==='string'&&s.length>0&&s.length<=160&&s.trim()===s&&!/[\u0000-\u001f\u007f]/.test(s);
export function captureOwnerPanelSession(enabled:boolean,generation:string|null,bearer:string|null):OwnerPanelSession|null{
  return enabled===true&&marker(generation)&&typeof bearer==='string'&&bearer.length>0?{generation,bearer}:null;
}
export function liveOwnerPanelSession(captured:OwnerPanelSession|null,enabled:boolean,generation:string|null,bearer:string|null):string|null{
  return captured&&enabled===true&&captured.generation===generation&&captured.bearer===bearer?captured.generation:null;
}
export function ownerPanelCanDisplay(s:AuditLifecycleSnapshot,session:string|null,now:number,foreground:boolean,connected:boolean):boolean{
  const c:AuditCardScope|null=s.current;
  return !!session&&!!c&&c.sessionGeneration===session&&typeof s.deadlineMs==='number'&&Number.isSafeInteger(s.deadlineMs)&&
    now<s.deadlineMs&&adminAuditSignalView(c,s.envelope,now,foreground,connected).status==='available';
}
