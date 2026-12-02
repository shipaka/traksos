import {decodeStoTimeView,isStoTimeViewFresh,validStoTimeScope,type StoTimeScope,type StoTimeView} from './stoEmployeeTimeView.ts';

import {makeStoCorrectionCommand,type StoCorrectionCommand,type StoCorrectionSnapshot,type StoCorrectionDraftRow} from './stoEmployeeTimeCorrection.ts';

export type StoTimeAction='start'|'pause'|'resume'|'finish';
export type StoTimeCommand=StoTimeScope&{action:StoTimeAction;requestId:string;expectedRevision:number};
export type StoTimeCommandContext=StoTimeScope&{actorId:string;sessionEpoch:string;authorityEpoch:string;mode?:'self'|'owner-correction'};
export type StoTimeAck={requestId:string;revision:number;recordedAtMs:number;replayed:boolean};
export type StoTimeSnapshot={value:StoTimeView;receivedAt:number};
type Pending={context:StoTimeCommandContext;command:Readonly<StoTimeCommand|StoCorrectionCommand>;
  phase:'sending'|'uncertain'|'confirmed';attempt:number;ack:StoTimeAck|null};
const v4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const epoch=(v:unknown)=>typeof v==='string'&&v.length>0&&v.length<=128;
const mode=(c:StoTimeCommandContext)=>c.mode??'self';
const validContext=(c:StoTimeCommandContext)=>validStoTimeScope(c)&&
  (mode(c)==='self'?c.actorId===c.employeeId:mode(c)==='owner-correction'&&
    c.actorId!==c.employeeId&&validStoTimeScope({...c,employeeId:c.actorId}))&&
  epoch(c.sessionEpoch)&&epoch(c.authorityEpoch);
const sameScope=(a:StoTimeScope,b:StoTimeScope)=>a.stationId===b.stationId&&a.employeeId===b.employeeId&&a.bookingId===b.bookingId;
export const sameStoTimeContext=(a:StoTimeCommandContext,b:StoTimeCommandContext)=>
  validContext(a)&&validContext(b)&&sameScope(a,b)&&a.actorId===b.actorId&&
  a.sessionEpoch===b.sessionEpoch&&a.authorityEpoch===b.authorityEpoch&&mode(a)===mode(b);
export function stoTimeActions(view:StoTimeView):readonly StoTimeAction[]{
  if(view.revision>=10000)return [];
  switch(view.state){
    case 'not_started':return ['start'];
    case 'working':return ['pause','finish'];
    case 'paused':return ['resume','finish'];
    default:return [];
  }
}
export function makeStoTimeCommand(c:StoTimeCommandContext,s:StoTimeSnapshot,now:number,
  action:StoTimeAction,requestId:string):Readonly<StoTimeCommand>{
  if(!validContext(c)||mode(c)!=='self'||!isStoTimeViewFresh(s.receivedAt,now)||!v4.test(requestId))
    throw Error('STO time command unavailable');
  const view=decodeStoTimeView(s.value,c);
  if(!stoTimeActions(view).includes(action))throw Error('STO time action unavailable');
  return Object.freeze({stationId:c.stationId,employeeId:c.employeeId,bookingId:c.bookingId,
    action,requestId,expectedRevision:view.revision});
}
export function decodeStoTimeAck(raw:unknown,cmd:StoTimeCommand|StoCorrectionCommand):StoTimeAck{
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||
      Object.keys(raw).sort().join(',')!=='recordedAtMs,replayed,requestId,revision')
    throw Error('invalid STO time acknowledgement');
  const a=raw as StoTimeAck;
  if(a.requestId!==cmd.requestId||a.revision!==cmd.expectedRevision+1||
      !Number.isSafeInteger(a.recordedAtMs)||a.recordedAtMs<0||a.recordedAtMs>8640000000000000||
      typeof a.replayed!=='boolean')throw Error('invalid STO time acknowledgement');
  return {...a};
}
/** A single parent-owned instance per authenticated session; survives card remounts.
 * No disk, token or automatic retry. Parent must isolate instances by irreversible
 * session epoch and not silently replace an unresolved instance within the session. */
