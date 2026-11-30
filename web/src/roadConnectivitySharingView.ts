import type {SignalObservation} from './roadConnectivityNote.ts';
export type SharedReport={observation:SignalObservation;observedAt:string;recordedAt:string;source:'user_report'};
export type OwnShare=SharedReport&{id:string;target:string|null;shared:boolean;canGrant:boolean};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function utc(x:unknown):x is string{return typeof x==='string'&&x.length===24&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;}
function report(v:unknown):SharedReport|null{
  if(!v||typeof v!=='object')return null;
  const r=v as Record<string,unknown>;
  if((r.observation!=='weak'&&r.observation!=='none'&&r.observation!=='restored')||
    r.source!=='user_report'||!utc(r.observedAt)||!utc(r.recordedAt))return null;
  return {observation:r.observation,observedAt:r.observedAt,recordedAt:r.recordedAt,source:r.source};
}
export function decodeOwnShare(raw:unknown):{latest:OwnShare|null}|null{
  if(!raw||typeof raw!=='object'||!('latest' in raw))return null;
  if(raw.latest===null)return {latest:null};
  const b=report(raw.latest);
  if(!b||!raw.latest||typeof raw.latest!=='object')return null;
  const n=raw.latest as Record<string,unknown>;
  if(typeof n.id!=='string'||!uuid.test(n.id)||(n.target!==null&&(typeof n.target!=='string'||!uuid.test(n.target)))||
    typeof n.shared!=='boolean'||typeof n.canGrant!=='boolean'||(n.canGrant&&(n.shared||n.target===null)))return null;
  return {latest:{...b,id:n.id,target:n.target as string|null,shared:n.shared,canGrant:n.canGrant}};
}
export function decodeSharedReports(raw:unknown):SharedReport[]|null{
  if(!raw||typeof raw!=='object'||!('reports' in raw)||!Array.isArray(raw.reports)||raw.reports.length>2)return null;
  const rows=raw.reports.map(report);
  return rows.every((x):x is SharedReport=>x!==null)?rows:null;
}
export function labelObservation(o:SignalObservation){
  return o==='weak'?'Слабая связь':o==='none'?'Нет связи':'Связь восстановилась';
}
