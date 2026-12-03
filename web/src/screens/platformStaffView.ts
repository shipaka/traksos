// No storage and no role elevation: decode only the exact staff API projections.
export const staffRoles=['accountant','analyst','advertiser'] as const;
export type StaffRole=typeof staffRoles[number];
export const staffStates=['current','active','blocked','invited','expired','ended'] as const;
export type StaffState=typeof staffStates[number];
export type AssignmentState=Exclude<StaffState,'current'|'blocked'>;
export type Assignment={id:string;role:StaffRole;state:AssignmentState;expiresAt:string};
export type DirectoryAccess='eligible'|'blocked'|'not_applicable';
export type DirectoryItem=Assignment&{name:string;invitedAt:string;acceptedAt:string|null;endedAt:string|null;access:DirectoryAccess};
export type DirectoryPage={items:DirectoryItem[];nextCursor:string|null};
export type DirectoryFilter={state:StaffState;role:StaffRole|null;cursor:string|null};
export type Discovery={enabled:boolean;canManage:boolean;assignments:Assignment[]};
type Period={from:string;to:string};
export type StaffReport={role:StaffRole;period:Period|null;data:Record<string,string|null>;attribution?:'unavailable'};
const invalid=():never=>{throw new Error('Рабочие данные не прошли проверку. Обновите кабинет.');};
const object=(value:unknown):Record<string,unknown>=>{
  if(value===null||typeof value!=='object'||Array.isArray(value))return invalid();
  return value as Record<string,unknown>;
};
const exact=(value:Record<string,unknown>,keys:string[])=>{
  const actual=Object.keys(value);
  if(actual.length!==keys.length||actual.some(k=>!keys.includes(k)))invalid();
};
const idPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id=(value:unknown):string=>typeof value==='string'&&idPattern.test(value)?value:invalid();
const role=(value:unknown):StaffRole=>staffRoles.some(r=>r===value)?value as StaffRole:invalid();
const state=(value:unknown):AssignmentState=>['active','invited','expired','ended'].some(s=>s===value)?value as AssignmentState:invalid();
const date=(value:unknown):string=>{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value))return invalid();
  const t=new Date(value);
  if(!Number.isFinite(t.getTime())||t.toISOString()!==value)return invalid();
  return value;
};
const nullableDate=(v:unknown)=>v===null?null:date(v);
const bool=(v:unknown):boolean=>typeof v==='boolean'?v:invalid();
const assignment=(v:Record<string,unknown>):Assignment=>({id:id(v.id),role:role(v.role),state:state(v.state),expiresAt:date(v.expiresAt)});
export function decodeStaffDiscovery(input:unknown):Discovery{
  const v=object(input);exact(v,['enabled','canManage','assignments']);
  const enabled=bool(v.enabled),canManage=bool(v.canManage);
  if(!Array.isArray(v.assignments)||v.assignments.length>1)return invalid();
  const assignments=v.assignments.map(raw=>{
    const row=object(raw);exact(row,['id','role','state','expiresAt']);
    const a=assignment(row);if(a.state!=='active'&&a.state!=='invited')return invalid();return a;
  });
  if((!enabled&&(canManage||assignments.length))||(canManage&&assignments.length))return invalid();
  return {enabled,canManage,assignments};
}
export function staffDirectoryPath(root:string,filter:DirectoryFilter){
  const q=new URLSearchParams({state:filter.state,limit:'30'});
  if(filter.role)q.set('role',filter.role);
  if(filter.cursor)q.set('cursor',filter.cursor);
  return root+'/manage?'+q.toString();
}
export function decodeStaffDirectory(input:unknown,filter:DirectoryFilter):DirectoryPage{
  const v=object(input);exact(v,['items','nextCursor']);
  if(!Array.isArray(v.items)||v.items.length>30)return invalid();
  const ids=new Set<string>();
  const items=v.items.map(raw=>{
    const row=object(raw);exact(row,['id','role','state','expiresAt','name','invitedAt','acceptedAt','endedAt','access']);
    const a=assignment(row);
    if(ids.has(a.id)||a.id===filter.cursor||(filter.role&&filter.role!==a.role)||
      (filter.state==='current'?a.state==='ended':filter.state==='blocked'?a.state!=='active':filter.state!==a.state))return invalid();
    ids.add(a.id);
    if(typeof row.name!=='string'||row.name.length>200)return invalid();
    const invitedAt=date(row.invitedAt),acceptedAt=nullableDate(row.acceptedAt),endedAt=nullableDate(row.endedAt);
    if(a.expiresAt<=invitedAt||(acceptedAt!==null&&(acceptedAt<invitedAt||acceptedAt>=a.expiresAt))||
      (endedAt!==null&&(endedAt<invitedAt||(acceptedAt!==null&&endedAt<acceptedAt)))||
      (a.state==='ended')!==(endedAt!==null)||(a.state==='active'&&acceptedAt===null)||
      ((a.state==='invited'||a.state==='expired')&&acceptedAt!==null))return invalid();
    const access=row.access;
    if(access!=='eligible'&&access!=='blocked'&&access!=='not_applicable')return invalid();
    if((a.state==='active')===(access==='not_applicable')||(filter.state==='blocked'&&access!=='blocked'))return invalid();
    return {...a,name:row.name,invitedAt,acceptedAt,endedAt,access:access as DirectoryAccess};
  });
  const nextCursor=v.nextCursor===null?null:id(v.nextCursor);
  if(nextCursor!==null&&(items.length!==30||items[items.length-1].id!==nextCursor))return invalid();
  return {items,nextCursor};
}
const count=(value:unknown):string=>typeof value==='string'&&/^(0|[1-9]\d{0,29})$/.test(value)?value:invalid();
const amount=(value:unknown):string=>typeof value==='string'&&/^(0|-?[1-9]\d{0,29})$/.test(value)?value:invalid();
const month=(value:unknown):Period=>{
  const v=object(value);exact(v,['from','to']);
  const from=v.from,to=v.to;
  if(typeof from!=='string'||typeof to!=='string'||!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(from)||!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(to))return invalid();
  const year=Number(from.slice(0,4)),m=Number(from.slice(5,7));
  const next=String(year+(m===12?1:0)).padStart(4,'0')+'-'+String(m===12?1:m+1).padStart(2,'0')+'-01';
  if(next!==to)return invalid();
  return {from,to};
};
export function decodeStaffReport(input:unknown,expected:StaffRole):StaffReport{
  const v=object(input);
  exact(v,expected==='advertiser'?['role','period','data','attribution']:['role','period','data']);
  if(v.role!==expected)return invalid();
  const d=object(v.data);
  if(expected==='advertiser'){
    exact(d,['activePromotions']);
    if(v.period!==null||v.attribution!=='unavailable')return invalid();
    return {role:expected,period:null,data:{activePromotions:count(d.activePromotions)},attribution:'unavailable'};
  }
  const period=month(v.period);
  if(expected==='analyst'){
    exact(d,['orders']);
    return {role:expected,period,data:{orders:d.orders===null?null:count(d.orders)}};
  }
  exact(d,['entries','platformNet','clientPayments','refunds']);
  return {role:expected,period,data:{entries:count(d.entries),platformNet:amount(d.platformNet),clientPayments:amount(d.clientPayments),refunds:amount(d.refunds)}};
}
