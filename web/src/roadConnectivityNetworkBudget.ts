// Whole road operation budget, separate from api.ts per-request deadlines.
export const ROAD_NETWORK_MS=20000;
export type RoadNetworkCause='timeout'|'cancelled'|'failed';
export class RoadNetworkError extends Error{
  readonly name='RoadNetworkError';
  constructor(readonly causeKind:RoadNetworkCause,readonly writeStarted:boolean){
    super('Road network operation '+causeKind);
  }
  get outcomeUnknown(){return this.writeStarted;}
}
export type RoadNetworkGuard=Readonly<{
  signal:AbortSignal;
  active:()=>boolean;
  read:<T>(work:(signal:AbortSignal)=>Promise<T>)=>Promise<T>;
  write:<T>(work:(signal:AbortSignal)=>Promise<T>)=>Promise<T>;
}>;
/** A timed-out sequence cannot start further reads or writes even if the
 * underlying transport ignores abort. A started POST may still commit. */
export function withRoadNetworkBudget<T>(parent:AbortSignal,current:()=>boolean,
  work:(guard:RoadNetworkGuard)=>Promise<T>,ms=ROAD_NETWORK_MS):Promise<T>{
  if(!Number.isFinite(ms)||ms<=0)return Promise.reject(Error('Invalid network budget'));
  return new Promise<T>((resolve,reject)=>{
    const child=new AbortController();
    let done=false,writeStarted=false;
    const active=()=>{
      if(done||parent.aborted||child.signal.aborted)return false;
      try{return current();}catch{return false;}
    };
    const cleanup=()=>{clearTimeout(timer);parent.removeEventListener('abort',cancel);};
    const fail=(kind:RoadNetworkCause)=>{
      if(done)return;
      done=true;cleanup();child.abort();
      reject(new RoadNetworkError(kind,writeStarted));
    };
    const cancel=()=>fail('cancelled');
    const timer=setTimeout(()=>fail('timeout'),ms);
    parent.addEventListener('abort',cancel,{once:true});
    const invoke=async<R>(isWrite:boolean,request:(signal:AbortSignal)=>Promise<R>):Promise<R>=>{
      if(!active())throw new RoadNetworkError('cancelled',writeStarted);
      if(isWrite){
        if(writeStarted)throw Error('Second road write denied');
        writeStarted=true;
      }
      const result=await request(child.signal);
      if(!active())throw new RoadNetworkError('cancelled',writeStarted);
      return result;
    };
    const guard:RoadNetworkGuard={signal:child.signal,active,
      read:request=>invoke(false,request),write:request=>invoke(true,request)};
    if(!active()){cancel();return;}
    try{
      Promise.resolve(work(guard)).then(value=>{
        if(done)return;
        if(!active()){cancel();return;}
        done=true;cleanup();resolve(value);
      },()=>fail(active()?'failed':'cancelled'));
    }catch{fail(active()?'failed':'cancelled');}
  });
}
