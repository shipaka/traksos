import {createHash} from 'node:crypto';
import type {MiniAnnotationRouteOptions} from './miniReportAnnotationRoutes.ts';
import {BoundedCustomerPartsJpegSanitizer,parseCustomerPartsKeyring} from './customerSuppliedPartsPhotoRuntime.ts';
import type {CustomerPartsJpegSanitizer} from './customerSuppliedPartsPhotos.ts';
import type {MiniPhotoKeyring} from './miniReportProtectedPhoto.ts';

const MIN_BYTES=1000,MAX_INPUT=600_000,MAX_OUTPUT=1_400_000;
const token=/^[A-Za-z0-9_-]{1,64}$/;
const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
function jpeg(b:unknown,max:number):b is Buffer{
  return Buffer.isBuffer(b)&&b.length>=MIN_BYTES&&b.length<=max&&
    b[0]===255&&b[1]===216&&b[2]===255&&b[b.length-2]===255&&b[b.length-1]===217;
}
type ScanRequest={contentDigest:string;mediaType:'image/jpeg';processorRevision:string};
export interface MiniPhotoScanner{
  // Independent approved scanner. Must inspect these exact bytes, not just
  // echo request metadata. Unavailable, inconclusive or infected all deny.
  scan(bytes:Buffer,request:Readonly<ScanRequest>):Promise<unknown>;
}
function exactClear(raw:unknown,expected:ScanRequest):boolean{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return false;
  const r=raw as Record<string,unknown>;
  return Object.keys(r).length===5&&r.status==='clear'&&r.contentDigest===expected.contentDigest&&
    r.mediaType===expected.mediaType&&r.processorRevision===expected.processorRevision&&
    typeof r.scannerRevision==='string'&&token.test(r.scannerRevision);
}
// Reuse the same bounded JPEG decoding pipeline as customer-parts. Scanner,
// readiness and immutable runtime revision are independent mandatory inputs.
export function miniPhotoProcessor(deps:{ready:()=>boolean;sanitizer:CustomerPartsJpegSanitizer;
  scanner:MiniPhotoScanner;processorRevision:string}):MiniAnnotationRouteOptions['processPhoto']{
  if(!token.test(deps.processorRevision)||typeof deps.ready!=='function'||
    typeof deps.sanitizer?.sanitize!=='function'||typeof deps.scanner?.scan!=='function')
    throw Error('mini photo processor unavailable');
  const revision=deps.processorRevision;
  return async(input,mime)=>{
    if(deps.ready()!==true||mime!=='image/jpeg'||!jpeg(input,MAX_INPUT))return null;
    const copy=Buffer.from(input);let decoded:Buffer|undefined;let clean:Buffer|undefined;let scanCopy:Buffer|undefined;
    try{
      decoded=await deps.sanitizer.sanitize(copy);
      if(!jpeg(decoded,MAX_OUTPUT)||deps.ready()!==true)return null;
      clean=Buffer.from(decoded);
      const request:ScanRequest={contentDigest:sha(clean),mediaType:'image/jpeg',processorRevision:revision};
      scanCopy=Buffer.from(clean);
      const verdict=await deps.scanner.scan(scanCopy,Object.freeze({...request}));
      // Never pass mutable scanner bytes on to the store.
      if(deps.ready()!==true||sha(scanCopy)!==request.contentDigest||!exactClear(verdict,request))return null;
      const bytes=clean;clean=undefined;
      return {bytes,mediaType:'image/jpeg',evidence:{...request,reencoded:true,metadataStripped:true,malwareCleared:true}};
    }catch{return null;}
    finally{copy.fill(0);decoded?.fill(0);clean?.fill(0);scanCopy?.fill(0);}
  };
}
export function createMiniPhotoProcessor(deps:{ready:()=>boolean;interpreter:string;scanner:MiniPhotoScanner;
  processorRevision:string;timeoutMs?:number}):MiniAnnotationRouteOptions['processPhoto']{
  return miniPhotoProcessor({...deps,sanitizer:new BoundedCustomerPartsJpegSanitizer(deps.interpreter,deps.timeoutMs)});
}
// Dedicated operator-managed Mini secret. The existing parser is reused, not
// the customer-parts key material. Mini metadata permits only these tokens.
// Canonical JSON prevents ambiguous duplicate members in the secret config.
export function parseMiniPhotoKeyring(secretJson:string):{keyVersion:string;keys:MiniPhotoKeyring}{
  if(typeof secretJson!=='string'||secretJson.length>8192)throw Error('invalid mini photo keyring');
  let raw:unknown;try{raw=JSON.parse(secretJson);}catch{throw Error('invalid mini photo keyring');}
  if(JSON.stringify(raw)!==secretJson||!raw||typeof raw!=='object'||Array.isArray(raw))
    throw Error('invalid mini photo keyring');
  const cfg=raw as {activeId?:unknown;keys?:unknown};
  if(typeof cfg.activeId!=='string'||!token.test(cfg.activeId)||!Array.isArray(cfg.keys)||
    cfg.keys.some(k=>!k||typeof k!=='object'||typeof k.id!=='string'||!token.test(k.id)))
    throw Error('invalid mini photo keyring');
  const provider=parseCustomerPartsKeyring(secretJson);
  const active=provider.active();active.key.fill(0);
  return {keyVersion:active.id,keys:version=>token.test(version)?provider.get(version):null};
}
