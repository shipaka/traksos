import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { createPublicKey,verify } from 'node:crypto';
import { Raw,forbidden,HttpError,type Router,type AuthedCtx } from './router.ts';
import { techBaseAudience } from '../domain/techbase.ts';
import { MAX_MINI_CATALOG_BYTES } from '../domain/miniPublishedCatalog.ts';

export const MINI_CATALOG_MIME='application/vnd.traksos.dtc';
export function verifyMiniDistribution(bytes:Buffer,publicKeyPem:string,now:number){
  if(bytes.length<44||bytes.length>MAX_MINI_CATALOG_BYTES||bytes.subarray(0,8).toString('ascii')!=='TRAKDTC1')throw Error('Invalid catalogue framing');
  const sequence=bytes.readUInt32BE(8),issued=bytes.readBigUInt64BE(12),expires=bytes.readBigUInt64BE(20);
  if(!Number.isSafeInteger(now)||now<1||sequence<1||sequence>0x7fffffff||issued<1n||expires<=issued||expires-issued>604800n||
    BigInt(now)<issued||BigInt(now)>=expires)throw Error('Catalogue outside validity window');
  const payload=bytes.readUInt32BE(28),end=32+payload;
  if(payload<4||end+4>bytes.length)throw Error('Invalid catalogue payload');
  const sig=bytes.readUInt32BE(end);
  if(sig<8||sig>80||end+4+sig!==bytes.length||bytes.readUInt32BE(32)>50000)throw Error('Invalid catalogue signature framing');
  const key=createPublicKey(publicKeyPem);
  if(key.asymmetricKeyType!=='ec'||key.asymmetricKeyDetails?.namedCurve!=='prime256v1'||
    !verify('sha256',bytes.subarray(0,end),key,bytes.subarray(end+4)))throw Error('Invalid catalogue signature');
  return sequence;
}
async function boundedRegularFile(path:string,max:number):Promise<Buffer>{
  const f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const stat=await f.stat();
    if(!stat.isFile()||stat.size<1||stat.size>max)throw Error('Invalid distribution file');
    const out=Buffer.alloc(stat.size);
    let offset=0;
    while(offset<out.length){
      const {bytesRead}=await f.read(out,offset,out.length-offset,offset);
      if(!bytesRead)throw Error('Distribution file changed');
      offset+=bytesRead;
    }
    const after=await f.stat();
    if(after.size!==stat.size||after.mtimeMs!==stat.mtimeMs||after.ctimeMs!==stat.ctimeMs)throw Error('Distribution file changed');
    return out;
  }finally{await f.close();}
}
export function registerMiniPublishedCatalogRoute(r:Router,env:NodeJS.ProcessEnv=process.env){
  r.get('/api/mini/published-catalog',true,async(c:AuthedCtx)=>{
    if(!techBaseAudience(c.user.roles).includes('driver'))throw forbidden();
    if(env.MINI_CATALOG_DISTRIBUTION_ENABLED!=='true'||!env.MINI_CATALOG_DISTRIBUTION_FILE||!env.MINI_CATALOG_PUBLIC_KEY_FILE)
      throw new HttpError(503,'mini_catalog_unavailable');
    try{
      const bytes=await boundedRegularFile(env.MINI_CATALOG_DISTRIBUTION_FILE,MAX_MINI_CATALOG_BYTES);
      const pem=(await boundedRegularFile(env.MINI_CATALOG_PUBLIC_KEY_FILE,8192)).toString('utf8');
      verifyMiniDistribution(bytes,pem,Math.floor(Date.now()/1000));
      return new Raw(MINI_CATALOG_MIME,bytes,{'content-length':String(bytes.length),'cache-control':'private, no-store'});
    }catch{
      throw new HttpError(503,'mini_catalog_unavailable');
    }
  });
}
