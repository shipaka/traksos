import {type ConnectivityNote,sameNote} from './roadConnectivityNote.ts';

export function samePending(a:ConnectivityNote|null,b:ConnectivityNote|null):boolean{
  return a===null||b===null?a===b:sameNote(a,b);
}
/** A stale click must not send a replacement note or create a new one
 * on a scope whose displayed state changed. */
export function matchesDisplayedPending(displayed:ConnectivityNote|null,actual:ConnectivityNote|null):boolean{
  return samePending(displayed,actual);
}
/** A single view owns one asynchronous operation at a time. A wake during
 * a command or refresh requests a trailing refresh. A stopped generation
 * cannot publish a result or release a newer generation's lock. */
export function createRoadRefreshGate(current:()=>boolean,refresh:()=>Promise<void>,onError:()=>void){
  let active=false,queued=false,stopped=false;
  async function drain(){
    if(active||stopped||!current())return;
    active=true;
    try{
      while(queued&&!stopped&&current()){
        queued=false;
        try{await refresh();}
        catch{if(!stopped&&current())onError();}
      }
    }finally{active=false;}
  }
  return {
    wake(){if(stopped||!current())return;queued=true;void drain();},
    begin(){
      if(active||queued||stopped||!current())return null;
      active=true;
      let released=false;
      return ()=>{
        if(released)return;
        released=true;active=false;
        if(!stopped&&current()&&queued)void drain();
      };
    },
    stop(){stopped=true;queued=false;}
  };
}
