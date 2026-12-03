import type {DefectDeadlineRequest} from './fleetDefectDeadlineView.ts';
export type DeadlineCabinetScope={organizationId:string;membershipId:string;audience:DefectDeadlineRequest['audience']};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
export function validDeadlineCabinetScope(s:DeadlineCabinetScope){
  return uuid(s.organizationId)&&uuid(s.membershipId)&&(s.audience==='owner'||s.audience==='mechanic');
}
export function deadlineCapabilityPath(s:DeadlineCabinetScope){
  if(!validDeadlineCabinetScope(s))throw Error('invalid_defect_deadline_scope');
  return '/api/fleet/organizations/'+encodeURIComponent(s.organizationId)+'/defect-deadline-capability?'+
    new URLSearchParams({audience:s.audience,membershipId:s.membershipId}).toString();
}
export function decodeDeadlineCapability(raw:unknown,s:DeadlineCabinetScope){
  if(!validDeadlineCabinetScope(s)||!raw||typeof raw!=='object'||Array.isArray(raw))return false;
  const r=raw as Record<string,unknown>;
  return Object.keys(r).length===4&&r.enabled===true&&r.organizationId===s.organizationId&&
    r.membershipId===s.membershipId&&r.audience===s.audience;
}
