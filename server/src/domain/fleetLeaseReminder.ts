import {createHash} from 'node:crypto';
import {projectFleetLeaseDeadlines,type LeaseDeadlineInput,type LeaseDeadline} from './fleetLeaseDeadline.ts';

export type LeaseReminderPolicy={
  organizationId:string; authorityEpoch:string; recipientId:string;
  revision:string; enabled:boolean; leadDays:readonly number[];
};
export type LeaseReminderSnapshot={
  snapshot:Omit<LeaseDeadlineInput,'from'|'to'>;
  policy:LeaseReminderPolicy;
};
export type LeaseReminderCandidate={
  organizationId:string;authorityEpoch:string;recipientId:string;policyRevision:string;
  contractId:string;vehicleId:string;kind:LeaseDeadline['kind'];revision:number;
  dueOn:string;onDay:string;leadDays:number;receiptKey:string;
};
export type LeaseReminderPlan=
  | {status:'unavailable';candidates:[]}
  | {status:'complete';candidates:LeaseReminderCandidate[]};
const unavailable=():LeaseReminderPlan=>({status:'unavailable',candidates:[]});
const id=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v);
function civilDay(v:unknown):v is string{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v.startsWith('0000'))return false;
  const ms=Date.parse(v+'T00:00:00.000Z');
  return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===v;
}
const DAY=86400000;
function plus(day:string,n:number):string{
  return new Date(Date.parse(day+'T00:00:00.000Z')+n*DAY).toISOString().slice(0,10);
}
// Deduplication survives preference edits and scope epochs; contract revision
// is immutable in the canonical source. Never recycle contract identities.
export function fleetLeaseReminderReceiptKey(c:Omit<LeaseReminderCandidate,'receiptKey'>):string{
  return createHash('sha256').update(JSON.stringify(['fleet_lease_due_v1',
    c.organizationId,c.recipientId,c.contractId,c.revision,c.dueOn,c.leadDays])).digest('hex');
}
export function planFleetLeaseReminders(input:LeaseReminderSnapshot):LeaseReminderPlan{
  if(!input?.snapshot||!input.policy)return unavailable();
  const s=input.snapshot,p=input.policy;
  if(!id(s.organizationId)||!id(s.authorityEpoch)||!civilDay(s.asOf)||
    p.organizationId!==s.organizationId||p.authorityEpoch!==s.authorityEpoch||
    !id(p.recipientId)||!id(p.revision)||typeof p.enabled!=='boolean'||
    !Array.isArray(p.leadDays)||p.leadDays.length>12||
    !p.leadDays.every(n=>Number.isInteger(n)&&n>=0&&n<=366)||
    new Set(p.leadDays).size!==p.leadDays.length)return unavailable();
  const max=p.enabled?Math.max(0,...p.leadDays):0;
  const to=plus(s.asOf,max);
  if(!civilDay(to))return unavailable();
  const report=projectFleetLeaseDeadlines({...s,from:s.asOf,to});
  if(report.status!=='complete')return unavailable();
  if(!p.enabled||!p.leadDays.length)return {status:'complete',candidates:[]};
  const selected=new Set(p.leadDays);
  const candidates:LeaseReminderCandidate[]=[];
  for(const item of report.items){
    const leadDays=(Date.parse(item.day)-Date.parse(s.asOf))/DAY;
    if(!selected.has(leadDays))continue;
    const c:Omit<LeaseReminderCandidate,'receiptKey'>={
      organizationId:s.organizationId,authorityEpoch:s.authorityEpoch,recipientId:p.recipientId,
      policyRevision:p.revision,contractId:item.contractId,vehicleId:item.vehicleId,kind:item.kind,
      revision:item.revision,dueOn:item.day,onDay:s.asOf,leadDays};
    candidates.push({...c,receiptKey:fleetLeaseReminderReceiptKey(c)});
  }
  return {status:'complete',candidates};
}
// Compare explicit fields, not just receipt digest (epoch and policy are fences).
export function sameLeaseReminder(a:LeaseReminderCandidate,b:LeaseReminderCandidate):boolean{
  return a.organizationId===b.organizationId&&a.authorityEpoch===b.authorityEpoch&&
    a.recipientId===b.recipientId&&a.policyRevision===b.policyRevision&&
    a.contractId===b.contractId&&a.vehicleId===b.vehicleId&&a.kind===b.kind&&
    a.revision===b.revision&&a.dueOn===b.dueOn&&a.onDay===b.onDay&&
    a.leadDays===b.leadDays&&a.receiptKey===b.receiptKey;
}
