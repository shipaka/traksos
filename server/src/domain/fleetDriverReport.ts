import {z} from 'zod';
const uuid=z.string().uuid().transform(v=>v.toLowerCase());
const note=z.string().trim().min(1).max(2000);
export const driverReportCommand=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('submit'),component:z.string().trim().min(1).max(160),
    symptoms:note,observedAt:z.string().datetime({offset:true}),
    odometerKm:z.number().int().min(0).max(100000000).nullable(),
    urgency:z.enum(['routine','attention','urgent'])}).strict(),
  z.object({kind:z.literal('acknowledge')}).strict(),
  z.object({kind:z.literal('recommend'),note}).strict(),
  z.object({kind:z.literal('resolve'),note}).strict(),
  z.object({kind:z.literal('return_for_review'),note}).strict(),
]);
export type DriverReportCommand=z.output<typeof driverReportCommand>;
export type ReportStatus='submitted'|'reviewing'|'awaiting_owner'|'closed';
export type ReportAccess=Readonly<{
  actorId:string;organizationId:string;vehicleId:string;ownershipPeriodId:string;
  membershipId:string;role:'driver'|'mechanic'|'owner';
  canSubmit:boolean;canReview:boolean;canDecide:boolean;
}>;
export type DriverReport=Readonly<{
  id:string;organizationId:string;vehicleId:string;ownershipPeriodId:string;
  reporterId:string;reporterMembershipId:string;component:string;symptoms:string;
  observedAt:string;odometerKm:number|null;urgency:'routine'|'attention'|'urgent';
  revision:number;status:ReportStatus;changedBy:string;changedAt:string;
  event:DriverReportCommand['kind'];eventNote:string|null;recommendation:string|null;
}>;
export class DriverReportError extends Error{
  constructor(public readonly code:'forbidden'|'stale_revision'|'invalid_transition'|'invalid_time'){super(code)}
}
function permitted(ok:boolean){if(!ok)throw new DriverReportError('forbidden')}
function timestamp(at:string,previous?:string){
  const n=Date.parse(at);
  if(!Number.isFinite(n)||(previous&&n<Date.parse(previous)))throw new DriverReportError('invalid_time');
  return new Date(n).toISOString();
}
export function submitReport(id:string,cmd:DriverReportCommand,a:ReportAccess,at:string):DriverReport{
  if(cmd.kind!=='submit')throw new DriverReportError('invalid_transition');
  permitted(a.role==='driver'&&a.canSubmit);
  const changedAt=timestamp(at),observedAt=timestamp(cmd.observedAt);
  if(Date.parse(observedAt)>Date.parse(changedAt))throw new DriverReportError('invalid_time');
  return {id:uuid.parse(id),organizationId:a.organizationId,vehicleId:a.vehicleId,
    ownershipPeriodId:a.ownershipPeriodId,reporterId:a.actorId,reporterMembershipId:a.membershipId,
    component:cmd.component,symptoms:cmd.symptoms,observedAt,odometerKm:cmd.odometerKm,urgency:cmd.urgency,
    revision:1,status:'submitted',changedBy:a.actorId,changedAt,event:'submit',eventNote:null,recommendation:null};
}
export function advanceReport(previous:DriverReport,expected:number,cmd:DriverReportCommand,a:ReportAccess,at:string):DriverReport{
  permitted(previous.organizationId===a.organizationId&&previous.vehicleId===a.vehicleId&&
    previous.ownershipPeriodId===a.ownershipPeriodId);
  if(previous.revision!==expected||expected>=10000)throw new DriverReportError('stale_revision');
  let status=previous.status,recommendation=previous.recommendation;
  const from=(required:ReportStatus,next:ReportStatus)=>{
    if(status!==required)throw new DriverReportError('invalid_transition');status=next;
  };
  switch(cmd.kind){
    case 'submit':throw new DriverReportError('invalid_transition');
    case 'acknowledge':permitted(a.role==='mechanic'&&a.canReview);from('submitted','reviewing');break;
    case 'recommend':permitted(a.role==='mechanic'&&a.canReview);from('reviewing','awaiting_owner');recommendation=cmd.note;break;
    case 'resolve':permitted(a.role==='owner'&&a.canDecide);from('awaiting_owner','closed');break;
    case 'return_for_review':permitted(a.role==='owner'&&a.canDecide);from('awaiting_owner','reviewing');recommendation=null;break;
  }
  return {...previous,status,recommendation,revision:expected+1,changedBy:a.actorId,
    changedAt:timestamp(at,previous.changedAt),event:cmd.kind,eventNote:'note' in cmd?cmd.note:null};
}
// Reported urgency is explicitly a driver's statement, not a diagnosis.
export function reportProjection(r:DriverReport){
  return {id:r.id,revision:r.revision,component:r.component,symptoms:r.symptoms,
    observedAt:r.observedAt,odometerKm:r.odometerKm,reportedUrgency:r.urgency,
    status:r.status,changedAt:r.changedAt,recommendation:r.recommendation};
}
