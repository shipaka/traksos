import type {LeaseCalendarContext} from './fleetLeaseCalendarView.ts';

export type LeaseWorkspaceProof=Readonly<{actorId:string;sessionEpoch:string;scopeEpoch:string;today:string;
  generation:number;expiresAt:number}>;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const hex=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(v,k));
function day(v:unknown):v is string{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v<'1900-01-01'||v>'9999-12-30')return false;
  const n=Date.parse(v+'T00:00:00Z');
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===v;
}
export function decodeLeaseWorkspaceProof(payload:unknown,actorId:string,generation:number,
  started:number,received:number):LeaseWorkspaceProof|null{
  if(!uuid(actorId)||!time(generation)||!time(started)||!time(received)||received<started||
    !record(payload)||!exact(payload,['capability','actorId','sessionEpoch','scopeEpoch','today','validForMs'])||
    payload.capability!=='fleet_lease_calendar_owner'||payload.actorId!==actorId||
    !hex(payload.sessionEpoch)||!hex(payload.scopeEpoch)||!day(payload.today)||
    !time(payload.validForMs)||payload.validForMs<1||payload.validForMs>30000)return null;
  const expiresAt=started+payload.validForMs;
  if(!time(expiresAt)||received>=expiresAt)return null;
  return Object.freeze({actorId,generation,sessionEpoch:payload.sessionEpoch,scopeEpoch:payload.scopeEpoch,
    today:payload.today,expiresAt});
}
export function liveLeaseWorkspaceProof(p:LeaseWorkspaceProof|null,now:number):p is LeaseWorkspaceProof{
  return !!p&&time(now)&&time(p.expiresAt)&&p.expiresAt>now&&p.expiresAt-now<=30000;
}
export type LeaseWorkspaceTransport={
  origin:string;apiBase:string;token:string;
  fetch:(url:string,options:RequestInit)=>Promise<Response>;
  now:()=>number;current:()=>boolean;
};
function endpoint(d:LeaseWorkspaceTransport,path:string){
  const origin=new URL(d.origin),base=new URL(d.apiBase||d.origin,d.origin);
  if(origin.protocol!=='https:'||origin.origin!==d.origin||base.origin!==origin.origin||
    base.username||base.password||base.pathname!=='/'||base.search||base.hash)throw Error('lease workspace origin');
  return origin.origin+path;
}
async function request(d:LeaseWorkspaceTransport,path:string,cap:number,binding?:string):Promise<unknown>{
  if(typeof d.token!=='string'||!/^[A-Za-z0-9._~+\/=-]{1,512}$/.test(d.token)||d.current()!==true)
    throw Error('lease workspace session');
  const headers:Record<string,string>={authorization:'Bearer '+d.token,accept:'application/json'};
  if(binding)headers['x-traksos-lease-binding']=binding;
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),12000);
  try{
    const response=await d.fetch(endpoint(d,path),{method:'GET',headers,credentials:'omit',
      redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal:abort.signal});
    if(!response.ok||response.redirected||abort.signal.aborted||d.current()!==true||
      !/^application\/json(?:;|$)/i.test(response.headers.get('content-type')||'')||!response.body)
      throw Error('lease workspace response');
    const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
    let size=0,raw='';
    try{
      while(true){
        const {done,value}=await reader.read();
        if(abort.signal.aborted||d.current()!==true)throw Error('lease workspace retired');
        if(done)break;
        size+=value.byteLength;if(size>cap)throw Error('lease workspace response limit');
        raw+=decoder.decode(value,{stream:true});
      }
      raw+=decoder.decode();
      return JSON.parse(raw) as unknown;
    }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  }finally{clearTimeout(timer);}
}
export async function discoverLeaseWorkspace(d:LeaseWorkspaceTransport,actorId:string,generation:number){
  try{
    const start=d.now();
    const raw=await request(d,'/api/fleet/lease-calendar-capability',4096);
    return d.current()===true?decodeLeaseWorkspaceProof(raw,actorId,generation,start,d.now()):null;
  }catch{return null;}
}
export async function readLeaseWorkspaceCalendar(d:LeaseWorkspaceTransport,c:LeaseCalendarContext){
  if(c.capability!=='fleet_lease_calendar_owner'||!uuid(c.actorId)||!hex(c.sessionEpoch)||!hex(c.scopeEpoch)||
    !day(c.from)||!day(c.to)||c.from>c.to||Date.parse(c.to)-Date.parse(c.from)>=62*86400000)
    throw Error('lease calendar range');
  const query=new URLSearchParams({from:c.from,to:c.to});
  return request(d,'/api/fleet/lease-calendar?'+query.toString(),256*1024,c.sessionEpoch+'.'+c.scopeEpoch);
}
