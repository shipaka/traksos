// A wake is only a hint to read the durable marker. It grants no authority,
// identifies no account/order/session and never causes deletion.
const CHANNEL='traksos-road-local-wake-v1';
const EVENT='traksos-road-local-wake';
const HINT='recheck';
export function isRoadWake(raw:unknown):boolean{return raw===HINT;}
export function notifyRoadLocalWake():void{
  try{if(typeof window!=='undefined')window.dispatchEvent(new Event(EVENT));}catch{/* best effort */}
  try{
    if(typeof BroadcastChannel==='undefined')return;
    const channel=new BroadcastChannel(CHANNEL);
    try{channel.postMessage(HINT);}finally{channel.close();}
  }catch{/* durable check on focus/visibility remains */}
}
export function subscribeRoadLocalWake(wake:()=>void):()=>void{
  if(typeof window==='undefined'||typeof document==='undefined')return ()=>{};
  let channel:BroadcastChannel|undefined;
  const foreground=()=>{if(!document.hidden)wake();};
  const message=(event:MessageEvent)=>{if(isRoadWake(event.data))wake();};
  window.addEventListener(EVENT,wake);
  window.addEventListener('focus',foreground);
  document.addEventListener('visibilitychange',foreground);
  try{
    if(typeof BroadcastChannel!=='undefined'){
      channel=new BroadcastChannel(CHANNEL);channel.addEventListener('message',message);
    }
  }catch{channel?.close();channel=undefined;}
  return ()=>{
    window.removeEventListener(EVENT,wake);
    window.removeEventListener('focus',foreground);
    document.removeEventListener('visibilitychange',foreground);
    channel?.removeEventListener('message',message);channel?.close();
  };
}
// One in-flight durable read; an intervening wake schedules another read.
// Unavailability fails closed, not as proof of server logout.
export function createRoadWakeCheck(check:()=>Promise<void>,current:()=>boolean,unavailable:()=>void){
  let running=false,queued=false,stopped=false;
  async function drain(){
    if(running||stopped||!current())return;
    running=true;
    try{
      do{
        queued=false;
        try{await check();}
        catch{if(!stopped&&current()){stopped=true;unavailable();}return;}
      }while(queued&&!stopped&&current());
    }finally{running=false;}
  }
  return {
    wake:()=>{if(stopped||!current())return;queued=true;void drain();},
    stop:()=>{stopped=true;queued=false;}
  };
}
