import type {IncomingMessage} from 'node:http';
import {TextDecoder} from 'node:util';
import {performance} from 'node:perf_hooks';
import {CONSULT_TARIFF_ADMIN_BODY_LIMIT} from './consultTariffAdminIngress.ts';

type BodyResult={kind:'prepared';rawBody:string;body:Record<string,unknown>}|{kind:'deny'};
const deny=():BodyResult=>({kind:'deny'});
export function validConsultTariffBodyTimeout(v:unknown):v is number{
  return typeof v==='number'&&Number.isSafeInteger(v)&&v>=250&&v<=15000;
}
/** Call only after concrete header preflight and before any other reader.
 * Deadline is total body-read time, not an idle timeout. Rejecting a partial
 * body closes the stream/connection; do not retry or fall back to another parser.
 */
export async function readConsultTariffAdminBody(req:IncomingMessage,timeoutMs:number):Promise<BodyResult>{
  if(!validConsultTariffBodyTimeout(timeoutMs)||req.destroyed||req.readableEnded||req.readableEncoding!==null)return deny();
  const raw=req.rawHeaders;
  if(!Array.isArray(raw)||raw.length%2!==0)return deny();
  const lengths:string[]=[];
  for(let i=0;i<raw.length;i+=2)if(raw[i].toLowerCase()==='content-length')lengths.push(raw[i+1]);
  if(lengths.length>1)return deny();
  const declared=lengths[0]===undefined?null:Number(lengths[0]);
  if(declared!==null&&(!/^[1-9][0-9]{0,3}$/.test(lengths[0])||declared>CONSULT_TARIFF_ADMIN_BODY_LIMIT))return deny();
  const until=performance.now()+timeoutMs;
  let expired=false;
  const timer=setTimeout(()=>{expired=true;req.destroy();},timeoutMs);
  // Fixed-size owned buffer: never retain unbounded arrays of chunks or
  // duplicate arbitrary incoming buffers. Clear this copy on every exit.
  const bytes=Buffer.alloc(CONSULT_TARIFF_ADMIN_BODY_LIMIT);
  let size=0;
  try{
    for await(const chunk of req){
      if(expired||performance.now()>=until||!Buffer.isBuffer(chunk)||
         chunk.length>bytes.length-size||(declared!==null&&chunk.length>declared-size)){
        req.destroy();return deny();
      }
      chunk.copy(bytes,size);size+=chunk.length;
    }
    if(expired||performance.now()>=until||!req.complete||req.aborted||!size||
       (declared!==null&&declared!==size))return deny();
    const rawBody=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes.subarray(0,size));
    const body:unknown=JSON.parse(rawBody);
    if(body===null||typeof body!=='object'||Array.isArray(body))return deny();
    return {kind:'prepared',rawBody,body:body as Record<string,unknown>};
  }catch{
    if(!req.complete&&!req.destroyed)req.destroy();
    return deny();
  }finally{clearTimeout(timer);bytes.fill(0);}
}
