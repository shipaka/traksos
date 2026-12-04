import {spawn} from 'node:child_process';
import {isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import type {CustomerPartsJpegSanitizer,CustomerPartsPhotoKeys} from './customerSuppliedPartsPhotos.ts';

const MAX_INPUT=8_000_000,MAX_OUTPUT=1_400_000;
const keyId=/^[-A-Za-z0-9_.]{1,64}$/;
function record(v:unknown,keys:string[]):Record<string,unknown>{
  if(!v||typeof v!=='object'||Array.isArray(v))throw Error('invalid photo keyring');
  const obj=v as Record<string,unknown>;
  if(Object.keys(obj).length!==keys.length||keys.some(k=>!Object.prototype.hasOwnProperty.call(obj,k)))throw Error('invalid photo keyring');
  return obj;
}
/** Load from a dedicated operator-managed secret, never from request data.
 * No generated fallback or derivation from config.secret. Restart with old
 * keys retained to read existing records after a rotation. */
export function parseCustomerPartsKeyring(secretJson:string):CustomerPartsPhotoKeys{
  if(typeof secretJson!=='string'||secretJson.length>8192)throw Error('invalid photo keyring');
  let raw:unknown;try{raw=JSON.parse(secretJson);}catch{throw Error('invalid photo keyring');}
  const cfg=record(raw,['activeId','keys']);
  if(typeof cfg.activeId!=='string'||!keyId.test(cfg.activeId)||!Array.isArray(cfg.keys)||cfg.keys.length<1||cfg.keys.length>16)throw Error('invalid photo keyring');
  const keys=new Map<string,Buffer>(),unique=new Set<string>();
  for(const entry of cfg.keys){
    const row=record(entry,['id','keyBase64']);
    if(typeof row.id!=='string'||!keyId.test(row.id)||typeof row.keyBase64!=='string'||
      !/^[A-Za-z0-9+/]{43}=$/.test(row.keyBase64)||keys.has(row.id))throw Error('invalid photo keyring');
    const key=Buffer.from(row.keyBase64,'base64');
    if(key.length!==32||key.toString('base64')!==row.keyBase64||unique.has(row.keyBase64)||key.every(b=>b===0))throw Error('invalid photo keyring');
    keys.set(row.id,key);unique.add(row.keyBase64);
  }
  const activeId=cfg.activeId,active=keys.get(activeId);
  if(!active)throw Error('invalid photo keyring');
  return {active:()=>({id:activeId,key:Buffer.from(active)}),get(id){const k=keys.get(id);return k?Buffer.from(k):null;}};
}
let inFlight=0;
const workerPath=fileURLToPath(new URL('./customerPartsJpegWorker.py',import.meta.url));
/** Candidate worker transport. Interpreter and script must be immutable,
 * reviewed deploy artifacts. Never execute a client-supplied path. The current
 * Docker image does not include this dependency; no automatic enablement. */
export class BoundedCustomerPartsJpegSanitizer implements CustomerPartsJpegSanitizer{
  constructor(private interpreter:string,private timeoutMs=7000){
    if(process.platform!=='linux'||!isAbsolute(interpreter)||!Number.isInteger(timeoutMs)||timeoutMs<100||timeoutMs>10000)throw Error('invalid JPEG worker configuration');
  }
  async sanitize(input:Buffer):Promise<Buffer>{
    if(!Buffer.isBuffer(input)||input.length<1000||input.length>MAX_INPUT)throw Error('invalid photo input');
    if(inFlight>=2)throw Error('photo decoder busy');
    inFlight++;
    try{
      return await new Promise<Buffer>((resolve,reject)=>{
        const child=spawn(this.interpreter,['-I','-B',workerPath],{
          shell:false,detached:true,stdio:['pipe','pipe','ignore'],env:{LANG:'C',LC_ALL:'C'},cwd:'/'
        });
        let done=false,failed=false,total=0;
        const chunks:Buffer[]=[];
        // Linux detached spawn creates a dedicated process group. Kill the group,
        // not just its leader: descendants can otherwise keep stdio open and
        // prevent the close event (and the decoder slot) from completing.
        const terminate=()=>{
          if(done)return;
          failed=true;
          if(child.pid!==undefined){
            try{process.kill(-child.pid,'SIGKILL');}
            catch{try{child.kill('SIGKILL');}catch{/* close/error still owns cleanup */}}
          }
        };
        const timer=setTimeout(terminate,this.timeoutMs);
        const finish=(error?:Error,value?:Buffer)=>{
          if(done)return;done=true;clearTimeout(timer);
          if(error)reject(error);else resolve(value!);
        };
        child.on('error',()=>{failed=true;});
        child.stdout.on('error',terminate);
        child.stdin.on('error',terminate);
        child.stdout.on('data',(chunk:Buffer)=>{
          if(failed)return;
          total+=chunk.length;
          if(total>MAX_OUTPUT){terminate();return;}
          chunks.push(chunk);
        });
        child.once('close',(code)=>{
          if(failed||code!==0||total<1000||total>MAX_OUTPUT){finish(Error('photo decoder rejected input'));return;}
          const result=Buffer.concat(chunks,total);
          if(result[0]!==255||result[1]!==216||result[2]!==255||result[total-2]!==255||result[total-1]!==217){
            finish(Error('photo decoder returned invalid output'));return;
          }
          finish(undefined,result);
        });
        child.stdin.end(input);
      });
    }finally{inFlight--;}
  }
}
