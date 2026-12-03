import type {MiniAdmissionAction,PgMiniAnnotationAdmission} from '../services/miniAnnotationAdmission.ts';

const UUID='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const ROOT='/api/mini/private-reports/';
const annotations=new RegExp('^'+ROOT+UUID+'/annotations$');
const photos=new RegExp('^'+ROOT+UUID+'/annotation-photos$');
const photo=new RegExp('^'+ROOT+UUID+'/annotation-photos/'+UUID+'$');
export type MiniIngressDecision={kind:'outside'}|{kind:'deny';status:400|404|413|415|429}
  |{kind:'allow';action:MiniAdmissionAction;maxBytes:number};
type HeaderInput=readonly string[];
type RequestInput={method:string;rawTarget:string;rawHeaders:HeaderInput};
function route(method:string,path:string):{action:MiniAdmissionAction;maxBytes:number}|null{
  if(annotations.test(path)){
    if(method==='POST')return {action:'append',maxBytes:16_384};
    if(method==='GET')return {action:'history',maxBytes:0};
  }
  if(photos.test(path)&&method==='POST')return {action:'upload',maxBytes:900_000};
  if(photo.test(path)){
    if(method==='GET')return {action:'read',maxBytes:0};
    if(method==='DELETE')return {action:'revoke',maxBytes:0};
  }
  return null;
}
// Scope only Mini annotation paths; never intercept existing report upload,
// subscription, garage or sharing routes. Treat alternate spellings of the
// annotation suffix (including percent encoding) as invalid, not as bypasses.
function relevant(target:string):boolean{
  let decoded=target;
  try{decoded=decodeURIComponent(target);}catch{}
  return [target,decoded].some(v=>{
    const path=v.split('?')[0];
    return path.toLowerCase().startsWith(ROOT)&&
      /(?:\/annotations|\/annotation-photos)(?:\/|$)/i.test(path);
  });
}
function headers(raw:HeaderInput):Map<string,string>|null{
  if(raw.length%2!==0||raw.length>200)return null;
  const picked=new Map<string,string>();
  const critical=new Set(['content-length','transfer-encoding','content-type',
    'content-encoding','x-mini-subscription-key','expect']);
  for(let i=0;i<raw.length;i+=2){
    const name=raw[i].toLowerCase(),value=raw[i+1];
    if(!critical.has(name))continue;
    if(picked.has(name)||/[\r\n]/.test(value))return null;
    picked.set(name,value);
  }
  return picked;
}
// Invoke before any body read or JSON parsing. The returned byte cap must
// be enforced on the actual stream by the host, not just Content-Length.
export async function inspectMiniAnnotationIngress(input:RequestInput,trustedIp:string,
  ready:()=>boolean,admission:Pick<PgMiniAnnotationAdmission,'admitBeforeBody'>):Promise<MiniIngressDecision>{
  if(!relevant(input.rawTarget))return {kind:'outside'};
  if(ready()!==true)return {kind:'deny',status:404};
  const match=route(input.method,input.rawTarget);
  if(!match)return {kind:'deny',status:404};
  // Spend anonymous network/global budget before credential syntax and
  // framing checks. Invalid requests cannot reach body/parser or resolver.
  if(!await admission.admitBeforeBody(match.action,trustedIp)||ready()!==true)
    return {kind:'deny',status:429};
  const h=headers(input.rawHeaders);
  if(!h||h.has('transfer-encoding')||h.has('content-encoding')||h.has('expect'))
    return {kind:'deny',status:400};
  const key=h.get('x-mini-subscription-key');
  if(!key||!/^[a-f0-9]{64}$/.test(key))return {kind:'deny',status:404};
  const length=h.get('content-length');
  if(length!==undefined&&!/^(0|[1-9][0-9]{0,8})$/.test(length))return {kind:'deny',status:400};
  if(match.maxBytes===0){
    if(length!==undefined&&length!=='0')return {kind:'deny',status:400};
  }else{
    if(length===undefined||length==='0')return {kind:'deny',status:400};
    if(Number(length)>match.maxBytes)return {kind:'deny',status:413};
    if(!/^application\/json(?:;\s*charset=utf-8)?$/i.test(h.get('content-type')??''))
      return {kind:'deny',status:415};
  }
  return {kind:'allow',...match};
}
