import type {DriverReport,ReportStatus} from './fleetDriverReport.ts';

export const attentionStates=['submitted','reviewing','awaiting_owner'] as const;
export type AttentionState=typeof attentionStates[number];
export type ReportAttentionItem=Readonly<{
  id:string;revision:number;status:ReportStatus;reportedUrgency:DriverReport['urgency'];
  changedAt:string;waitingMinutes:number|null;needsAction:boolean;
}>;
export function attentionAction(role:'owner'|'mechanic'|'driver',status:ReportStatus,allowed:boolean){
  if(!allowed)return false;
  return role==='owner'?status==='awaiting_owner':
    role==='mechanic'?(status==='submitted'||status==='reviewing'):false;
}
export function projectReportAttention(r:DriverReport,role:'owner'|'mechanic'|'driver',allowed:boolean,now:Date):ReportAttentionItem{
  const time=Date.parse(r.changedAt),ms=now.getTime()-time;
  // Unknown/future timestamps are never described as overdue.
  return {id:r.id,revision:r.revision,status:r.status,reportedUrgency:r.urgency,
    changedAt:r.changedAt,waitingMinutes:Number.isFinite(ms)&&ms>=0?Math.floor(ms/60000):null,
    needsAction:attentionAction(role,r.status,allowed)};
}
// Generic invalidation, not a notification to persist or send to an
// unscoped recipient. No organization, vehicle, report or symptom payload.
export const technicalInboxRefresh=()=>({type:'fleet_technical_inbox_refresh'} as const);