export class StoTimeCommandCoordinator {
  private pending:Readonly<Pending>|null=null;
  private sequence=0;
  private listeners=new Set<()=>void>();
  snapshot=()=>this.pending;
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};};
  private set(p:Pending|null){
    this.pending=p?Object.freeze(p):null;
    for(const fn of this.listeners)fn();
  }
  begin(context:StoTimeCommandContext,s:StoTimeSnapshot,now:number,action:StoTimeAction,requestId:string){
    if(this.pending)throw Error('unresolved STO time command');
    const command=makeStoTimeCommand(context,s,now,action,requestId);
    const attempt=++this.sequence;
    this.set({context:Object.freeze({...context}),command,phase:'sending',attempt,ack:null});
    return {command,attempt};
  }
  beginCorrection(context:StoTimeCommandContext,s:StoCorrectionSnapshot,now:number,
    draft:readonly StoCorrectionDraftRow[],reason:string,confirmed:boolean,requestId:string){
    if(this.pending||!validContext(context)||mode(context)!=='owner-correction')
      throw Error('unresolved or unauthorized STO correction');
    const command=makeStoCorrectionCommand(context,s,now,draft,reason,confirmed,requestId);
    const attempt=++this.sequence;
    this.set({context:Object.freeze({...context}),command,phase:'sending',attempt,ack:null});
    return {command,attempt};
  }
  retry(context:StoTimeCommandContext){
    const p=this.pending;
    if(!p||p.phase!=='uncertain'||!sameStoTimeContext(p.context,context))throw Error('retry unavailable');
    const attempt=++this.sequence;
    this.set({...p,phase:'sending',attempt});
    return {command:p.command,attempt};
  }
  settle(attempt:number,raw:unknown){
    const p=this.pending;
    if(!p||p.phase!=='sending'||p.attempt!==attempt)return false;
    try{
      const ack=Object.freeze(decodeStoTimeAck(raw,p.command));
      this.set({...p,phase:'confirmed',ack});
      return true;
    }catch{this.set({...p,phase:'uncertain',ack:null});return false;}
  }
  uncertain(attempt:number){
    const p=this.pending;
    if(p&&p.phase==='sending'&&p.attempt===attempt)this.set({...p,phase:'uncertain',ack:null});
  }
  /** Called by durable receipt bridge only after exact sealed CAS cleanup.
   * Neither a missing receipt nor a sending command may release pending. */
  reconcileRecovered(context:StoTimeCommandContext,receipt:{requestId:string;state:'confirmed';revision:number;recordedAtMs:number},
    s:StoTimeSnapshot,now:number){
    const p=this.pending;
    if(!p||p.phase==='sending'||!sameStoTimeContext(p.context,context)||
       receipt.state!=='confirmed'||!isStoTimeViewFresh(s.receivedAt,now))return false;
    try{
      const ack=decodeStoTimeAck({requestId:receipt.requestId,revision:receipt.revision,
        recordedAtMs:receipt.recordedAtMs,replayed:true},p.command);
      if(p.ack&&(p.ack.revision!==ack.revision||p.ack.recordedAtMs!==ack.recordedAtMs))return false;
      const view=decodeStoTimeView(s.value,context);
      if(view.revision<ack.revision)return false;
      this.set(null);return true;
    }catch{return false;}
  }
  /** An independently refreshed server projection must include the acknowledged
   * revision. An unknown outcome is never inferred from the visible status. */
  reconcile(context:StoTimeCommandContext,s:StoTimeSnapshot,now:number){
    const p=this.pending;
    if(!p||p.phase!=='confirmed'||!p.ack||!sameStoTimeContext(p.context,context)||
        !isStoTimeViewFresh(s.receivedAt,now))return false;
    const view=decodeStoTimeView(s.value,context);
    if(view.revision<p.ack.revision)return false;
    this.set(null);return true;
  }
}
