import {staffRoles,type StaffRole} from './platformStaffView.ts';
export type OverviewState='active'|'blocked'|'invited'|'expired'|'ended';
export type OverviewRow={role:StaffRole}&Record<OverviewState,string>;
export type HistoryEvent={type:'invited'|'accepted'|'ended'|'expired';actor:'owner'|'employee';at:string};
export type StaffHistory={assignmentId:string;role:StaffRole;coverage:'complete'|'partial';events:HistoryEvent[]};
const invalid=():never=>{throw new Error('История или сводка не прошла проверку. Обновите кабинет.');};
const obj=(value:unknown):Record<string,unknown>=>{
  if(value===null||typeof value!=='object'||Array.isArray(value))return invalid();
  return value as Record<string,unknown>;
};
const exact=(v:Record<string,unknown>,keys:string[])=>{
  if(Object.keys(v).length!==keys.length||Object.keys(v).some(k=>!keys.includes(k)))invalid();
};
const count=(v:unknown):string=>typeof v==='string'&&/^(0|[1-9]\d{0,29})$/.test(v)?v:invalid();
const role=(v:unknown):StaffRole=>staffRoles.some(r=>r===v)?v as StaffRole:invalid();
const date=(v:unknown):string=>{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v))return invalid();
  const t=new Date(v);if(!Number.isFinite(t.getTime())||t.toISOString()!==v)return invalid();return v;
};
export function decodeStaffOverview(input:unknown):OverviewRow[]{
  const v=obj(input);exact(v,['roles']);
  if(!Array.isArray(v.roles)||v.roles.length!==staffRoles.length)return invalid();
  const seen=new Set<StaffRole>();
  const rows=v.roles.map(raw=>{
    const a=obj(raw);exact(a,['role','active','blocked','invited','expired','ended']);
    const r=role(a.role);if(seen.has(r))return invalid();seen.add(r);
    const active=count(a.active),blocked=count(a.blocked);
    if(BigInt(blocked)>BigInt(active))return invalid();
    return {role:r,active,blocked,invited:count(a.invited),expired:count(a.expired),ended:count(a.ended)};
  });
  return staffRoles.map(r=>rows.find(a=>a.role===r)!);
}
export function decodeStaffHistory(input:unknown,expectedId:string,expectedRole:StaffRole):StaffHistory{
  const v=obj(input);exact(v,['assignmentId','role','coverage','events']);
  if(v.assignmentId!==expectedId||v.role!==expectedRole||(v.coverage!=='complete'&&v.coverage!=='partial')||
    !Array.isArray(v.events)||v.events.length>4)return invalid();
  const coverage=v.coverage;
  const seen=new Set<string>();
  const events:HistoryEvent[]=v.events.map(raw=>{
    const e=obj(raw);exact(e,['type','actor','at']);
    if(e.type!=='invited'&&e.type!=='accepted'&&e.type!=='ended'&&e.type!=='expired')return invalid();
    if(e.actor!=='owner'&&e.actor!=='employee')return invalid();
    if(seen.has(e.type)||(e.type==='invited'&&e.actor!=='owner')||
      (e.type==='accepted'&&e.actor!=='employee')||(e.type==='expired'&&e.actor!=='owner'))return invalid();
    seen.add(e.type);return {type:e.type,actor:e.actor,at:date(e.at)};
  });
  if(coverage==='complete'){
    const kinds=events.map(e=>e.type).join(',');
    if(!['invited','invited,accepted','invited,ended','invited,expired','invited,accepted,ended'].includes(kinds))return invalid();
  }
  return {assignmentId:expectedId,role:expectedRole,coverage,events};
}
