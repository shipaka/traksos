// Passive presentation boundary. Parent must supply live server-issued owner
// capability, irreversible session/scope epochs and current request generation.
// Do not derive authority from local role strings or from the response itself.
export type LeaseCalendarContext={
  capability:'fleet_lease_calendar_owner';actorId:string;sessionEpoch:string;
  scopeEpoch:string;generation:number;from:string;to:string;
};
export type LeaseCalendarEnvelope={
  context:LeaseCalendarContext;receivedAtMs:number;payload:unknown;
};
export type LeaseCalendarRow={
  id:string;vehicle_id:string;kind:'rental'|'leasing';day:string;
  status:'upcoming'|'due_today'|'overdue';source:'confirmed_contract';
};
export type LeaseCalendarView=
  | {status:'hidden'|'unavailable';items:[];unknown:null;truncated:false}
  | {status:'complete';items:LeaseCalendarRow[];unknown:number;truncated:boolean};
const closed=(status:'hidden'|'unavailable'):LeaseCalendarView=>({status,items:[],unknown:null,truncated:false});
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const token=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v);
function day(v:unknown):v is string{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v<'1900-01-01'||v>'9999-12-30')return false;
  const ms=Date.parse(v+'T00:00:00Z');
  return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===v;
}
const ms=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
export function validLeaseCalendarContext(c:LeaseCalendarContext|null|undefined):c is LeaseCalendarContext{
  return !!c&&c.capability==='fleet_lease_calendar_owner'&&uuid(c.actorId)&&
    token(c.sessionEpoch)&&token(c.scopeEpoch)&&ms(c.generation)&&day(c.from)&&day(c.to)&&
    c.from<=c.to&&Date.parse(c.to)-Date.parse(c.from)<62*86400000;
}
export function sameLeaseCalendarContext(a:LeaseCalendarContext,b:LeaseCalendarContext):boolean{
  return a.capability===b.capability&&a.actorId===b.actorId&&a.sessionEpoch===b.sessionEpoch&&
    a.scopeEpoch===b.scopeEpoch&&a.generation===b.generation&&a.from===b.from&&a.to===b.to;
}
function object(v:unknown):v is Record<string,unknown>{
  return !!v&&typeof v==='object'&&!Array.isArray(v);
}
function exact(v:Record<string,unknown>,keys:string[]):boolean{
  return Object.keys(v).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(v,k));
}
export const LEASE_CALENDAR_MAX_AGE_MS=30_000; // provisional; parent must invalidate at expiry
export function leaseCalendarView(current:LeaseCalendarContext|null,envelope:LeaseCalendarEnvelope|null,
  nowMs:number,foreground:boolean):LeaseCalendarView{
  if(!validLeaseCalendarContext(current)||foreground!==true)return closed('hidden');
  if(!envelope||!validLeaseCalendarContext(envelope.context)||!sameLeaseCalendarContext(current,envelope.context)||
    !ms(nowMs)||!ms(envelope.receivedAtMs)||nowMs<envelope.receivedAtMs||
    nowMs-envelope.receivedAtMs>=LEASE_CALENDAR_MAX_AGE_MS)return closed('unavailable');
  const p=envelope.payload;
  if(!object(p)||!exact(p,['status','items','unknown','truncated']))return closed('unavailable');
  if(p.status!=='complete'||!Array.isArray(p.items)||p.items.length>500||
    !ms(p.unknown)||p.unknown>5000||typeof p.truncated!=='boolean'||
    (p.truncated&&p.items.length!==500))return closed('unavailable');
  const items:LeaseCalendarRow[]=[],seen=new Set<string>();
  for(const x of p.items){
    if(!object(x)||!exact(x,['id','vehicle_id','kind','day','status','source'])||
      typeof x.id!=='string'||! /^[a-f0-9]{64}$/.test(x.id)||seen.has(x.id)||
      !uuid(x.vehicle_id)||(x.kind!=='rental'&&x.kind!=='leasing')||
      !day(x.day)||x.day<current.from||x.day>current.to||
      (x.status!=='upcoming'&&x.status!=='due_today'&&x.status!=='overdue')||
      x.source!=='confirmed_contract')return closed('unavailable');
    seen.add(x.id);
    items.push({id:x.id,vehicle_id:x.vehicle_id,kind:x.kind,day:x.day,status:x.status,source:x.source});
  }
  if(p.unknown+items.length>5000)return closed('unavailable');
  items.sort((a,b)=>a.day<b.day?-1:a.day>b.day?1:a.id<b.id?-1:a.id>b.id?1:0);
  return {status:'complete',items,unknown:p.unknown,truncated:p.truncated};
}
export function leaseCalendarGroups(view:LeaseCalendarView):{day:string;items:LeaseCalendarRow[]}[]{
  if(view.status!=='complete')return [];
  const groups=new Map<string,LeaseCalendarRow[]>();
  for(const item of view.items){
    const group=groups.get(item.day);
    if(group)group.push(item);else groups.set(item.day,[item]);
  }
  return [...groups].map(([day,items])=>({day,items}));
}
