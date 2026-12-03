import type {IncomingMessage} from 'node:http';
import {bad,HttpError} from './router.ts';
export const contactDriverPath=/^\/api\/orders\/[^/]+\/contact-driver\/?$/;
export const contactDriverInboxPath=/^\/api\/me\/contact-driver-invitations\/?$/;
export const isContactMechanicPath=(path:string)=>/^\/api\/orders\/[^/]+\/contact-mechanic\/?$/.test(path)||
  /^\/api\/me\/contact-mechanic-invitations\/?$/.test(path);
export const CONTACT_BODY_LIMIT=4096;
export const isContactDriverPath=(path:string)=>contactDriverPath.test(path)||contactDriverInboxPath.test(path);

function headers(req:IncomingMessage,name:string):string[]{
  const out:string[]=[];
  for(let i=0;i<req.rawHeaders.length;i+=2)
    if(req.rawHeaders[i].toLowerCase()===name)out.push(req.rawHeaders[i+1]);
  return out;
}
/** Called before any body is read or parsed. The contact protocol accepts only
 * a flat JSON object and ordinary bearer authentication, no compressed body. */
export function verifyContactDriverIngress(req:IncomingMessage){
  for(const name of ['authorization','content-type','content-length','transfer-encoding','content-encoding'])
    if(headers(req,name).length>1)throw bad('contact_headers_invalid');
  if(req.headers['content-encoding']!==undefined)throw bad('contact_headers_invalid');
  const length=req.headers['content-length'];
  if(length!==undefined){
    if(typeof length!=='string'||!/^(0|[1-9][0-9]*)$/.test(length))throw bad('contact_headers_invalid');
    if(Number(length)>CONTACT_BODY_LIMIT)throw new HttpError(413,'too_large');
  }
  if(req.headers['transfer-encoding']!==undefined&&length!==undefined)throw bad('contact_headers_invalid');
  if(req.method==='GET'){
    if(length!==undefined&&length!=='0'||req.headers['transfer-encoding']!==undefined)
      throw bad('contact_body_invalid');
  }else if(req.method==='POST'){
    if(typeof req.headers['content-type']!=='string'||
      !/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers['content-type']))
      throw bad('contact_body_invalid');
  }else throw bad('contact_method_invalid');
}
/** Scan JSON tokens before parsing: duplicate keys (including escaped aliases),
 * nesting, non-scalar values and trailing input are not accepted. The strict
 * T2 schema remains responsible for allowed names and their concrete types. */
export function parseContactDriverBody(raw:string):Record<string,unknown>{
  if(typeof raw!=='string'||Buffer.byteLength(raw,'utf8')>CONTACT_BODY_LIMIT)throw bad('contact_body_invalid');
  let i=0;
  const fail=():never=>{throw bad('contact_body_invalid');};
  function ws(){while(i<raw.length&&/[ \t\r\n]/.test(raw[i]))i++;}
  function char(ch:string){ws();if(raw[i++]!==ch)fail();}
  function str():string{
    ws();const start=i;if(raw[i++]!=='"')return fail();
    while(i<raw.length){
      const ch=raw[i++];
      if(ch==='"'){try{return JSON.parse(raw.slice(start,i));}catch{return fail();}}
      if(ch==='\\'){if(i>=raw.length)return fail();i++;} 
      else if(ch.charCodeAt(0)<32)return fail();
    }
    return fail();
  }
  function scalar():unknown{
    ws();if(raw[i]==='"')return str();
    const m=/^(?:true|false|null|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)/.exec(raw.slice(i));
    if(!m)return fail();i+=m[0].length;
    const value=JSON.parse(m[0]);if(typeof value==='number'&&!Number.isFinite(value))return fail();return value;
  }
  const seen=new Set<string>(),out:Record<string,unknown>=Object.create(null);
  char('{');ws();
  if(raw[i]==='}'){i++;ws();if(i!==raw.length)fail();return out;}
  for(;;){
    const key=str();
    if(seen.has(key)||seen.size>=16||['__proto__','prototype','constructor'].includes(key))fail();
    seen.add(key);char(':');out[key]=scalar();ws();
    if(raw[i]==='}'){i++;break;}char(',');
  }
  ws();if(i!==raw.length)fail();return out;
}
