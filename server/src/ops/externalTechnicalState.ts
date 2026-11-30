// #336: standalone watchdog state, independent of application PostgreSQL.
// Use a dedicated private directory on a local POSIX filesystem. Never remove
// a stale lock until an operator establishes that its writer is gone.
import { randomUUID } from 'node:crypto';
import { mkdir, rmdir, open, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { advanceExternalState, initialExternalState, type ExternalState,
  type ExternalPolicy, type ExternalObservation } from './externalTechnicalProbe.ts';

const MAX_EVENTS=128, MAX_BYTES=65536;
const ms=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const statuses=['available','timeout','network_error','http_error','invalid_response'];
type Intent={sequence:number;kind:'opened'|'recovered';observation:ExternalObservation};
type Snapshot={version:1;observerId:string;target:string;state:ExternalState;
  lastObservation:ExternalObservation|null;intents:Intent[]};
function validObservation(o:unknown):o is ExternalObservation {
  if(!o||typeof o!=='object')return false;
  const r=o as ExternalObservation;
  return ms(r.atMs)&&statuses.includes(r.web)&&statuses.includes(r.api)&&
    ['available','unavailable','unknown'].includes(r.database)&&
    (r.api==='available'?r.database!=='unknown':r.database==='unknown');
}
function validate(value:unknown,target:string):Snapshot {
  if(!value||typeof value!=='object')throw new Error('invalid watchdog state');
  const s=value as Snapshot, t=s.state;
  if(s.version!==1||typeof s.observerId!=='string'||!uuid.test(s.observerId)||s.target!==target||
     !t||typeof t.active!=='boolean'||!ms(t.failures)||!ms(t.successes)||
     (t.failures>0&&t.successes>0)||
     !(t.lastAtMs===null||ms(t.lastAtMs))||
     !(s.lastObservation===null?t.lastAtMs===null:
       validObservation(s.lastObservation)&&s.lastObservation.atMs===t.lastAtMs)||
     !Array.isArray(s.intents)||s.intents.length>MAX_EVENTS)
    throw new Error('invalid watchdog state');
  let priorAt=-1;
  for(let i=0;i<s.intents.length;i++){
    const e=s.intents[i];
    if(!e||e.sequence!==i+1||e.kind!==(i%2===0?'opened':'recovered')||
       !validObservation(e.observation)||e.observation.atMs<=priorAt||
       t.lastAtMs===null||e.observation.atMs>t.lastAtMs)
      throw new Error('invalid watchdog intent history');
    priorAt=e.observation.atMs;
  }
  if(t.active!==(s.intents.length%2===1))throw new Error('inconsistent watchdog state');
  return s;
}
const code=(e:unknown)=>(e as NodeJS.ErrnoException)?.code;

export class ExternalTechnicalStateStore {
  private readonly path:string;
  private readonly lock:string;
  private readonly target:string;
  constructor(private readonly directory:string,target:string){
    const u=new URL(target);
    if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)
      throw new RangeError('expected configured HTTPS origin');
    this.target=u.origin;
    this.path=join(directory,'watchdog-state.json');
    this.lock=join(directory,'watchdog-state.lock');
  }
  private async exclusive<T>(work:()=>Promise<T>):Promise<T>{
    // mkdir is atomic across cooperating processes on the same local FS.
    await mkdir(this.lock,{mode:0o700});
    try{return await work();}finally{await rmdir(this.lock);}
  }
  private async read():Promise<Snapshot>{
    const file=await open(this.path,'r');
    try{
      const data=Buffer.alloc(MAX_BYTES+1);
      let size=0;
      while(size<data.length){
        const r=await file.read(data,size,data.length-size,size);
        if(!r.bytesRead)break;
        size+=r.bytesRead;
      }
      if(size>MAX_BYTES)throw new Error('watchdog state too large');
      return validate(JSON.parse(data.subarray(0,size).toString('utf8')),this.target);
    }finally{await file.close();}
  }
  private async write(s:Snapshot):Promise<void>{
    const bytes=Buffer.from(JSON.stringify(s)+'\n');
    if(bytes.length>MAX_BYTES)throw new Error('watchdog state too large');
    const temp=join(this.directory,'.watchdog-'+randomUUID()+'.tmp');
    try{
      const file=await open(temp,'wx',0o600);
      try{await file.writeFile(bytes);await file.sync();}finally{await file.close();}
      await rename(temp,this.path);
      const dir=await open(this.directory,'r');
      try{await dir.sync();}finally{await dir.close();}
    }finally{
      await unlink(temp).catch(e=>{if(code(e)!=='ENOENT')throw e;});
    }
  }
  async initialize():Promise<void>{
    await this.exclusive(async()=>{
      try{await this.read();}catch(e){
        if(code(e)!=='ENOENT')throw e;
        await this.write({version:1,observerId:randomUUID(),target:this.target,
          state:initialExternalState(),lastObservation:null,intents:[]});
        return;
      }
      throw new Error('watchdog state already initialized');
    });
  }
  async snapshot():Promise<Snapshot>{return this.exclusive(()=>this.read());}
  async observe(observation:ExternalObservation,policy:ExternalPolicy):Promise<Snapshot>{
    if(!validObservation(observation))throw new RangeError('invalid observation');
    return this.exclusive(async()=>{
      const current=await this.read();
      if(current.state.lastAtMs!==null&&observation.atMs<=current.state.lastAtMs)return current;
      const result=advanceExternalState(current.state,observation,policy);
      if(result.event&&current.intents.length>=MAX_EVENTS)
        throw new Error('watchdog intent capacity exhausted; operator intervention required');
      const next:Snapshot={...current,state:result.state,lastObservation:{...observation},
        intents:result.event?[...current.intents,{sequence:current.intents.length+1,
          kind:result.event,observation:{...observation}}]:current.intents};
      await this.write(next);
      return next;
    });
  }
}
