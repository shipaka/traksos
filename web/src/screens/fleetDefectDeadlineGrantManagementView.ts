const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export type GrantTarget={organizationId:string;membershipId:string;audience:'owner'|'mechanic'};
export type GrantPreview=GrantTarget&{grantId:string|null;state:'none'|'active'|'stale';vehicleCount:number;complete:boolean;
  vehicles:{vehicleId:string;label:string}[];cohortStamp:string};
export function grantManagementPath(s:GrantTarget){
  if(!uuid(s.organizationId)||!uuid(s.membershipId)||!['owner','mechanic'].includes(s.audience))throw Error('invalid_grant_scope');
  return '/api/fleet/organizations/'+s.organizationId+'/defect-read-grants/members/'+s.membershipId;
}
export function decodeGrantPreview(raw:unknown,s:GrantTarget):GrantPreview|null{
  if(!record(raw)||raw.organizationId!==s.organizationId||raw.membershipId!==s.membershipId||raw.audience!==s.audience||
    (raw.grantId!==null&&!uuid(raw.grantId))||typeof raw.state!=='string'||!['none','active','stale'].includes(raw.state)||
    (raw.state==='none')!==(raw.grantId===null)||typeof raw.vehicleCount!=='number'||!Number.isInteger(raw.vehicleCount)||
    raw.vehicleCount<0||raw.vehicleCount>5000||raw.complete!==(raw.vehicleCount<=100)||!Array.isArray(raw.vehicles)||
    raw.vehicles.length!==(raw.complete?raw.vehicleCount:0)||typeof raw.cohortStamp!=='string'||!/^[a-f0-9]{64}$/.test(raw.cohortStamp))return null;
  const vehicles:GrantPreview['vehicles']=[],seen=new Set<string>();
  for(const v of raw.vehicles){
    if(!record(v)||!uuid(v.vehicleId)||seen.has(v.vehicleId)||typeof v.label!=='string'||!v.label.trim()||v.label.length>200)return null;
    seen.add(v.vehicleId);vehicles.push({vehicleId:v.vehicleId,label:v.label});
  }
  return {...s,grantId:raw.grantId as string|null,state:raw.state as GrantPreview['state'],vehicleCount:raw.vehicleCount,
    complete:raw.complete as boolean,vehicles,cohortStamp:raw.cohortStamp};
}
export function grantIssueBody(p:GrantPreview){
  if(!p.complete||!p.vehicleCount)throw Error('grant_preview_incomplete');
  return {expectedGrantId:p.grantId,expectedCohortStamp:p.cohortStamp};
}
export function grantNotificationStatus(raw:unknown){
  return record(raw)&&(raw.notification==='requested'||raw.notification==='unconfirmed')?raw.notification:null;
}
export function validGrantIssueReceipt(raw:unknown,p:GrantPreview){
  return record(raw)&&grantNotificationStatus(raw)!==null&&uuid(raw.grantId)&&raw.grantId!==p.grantId&&raw.organizationId===p.organizationId&&
    raw.membershipId===p.membershipId&&raw.vehicleCount===p.vehicleCount;
}
export function grantRevokePath(p:GrantPreview){
  if(!uuid(p.organizationId)||!uuid(p.grantId))throw Error('invalid_grant_scope');
  return '/api/fleet/organizations/'+p.organizationId+'/defect-read-grants/'+p.grantId+'/revoke';
}
export function validGrantRevokeReceipt(raw:unknown,p:GrantPreview){
  return p.grantId!==null&&record(raw)&&grantNotificationStatus(raw)!==null&&raw.grantId===p.grantId&&raw.revoked===true;
}
