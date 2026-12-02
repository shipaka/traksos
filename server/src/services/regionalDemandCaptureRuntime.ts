import type {createRegionalDemandScopeRegistry} from './regionalDemandScopeRegistry.ts';

type Capture=Pick<ReturnType<typeof createRegionalDemandScopeRegistry>,'captureTick'>;
type Outcome={status:'completed'|'disabled'|'busy'|'failed';failedScopes:number|null};
type State='idle'|'running'|'stopping'|'stopped';

// Host-owned lifecycle; neither import nor construction starts a timer.
// The interval is explicit trusted deployment config, not a policy default.
export function createRegionalDemandCaptureRuntime(options:{
  enabled:boolean;environment:'production'|'sandbox'|'unknown';
  intervalMs:number;registry:Capture;onOutcome?:(outcome:Outcome)=>void;
}){
  const active=options.enabled===true&&options.environment==='production';
  const interval=options.intervalMs;
  if(active&&(!Number.isSafeInteger(interval)||interval<1000||interval>3600000))
    throw Error('Invalid regional capture interval');
  const registry=options.registry,observe=options.onOutcome;
  let state:State='idle';
  let timer:ReturnType<typeof setTimeout>|undefined;
  let pending:Promise<void>|undefined;

  function report(outcome:Outcome){
    // Observability is best effort; never forward raw exceptions, scope IDs,
    // coordinates or account information and never stop collection on logger failure.
    try{observe?.(outcome);}catch{/* isolated observer */}
  }
  function schedule(){
    if(state!=='running')return;
    timer=setTimeout(()=>{timer=undefined;run();},interval);
    timer.unref();
  }
  function run(){
    if(state!=='running'||pending)return;
    pending=Promise.resolve().then(async()=>{
      if(state!=='running')return;
      try{
        const result=await registry.captureTick();
        report({status:result.status,failedScopes:result.status==='completed'
          ?result.scopes.filter(s=>s.status==='failed').length:null});
      }catch{report({status:'failed',failedScopes:null});}
    }).finally(()=>{
      pending=undefined;
      // Completion-relative scheduling: slow DB work never creates a queue.
      schedule();
    });
  }
  return {
    state:()=>state,
    start(){
      if(!active||state!=='idle')return false;
      state='running';
      run();
      return true;
    },
    async stop(){
      if(state==='stopped')return;
      state='stopping';
      if(timer!==undefined){clearTimeout(timer);timer=undefined;}
      // Wait for actual underlying work, not a timeout race. Host must drain
      // before closing its database. A hard process shutdown budget is separate.
      await pending;
      state='stopped';
    },
  };
}
