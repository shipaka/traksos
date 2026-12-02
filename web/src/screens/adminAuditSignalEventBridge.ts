import {AdminAuditSignalLifecycle,type AuditLifecycleSnapshot,type AuditOwnerGrant} from './adminAuditSignalLifecycle.ts';
import {AUDIT_CARD_MAX_AGE_MS} from './adminAuditSignalView.ts';

type Grant=Omit<AuditOwnerGrant,'serial'>;
type Env={foreground:boolean;connected:boolean};
export type AuditBridgeEvent='authority-change'|'auth-expired'|'auth-external-change'|'hidden'|'visible'|'offline'|'online';
export interface AuditBridgePorts{
  now():number; environment():Env;
  // Must rotate synchronously on same-tab session, role, owner-policy or authority changes.
  sessionGeneration():string|null;
  acquire(session:string,signal:AbortSignal):Promise<Grant|null>;
  read(session:string,signal:AbortSignal):Promise<unknown>;
  schedule(callback:()=>void,delayMs:number):()=>void;
  publish(snapshot:AuditLifecycleSnapshot,now:number,environment:Env):void;
}
const blank=():AuditLifecycleSnapshot=>({current:null,envelope:null,deadlineMs:null});
const goodTime=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=8640000000000000;

/** Unmounted candidate. Calls existing lifecycle controller; never grants access
 * itself. Parent must use canonical authenticated transport and live owner ACL.
 */
export function createAdminAuditSignalEventBridge(p:AuditBridgePorts){
  const lifecycle=new AdminAuditSignalLifecycle();
  let active:AbortController|null=null,cancelTimer:(()=>void)|null=null,disposed=false;
  let serial=0,session:string|null=null,blockedForeground=false,blockedNetwork=false;
  let lastNow=-1;
  function cancel(){
    const a=active;active=null;a?.abort();
    const timer=cancelTimer;cancelTimer=null;timer?.();
    lifecycle.invalidate();session=null;
  }
  function context(){
    const e=p.environment();
    return {foreground:e.foreground===true&&!blockedForeground,connected:e.connected===true&&!blockedNetwork};
  }
  function safeTime(n:number){if(!goodTime(n)||n<lastNow)return false;lastNow=n;return true;}
  function redraw(){
    if(disposed)return;
    const now=p.now(),e=context(),s=p.sessionGeneration();
    if(!safeTime(now)||!e.foreground||!e.connected||!s||(session!==null&&s!==session)){
      cancel();p.publish(blank(),goodTime(now)?now:0,e);return;
    }
    lifecycle.environment(e.foreground,e.connected,now);
    const snap=lifecycle.snapshot(now);
    p.publish(snap,now,e);
    cancelTimer?.();cancelTimer=null;
    if(snap.deadlineMs!==null){
      cancelTimer=p.schedule(()=>{cancelTimer=null;redraw();},Math.max(1,snap.deadlineMs-now));
    }
  }
  function event(kind:AuditBridgeEvent){
    if(disposed)return;
    if(kind==='hidden')blockedForeground=true;
    if(kind==='visible')blockedForeground=false;
    if(kind==='offline')blockedNetwork=true;
    if(kind==='online')blockedNetwork=false;
    if(kind==='authority-change'||kind==='auth-expired'||kind==='auth-external-change'||kind==='hidden'||kind==='offline')cancel();
    // Returning online/visible is not reauthorization or permission to poll.
    redraw();
  }
  function current(a:AbortController,s:string,started:number){
    const now=p.now(),e=context();
    return !disposed&&active===a&&!a.signal.aborted&&session===s&&p.sessionGeneration()===s&&
      e.foreground&&e.connected&&safeTime(now)&&now-started<AUDIT_CARD_MAX_AGE_MS;
  }
  async function refresh():Promise<boolean>{
    if(disposed)return false;
    cancel();redraw();
    const s=p.sessionGeneration(),e=context(),started=p.now();
    if(!s||!e.foreground||!e.connected||!safeTime(started)||serial>=Number.MAX_SAFE_INTEGER)return false;
    const a=new AbortController();active=a;session=s;
    // The local serial is assigned before asynchronous authority acquisition.
    const requestSerial=++serial;
    try{
      const g=await p.acquire(s,a.signal);
      if(!current(a,s,started)||!g||g.sessionGeneration!==s||g.verifiedAtMs<started)return false;
      const now=p.now();
      lifecycle.environment(true,true,now);
      if(!lifecycle.authorize({...g,serial:requestSerial},now))return false;
      const ticket=lifecycle.start(now);if(!ticket)return false;
      redraw();
      if(!current(a,s,started))return false;
      const payload=await p.read(s,a.signal);
      if(!current(a,s,started))return false;
      return lifecycle.complete(ticket,payload,p.now());
    }catch{return false;}
    finally{
      if(active===a){
        active=null;
        const now=p.now();
        // No success may survive authority loss or expiration while awaiting I/O.
        const e=context();
        if(!safeTime(now)||p.sessionGeneration()!==s||!e.foreground||!e.connected||
          now-started>=AUDIT_CARD_MAX_AGE_MS)cancel();
        redraw();
      }
    }
  }
  function dispose(){
    if(disposed)return;
    cancel();disposed=true;p.publish(blank(),goodTime(lastNow)?lastNow:0,{foreground:false,connected:false});
  }
  redraw();
  return {event,refresh,dispose,redraw};
}

/** Candidate browser listeners. Same-tab logout/role change must also be
 * delivered explicitly by the parent before replacing the workspace.
 */
export function bindAdminAuditBrowserEvents(bridge:ReturnType<typeof createAdminAuditSignalEventBridge>,w:Window,d:Document){
  const removers:Array<()=>void>=[];
  function on(target:EventTarget,name:string,fn:EventListener){
    target.addEventListener(name,fn);removers.push(()=>target.removeEventListener(name,fn));
  }
  on(w,'traksos-auth-expired',()=>bridge.event('auth-expired'));
  on(w,'traksos-auth-external-change',()=>bridge.event('auth-external-change'));
  on(w,'offline',()=>bridge.event('offline'));
  on(w,'online',()=>bridge.event('online'));
  on(w,'traksos-connection',e=>{
    const online=(e as CustomEvent<{online?:boolean}>).detail?.online;
    bridge.event(online===true?'online':'offline');
  });
  const visibility=()=>bridge.event(d.visibilityState==='visible'?'visible':'hidden');
  on(d,'visibilitychange',visibility);
  on(d,'freeze',()=>bridge.event('hidden'));on(d,'resume',visibility);
  on(w,'pagehide',()=>bridge.event('hidden'));on(w,'pageshow',visibility);
  visibility();
  return ()=>{for(const remove of removers)remove();bridge.dispose();};
}
