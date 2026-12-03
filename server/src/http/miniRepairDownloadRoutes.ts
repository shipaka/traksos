import { open } from 'node:fs/promises';
import { createHash,timingSafeEqual } from 'node:crypto';
import { parseMiniReferenceSnapshot,MINI_REFERENCE_MAX_BYTES } from '../domain/miniReferenceSnapshot.ts';
import { forbidden,notFound,Raw,type Router,type Ctx } from './router.ts';
import { verifyRepairManifest } from '../domain/miniRepairSigning.ts';

// Explicit private pilot delivery; independent of APK signing and research-upload credentials.
export function registerMiniRepairDownloadRoutes(r:Router,env:NodeJS.ProcessEnv=process.env,isSandbox=()=>false){
  function authorize(c:Ctx){
    const secret=env.MINI_REPAIR_DOWNLOAD_KEY??'';
    const value=c.headers['x-mini-repair-key'];
    if(!/^[a-f0-9]{64}$/.test(secret)||typeof value!=='string'||!/^[a-f0-9]{64}$/.test(value)||
      !timingSafeEqual(Buffer.from(secret,'hex'),Buffer.from(value,'hex')))throw forbidden();
  }
  function manifest(){
    const version=Number(env.MINI_REPAIR_RELEASE_VERSION),size=Number(env.MINI_REPAIR_RELEASE_BYTES);
    const sha256=env.MINI_REPAIR_RELEASE_SHA256??'',signature=env.MINI_REPAIR_RELEASE_SIGNATURE??'';
    if(isSandbox()||env.MINI_REPAIR_RELEASE_ENABLED!=='true'||!env.MINI_REPAIR_RELEASE_PATH||
      !Number.isSafeInteger(version)||version<1||version>2147483647||!Number.isSafeInteger(size)||size<1||size>MINI_REFERENCE_MAX_BYTES||
      !/^[a-f0-9]{64}$/.test(sha256)||!/^[A-Za-z0-9+/=]{1,2048}$/.test(signature))return {available:false as const};
    if(!verifyRepairManifest({version,size,sha256,signature},env.MINI_REPAIR_RELEASE_PUBLIC_KEY??''))return {available:false as const};
    return {available:true as const,channel:'pilot-research',version,size,sha256,signature};
  }
  let cached:{sha:string;bytes:Buffer}|undefined;
  async function bytes(m:Extract<ReturnType<typeof manifest>,{available:true}>){
    if(cached?.sha===m.sha256&&cached.bytes.length===m.size)return cached.bytes;
    const fd=await open(env.MINI_REPAIR_RELEASE_PATH!,'r');
    try{
      const s=await fd.stat();if(!s.isFile()||s.size!==m.size)throw Error('size');
      const buf=Buffer.alloc(m.size+1);let offset=0;
      while(offset<buf.length){const {bytesRead}=await fd.read(buf,offset,buf.length-offset,null);if(!bytesRead)break;offset+=bytesRead;}
      if(offset!==m.size)throw Error('changed');
      const payload=buf.subarray(0,offset);
      if(createHash('sha256').update(payload).digest('hex')!==m.sha256||parseMiniReferenceSnapshot(payload,m.sha256).schema!==2)throw Error('invalid');
      cached={sha:m.sha256,bytes:payload};return payload;
    }finally{await fd.close();}
  }
  r.get('/api/mini/pilot-repair/manifest',false,async(c:Ctx)=>{
    if(isSandbox())return {available:false};
    authorize(c);const m=manifest();if(!m.available)return m;
    try{await bytes(m);return m;}catch{return {available:false};}
  });
  r.get('/api/mini/pilot-repair/package',false,async(c:Ctx)=>{
    if(isSandbox())throw notFound();
    authorize(c);const m=manifest();
    if(!m.available||c.query.getAll('version').length!==1||c.query.get('version')!==String(m.version))throw notFound();
    let payload:Buffer;try{payload=await bytes(m);}catch{throw notFound();}
    return new Raw('application/json; charset=utf-8',payload);
  });
}
