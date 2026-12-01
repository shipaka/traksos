// Local availability limits, not retention or server network deadlines.
export const ROAD_OPEN_MS=4000;
export const ROAD_TX_MS=4000;
export const ROAD_CRYPTO_MS=4000;
export type RoadDeadlinePhase='open'|'read'|'write'|'crypto';
export class RoadDeadlineError extends Error{
  readonly name='RoadDeadlineError';
  constructor(readonly phase:RoadDeadlinePhase,readonly causeKind:'timeout'|'cancelled'){
    super('Local note operation '+causeKind);
  }
  // An elapsed write deadline is NOT proof that the transaction rolled back.
  get outcomeUnknown(){return this.phase==='write';}
}
export type RoadDeadlineGuard=Readonly<{
  active:()=>boolean;
  onCancel:(handler:()=>void)=>void;
}>;
export function boundedRoadOperation<T>(
  phase:RoadDeadlinePhase,ms:number,start:(guard:RoadDeadlineGuard)=>Promise<T>,signal?:AbortSignal
):Promise<T>{
  if(!Number.isFinite(ms)||ms<=0)return Promise.reject(Error('Invalid local deadline'));
  return new Promise<T>((resolve,reject)=>{
    let settled=false,cancelled=false;
    const handlers=new Set<()=>void>();
    const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);};
    const cancel=(kind:'timeout'|'cancelled')=>{
      if(settled)return;
      settled=true;cancelled=true;cleanup();
      for(const handler of handlers){try{handler();}catch{/* best effort cancellation */}}
      handlers.clear();reject(new RoadDeadlineError(phase,kind));
    };
    const abort=()=>cancel('cancelled');
    const timer=setTimeout(()=>cancel('timeout'),ms);
    const guard:RoadDeadlineGuard={
      active:()=>!settled,
      onCancel:handler=>{
        if(cancelled){try{handler();}catch{/* best effort */}}
        else if(!settled)handlers.add(handler);
      }
    };
    signal?.addEventListener('abort',abort,{once:true});
    if(signal?.aborted){abort();return;}
    const finish=(ok:boolean,value:unknown)=>{
      if(settled)return;
      settled=true;cleanup();handlers.clear();
      if(ok)resolve(value as T);else reject(value);
    };
    try{Promise.resolve(start(guard)).then(value=>finish(true,value),error=>finish(false,error));}
    catch(error){finish(false,error);}
  });
}
