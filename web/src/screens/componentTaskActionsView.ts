import type {ComponentTaskOptions} from '../../../server/src/domain/componentTaskOptions.ts';
export type TaskScope={organizationId:string;vehicleId:string;componentId:string;installationEventId:string;policyRevisionId:string};
export type TaskRow={key:string;version:number;state:'planned'|'assigned'|'accepted'};
export type TaskOptions=ComponentTaskOptions&TaskRow;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const label=(v:unknown):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=200;
const ms=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const kinds=['assigned','accepted','unassigned','rescheduled','completed','cancelled'] as const;
export type Kind=typeof kinds[number];
export function taskActionPath(s:TaskScope){
  if(![s.organizationId,s.vehicleId,s.componentId,s.installationEventId,s.policyRevisionId].every(uuid))return null;
  return '/api/fleet/organizations/'+s.organizationId+'/vehicles/'+s.vehicleId+'/components/'+s.componentId+
    '/installations/'+s.installationEventId+'/policies/'+s.policyRevisionId+'/task';
}
export function decodeTaskOptions(v:unknown,row:TaskRow,audience:'owner'|'mechanic'):TaskOptions|null{
  if(!obj(v)||v.key!==row.key||v.version!==row.version||v.state!==row.state||v.audience!==audience||
    !Array.isArray(v.allowed)||v.allowed.length>6||new Set(v.allowed).size!==v.allowed.length||
    v.allowed.some(k=>!kinds.includes(k))||!Array.isArray(v.assignees)||v.assignees.length>100||
    !Array.isArray(v.repairs)||v.repairs.length>100)return null;
  if(audience==='mechanic'&&(v.allowed.some(k=>k!=='accepted'||row.state!=='assigned')||v.assignees.length||v.repairs.length))return null;
  if(audience==='owner'&&(v.allowed.includes('accepted')||(row.state==='planned'&&v.allowed.includes('unassigned'))||
    (!v.allowed.includes('assigned')&&v.assignees.length)||(!v.allowed.includes('completed')&&v.repairs.length)))return null;
  const assignees:TaskOptions['assignees']=[],repairs:TaskOptions['repairs']=[];
  for(const a of v.assignees){
    if(!obj(a)||!uuid(a.userId)||!uuid(a.membershipId)||!label(a.label)||assignees.some(x=>x.membershipId===a.membershipId))return null;
    assignees.push({userId:a.userId,membershipId:a.membershipId,label:a.label});
  }
  for(const r of v.repairs){
    if(!obj(r)||(r.kind!=='internal_repair'&&r.kind!=='external_repair')||!uuid(r.repairId)||!uuid(r.confirmationRef)||
      !ms(r.finishedAtMs)||!label(r.label)||repairs.some(x=>x.confirmationRef===r.confirmationRef))return null;
    repairs.push({kind:r.kind,repairId:r.repairId,confirmationRef:r.confirmationRef,finishedAtMs:r.finishedAtMs,label:r.label});
  }
  return {...row,audience,allowed:[...v.allowed],assignees,repairs};
}
export function taskCommand(o:TaskOptions,kind:Kind,choice:string,note:string,plan:string,eventId:string,now:number){
  if(!uuid(eventId)||!o.allowed.includes(kind))return null;
  let action:Record<string,unknown>={kind};
  if(kind==='assigned'){
    const a=o.assignees.find(x=>x.membershipId===choice);if(!a)return null;
    action={kind,assignee:{membershipId:a.membershipId,userId:a.userId}};
  }else if(kind==='completed'){
    const r=o.repairs.find(x=>x.confirmationRef===choice);if(!r)return null;
    action={kind,evidence:{kind:r.kind,repairId:r.repairId,confirmationRef:r.confirmationRef,finishedAtMs:r.finishedAtMs}};
  }else if(kind==='unassigned'||kind==='cancelled'){
    if(!note.trim()||note.trim().length>2000)return null;action={kind,reason:note.trim()};
  }else if(kind==='rescheduled'){
    const at=plan?Date.parse(plan+':00+03:00'):null;
    if(plan&&(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(plan)||!ms(at)||at<now||
      new Date(at+10800000).toISOString().slice(0,16)!==plan))return null;
    action={kind,plannedAtMs:at};
  }
  return {eventId,expectedVersion:o.version,action};
}
export function taskResultValid(v:unknown,row:TaskRow,kind:Kind){
  if(!obj(v)||v.key!==row.key||typeof v.replayed!=='boolean'||!ms(v.version)||v.version<=row.version||v.version>1000)return false;
  const expected={assigned:'assigned',accepted:'accepted',unassigned:'planned',rescheduled:row.state,completed:'completed',cancelled:'cancelled'}[kind];
  return v.replayed?['planned','assigned','accepted','completed','cancelled'].includes(String(v.state)):v.version===row.version+1&&v.state===expected;
}
