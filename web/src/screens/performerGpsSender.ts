import { validMapPoint, type MapPoint } from './roadsideMapPoint.ts';

export type GpsSenderState = 'wait'|'sending'|'ok'|'off'|'stale'|'rejected'|'network';
export type DeviceSample = MapPoint & { at:number };
type SenderOptions = {
  now:()=>number;
  isCurrent:()=>boolean;
  send:(point:MapPoint & {sampledAt:number},signal:AbortSignal)=>Promise<unknown>;
  notify:(state:GpsSenderState)=>void;
};

/** Per mounted account/session. No background replay or persisted location.
 * Success means the server acknowledged a fresh device sample, not that
 * dispatch or arrival is guaranteed. */
export function createPerformerGpsSender(options:SenderOptions) {
  let stopped=false, state:GpsSenderState='wait', lastAttempt=-Infinity,
    lastSample=-Infinity, confirmedAt:number|null=null, pending:AbortController|null=null;
  const startedAt=options.now();
  let lastObservedNow=startedAt, minimumSampleAt=-Infinity, previousEpochLastSample=-Infinity;
  const alive=()=>!stopped&&options.isCurrent();
  function show(next:GpsSenderState) {
    if(!alive()||next===state)return;
    state=next;
    options.notify(next);
  }
  function stop(){
    stopped=true;
    pending?.abort();
    pending=null;
  }
  function unavailable(){
    if(!alive())return;
    pending?.abort();
    pending=null;
    confirmedAt=null;
    show('off');
  }
  function confirmationFresh(now:number){
    return confirmedAt!==null&&Number.isFinite(now)&&
      confirmedAt<=now+5_000&&now-confirmedAt<=120_000;
  }
  // A wall-clock correction must not leave the previous sample and send
  // timestamps in the future indefinitely. Start a new sampling epoch,
  // retain the normal 30s cadence and never replay an outstanding fix.
  function observeClock(now:number){
    if(!Number.isFinite(now))return false;
    if(now<lastObservedNow-5_000){
      pending?.abort();
      pending=null;
      confirmedAt=null;
      if(Number.isFinite(lastSample))previousEpochLastSample=lastSample;
      lastSample=-Infinity;
      minimumSampleAt=now;
      lastAttempt=now;
      lastObservedNow=now;
      show('stale');
    }else{
      lastObservedNow=Math.max(lastObservedNow,now);
    }
    return true;
  }
  function tick(){
    if(!alive())return;
    const now=options.now();
    if(!observeClock(now)||state==='ok'&&!confirmationFresh(now))show('stale');
  }
  // A stationary device need not trigger another watchPosition callback.
  // Ask for a NEW fix only when no recent send attempt is outstanding.
  function needsRefresh(){
    if(!alive())return false;
    const now=options.now();
    if(!observeClock(now))return false;
    const since=Number.isFinite(lastAttempt)?lastAttempt:startedAt;
    return !pending&&now-since>=30_000;
  }
  async function sample(point:DeviceSample){
    if(!alive())return;
    const now=options.now();
    if(!observeClock(now)||!validMapPoint(point)||!Number.isSafeInteger(point.at)||point.at<=0||
      point.at===previousEpochLastSample||point.at<minimumSampleAt||point.at>now+5_000||now-point.at>30_000){
      // A late cached/error fix does not invalidate a different, still-fresh
      // point already acknowledged by the server.
      if(state!=='sending'&&!(state==='ok'&&confirmationFresh(now)))show('stale');
      return;
    }
    if(pending||point.at<=lastSample||now-lastAttempt<30_000)return;
    lastSample=point.at;
    lastAttempt=now;
    const request=new AbortController();
    pending=request;
    show('sending');
    try{
      const answer=await options.send({lat:point.lat,lng:point.lng,sampledAt:point.at},request.signal);
      if(!alive()||pending!==request||request.signal.aborted)return;
      const responseTime=options.now();
      if(!observeClock(responseTime)){confirmedAt=null;show('stale');return;}
      if(pending!==request)return; // The correction invalidated this old request.
      const response=answer as {ok?:unknown;accepted?:unknown}|null;
      if(response?.ok!==true||(response.accepted!==undefined&&response.accepted!==true)){
        confirmedAt=null;show('rejected');return;
      }
      confirmedAt=point.at;
      show(confirmationFresh(responseTime)?'ok':'stale');
    }catch{
      if(!alive()||pending!==request||request.signal.aborted)return;
      if(!observeClock(options.now())){confirmedAt=null;show('stale');return;}
      if(pending===request){confirmedAt=null;show('network');}
    }finally{
      if(pending===request)pending=null;
    }
  }
  return {sample,tick,unavailable,needsRefresh,stop};
}

/** Restrict the single foreground watcher to an actual mobile worker's
 * authenticated work routes. No staff previews, stationary STO or clients. */
export function canSharePerformerGps(input:{
  mode:string;roles:readonly string[];kind?:string;lineStatus?:string;paused?:boolean;vacation?:boolean;routeSection?:string;demo:boolean;
}):boolean{
  return !input.demo&&!input.paused&&!input.vacation&&input.mode==='performer'&&
    !input.roles.some(r=>r==='admin'||r==='moderator')&&
    ((input.kind==='master'&&input.roles.includes('master'))||
     (input.kind==='tow'&&input.roles.includes('tow')))&&
    ['online','on_job','on_call'].includes(input.lineStatus??'')&&
    ['','work','order','menu'].includes(input.routeSection??'');
}
