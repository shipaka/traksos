import { open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { join,isAbsolute } from 'node:path';
import type { IncomingMessage,ServerResponse } from 'node:http';

const MAX=200*1024*1024;
type Manifest={available:true;channel:'pilot';versionCode:number;versionName:string;packageName:'ru.traksos.minidiagnostic';path:string;sha256:string;signerSha256:string;size:number};
type Artifact={metadata:Manifest;bytes:Buffer};
const hex=/^[a-f0-9]{64}$/;
export function parseMiniPilotManifest(value:unknown):Manifest{
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('manifest');
  const o=value as Record<string,unknown>,n=o.versionCode,size=o.size;
  if(Object.keys(o).sort().join(',')!=='available,channel,packageName,path,sha256,signerSha256,size,versionCode,versionName'||
    o.available!==true||o.channel!=='pilot'||o.packageName!=='ru.traksos.minidiagnostic'||
    typeof n!=='number'||!Number.isSafeInteger(n)||n<3||n>2147483647||
    typeof size!=='number'||!Number.isSafeInteger(size)||size<1||size>MAX||
    typeof o.versionName!=='string'||!/^[A-Za-z0-9._-]{1,48}$/.test(o.versionName)||
    o.path!=='/downloads/mini/pilot/'+n+'/traksos-mini.apk'||
    typeof o.sha256!=='string'||!hex.test(o.sha256)||typeof o.signerSha256!=='string'||!hex.test(o.signerSha256))throw Error('manifest');
  return o as Manifest;
}
async function bounded(path:string,max:number,expected?:number){
  const fd=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
  try{
    const s=await fd.stat();
    if(!s.isFile()||s.size<1||s.size>max||(expected!==undefined&&s.size!==expected))throw Error('size');
    const buf=Buffer.alloc(s.size+1);let offset=0;
    while(offset<buf.length){
      const {bytesRead}=await fd.read(buf,offset,buf.length-offset,null);
      if(!bytesRead)break;offset+=bytesRead;
    }
    if(offset!==s.size)throw Error('changed');
    const after=await fd.stat();
    if(after.size!==s.size||after.mtimeMs!==s.mtimeMs)throw Error('changed');
    return {bytes:buf.subarray(0,offset),stamp:[s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs].join(':')};
  }finally{await fd.close();}
}
export function createMiniPilotArtifactReader(root?:string){
  let pending:Promise<Artifact|null>|undefined;
  let cache:{identity:string;stamp:string;artifact:Artifact}|undefined;
  return async():Promise<Artifact|null>=>{
    if(!root||!isAbsolute(root))return null;
    if(pending)return pending;
    pending=(async()=>{
      try{
        const manifest=await bounded(join(root,'current.json'),4096);
        const m=parseMiniPilotManifest(JSON.parse(manifest.bytes.toString('utf8')));
        const pin=(await bounded(join(root,'signer.sha256'),128)).bytes.toString('ascii').trim();
        if(pin!==m.signerSha256)throw Error('signer');
        const path=join(root,String(m.versionCode),'traksos-mini.apk');
        const identity=manifest.bytes.toString('utf8')+'|'+pin;
        const fd=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
        let stamp:string;
        try{
          const s=await fd.stat();
          if(!s.isFile()||s.size!==m.size)throw Error('size');
          stamp=[s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs].join(':');
        }finally{await fd.close();}
        if(cache?.identity===identity&&cache.stamp===stamp)return cache.artifact;
        const apk=await bounded(path,MAX,m.size);
        if(createHash('sha256').update(apk.bytes).digest('hex')!==m.sha256)throw Error('digest');
        const artifact={metadata:m,bytes:apk.bytes};
        cache={identity,stamp:apk.stamp,artifact};
        return artifact;
      }catch{cache=undefined;return null;}
    })();
    try{return await pending;}finally{pending=undefined;}
  };
}
const readDefault=createMiniPilotArtifactReader(process.env.MINI_PILOT_RELEASE_DIR);
export const currentMiniPilotArtifact=readDefault;
// Compare decimals as text before converting: valid offsets can exceed the JS
// integer range, which must not turn a reversed range into an unsatisfiable one.
function compareDecimal(a:string,b:string):number{
  return a.length-b.length||(a===b?0:a<b?-1:1);
}
function miniByteRange(header:string|undefined,size:number):[number,number]|null|undefined{
  const match=header?.match(/^bytes=(\d*)-(\d*)$/i);
  if(!match||(!match[1]&&!match[2]))return undefined;
  const first=match[1].replace(/^0+(?=\d)/,''),last=match[2].replace(/^0+(?=\d)/,'');
  const limit=String(size);
  if(!first){
    if(last==='0')return null;
    return [compareDecimal(last,limit)>=0?0:size-Number(last),size-1];
  }
  if(last&&compareDecimal(last,first)<0)return undefined;
  if(compareDecimal(first,limit)>=0)return null;
  return [Number(first),!last||compareDecimal(last,limit)>=0?size-1:Number(last)];
}
export async function serveMiniPilotDownload(req:IncomingMessage,res:ServerResponse,sandbox:boolean,
  read=readDefault){
  const path=(req.url??'').split('?')[0];
  const method=req.method;
  const artifact=!sandbox&&(method==='GET'||method==='HEAD')&&
    /^\/downloads\/mini\/pilot\/[1-9][0-9]{0,9}\/traksos-mini\.apk$/.test(path)?await read():null;
  if(res.destroyed)return;
  if(!artifact||artifact.metadata.path!==path){
    res.writeHead(404,{'content-type':'text/plain; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
    res.end(method==='HEAD'?undefined:'Not found');return;
  }
  const size=artifact.metadata.size,etag='"'+artifact.metadata.sha256+'"';
  const headers={'content-type':'application/vnd.android.package-archive',
    'content-disposition':'attachment; filename="traksos-mini.apk"','cache-control':'public, max-age=86400, immutable',
    'x-content-type-options':'nosniff','etag':etag,'accept-ranges':'bytes'};
  // The download advertises no Last-Modified; only the exact strong digest can match.
  const ifRange=req.headers['if-range'];
  const range=method==='GET'&&(ifRange===undefined||ifRange===etag)
    ?miniByteRange(req.headers.range,size):undefined;
  if(range===null){
    res.writeHead(416,{...headers,'cache-control':'no-store','content-range':'bytes */'+size,'content-length':0});
    res.end();return;
  }
  if(range){
    const [start,end]=range;
    res.writeHead(206,{...headers,'content-range':'bytes '+start+'-'+end+'/'+size,'content-length':end-start+1});
    res.end(artifact.bytes.subarray(start,end+1));return;
  }
  res.writeHead(200,{...headers,'content-length':size});
  res.end(method==='HEAD'?undefined:artifact.bytes);
}
